// Auto Edit tab.
(function () {
    const $ = id => document.getElementById(id);
    const TYPES = ['Zoom Through', 'Zoom Pull', 'Shake Zoom', 'Punch Zoom', 'Blur Zoom', 'Spin Zoom',
        'Flash Shake', 'RGB Hit', 'Whip Left', 'Whip Right', 'Whip Up', 'Whip Down'];
    const state = { videos: [], music: null, analysed: null, plan: null, cuts: null, seed: 1, banned: new Set(), busy: false, cancel: false };
    const api = window.speedfx;
    const name = p => p.split(/[\\/]/).pop();

    function status(text, error) { $('autoStatus').textContent = text; $('autoStatus').className = error ? 'err' : ''; }
    function progress(share) { $('bar').style.width = Math.round(share * 100) + '%'; }

    function refresh() {
        $('videoList').textContent = state.videos.length ? state.videos.map(name).join(', ') : 'none';
        $('musicName').textContent = state.music ? name(state.music) : 'none';
        $('analyze').disabled = state.busy || !state.videos.length || !state.music;
        $('shuffle').disabled = state.busy || !state.plan;
        $('build').disabled = state.busy || !state.plan;
        $('cancel').disabled = !state.busy;
    }

    function settings() {
        return {
            length: Number($('length').value), beats: Number($('beats').value), format: $('format').value,
            order: $('order').value, ramps: $('ramps').value / 100, effects: $('effects_').value / 100,
            transitions: $('trans').value / 100, intensity: Number($('strength').value),
            musicStart: $('musicStart').value === '' ? null : Number($('musicStart').value),
            types: [...document.querySelectorAll('#types input:checked')].map(i => i.value),
            hook: Number($('hook').value), lookBefore: $('lookBefore').value, lookAfter: $('lookAfter').value,
            flash: $('flash').value / 100, glitch: $('glitch').value / 100,
        };
    }

    function musicInfo() {
        const m = state.analysed.music;
        return {
            duration: m.duration, bpm: Number($('abpm').value) || m.bpm,
            firstBeat: $('firstBeat').value === '' ? m.firstBeat : Number($('firstBeat').value),
            drop: $('drop').value === '' ? m.drop : Number($('drop').value),
        };
    }

    const input = () => ({ music: musicInfo(), videos: state.analysed.videos, settings: { ...settings(), cuts: state.cuts }, seed: state.seed, banned: state.banned });

    // ---- Beat timeline. ----
    const beatLine = BeatLine.create($('beatLine'), () => {
        if (!state.analysed || !state.plan) return null;
        const m = state.analysed.music, info = musicInfo(), p = state.plan;
        return { from: p.start, to: p.start + p.length, bpm: info.bpm, firstBeat: info.firstBeat, drop: info.drop,
            hop: m.hop, level: m.level, hits: m.hits[$('hitType').value], cuts: state.cuts || p.cutTimes.slice() };
    }, cuts => { state.cuts = cuts; replan(true); });

    function cutOnHits() {
        if (!state.plan) return;
        const m = state.analysed.music, info = musicInfo(), p = state.plan;
        state.cuts = BeatLine.cutsFromHits({ hits: m.hits[$('hitType').value], hop: m.hop, bpm: info.bpm, firstBeat: info.firstBeat,
            drop: info.drop, from: p.start, to: p.start + p.length, level: $('hitLevel').value / 100, half: $('halfBeats').checked });
        replan(true);
    }
    $('fromHits').onclick = cutOnHits;
    $('autoCuts').onclick = () => { state.cuts = null; replan(true); };
    $('hitType').onchange = () => beatLine.draw();

    let mix = null;
    function stopMix() {
        if (mix) mix.pause();
        mix = null;
        $('playMix').textContent = '▶ Play';
        beatLine.playhead(null);
    }
    $('playMix').onclick = async () => {
        if (mix) return stopMix();
        if (!state.plan) return;
        const audio = mix = new Audio(await api.fileUrl(state.music));
        const { start, length } = state.plan;
        audio.onloadedmetadata = () => {
            audio.currentTime = start;
            audio.play();
            $('playMix').textContent = '■ Stop';
            const tick = () => {
                if (mix !== audio) return;
                if (audio.currentTime >= start + length) return stopMix();
                beatLine.playhead(audio.currentTime);
                requestAnimationFrame(tick);
            };
            tick();
        };
    };

    const clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
    const label = (s, i) => `${i + 1}. ${clock(s.t)} · ${(s.len / state.plan.fps).toFixed(1)}s`
        + (s.ramp ? ` · ${s.ramp}` : '') + (s.flash ? ' · flash' : '') + (s.glitch ? ' · glitch' : '') + (s.effect ? ` · ${s.effect}` : '') + (s.transition ? ` → ${s.transition}` : '');

    // ---- Shot editor: plays the chosen piece of the source in a loop. ----
    let editing = null; // { index, original }
    const preview = $('preview');
    const shotNow = () => state.plan.shots[editing.index];
    const videoNow = () => state.analysed.videos[shotNow().video];

    async function loadPreview() {
        const file = videoNow().path;
        if (preview.dataset.file !== file) {
            preview.dataset.file = file;
            preview.src = await api.fileUrl(file);
            await new Promise(ok => { preview.onloadedmetadata = ok; });
        }
        preview.currentTime = shotNow().t;
        preview.style.filter = Planner.LOOKS[shotNow().look].css;
        preview.play().catch(() => {});
        $('playPause').textContent = 'Pause';
    }

    function showEditor() {
        const s = shotNow();
        $('editTitle').textContent = label(s, editing.index);
        $('scrub').max = videoNow().duration - s.len / state.plan.fps;
        $('scrub').value = s.t;
        $('editVideo').value = s.video;
    }

    // Keeps the card's picture in step with what was chosen in the preview.
    function grabThumb() {
        if (!editing || !preview.videoWidth) return;
        const s = shotNow(), canvas = document.createElement('canvas');
        canvas.width = 192; canvas.height = Math.round(192 * preview.videoHeight / preview.videoWidth);
        canvas.getContext('2d').drawImage(preview, 0, 0, canvas.width, canvas.height);
        s.thumb = canvas.toDataURL('image/jpeg', 0.6);
        const card = $('shots').children[editing.index];
        if (card) card.querySelector('img').src = s.thumb;
    }

    function moveTo(t, video) {
        Planner.moveShot(state.plan, editing.index, state.analysed.videos, t, video);
        showEditor();
        const card = $('shots').children[editing.index];
        if (card) card.querySelector('small').textContent = label(shotNow(), editing.index);
        loadPreview().then(() => preview.addEventListener('seeked', grabThumb, { once: true }));
    }

    function showAlternatives() {
        const box = $('alts');
        box.innerHTML = '';
        for (const c of Planner.alternatives(state.plan, editing.index, input())) {
            const img = document.createElement('img');
            img.src = c.thumb;
            img.title = `${name(state.analysed.videos[c.video].path)} at ${clock(c.t)}`;
            img.onclick = () => moveTo(c.t, c.video);
            box.appendChild(img);
        }
    }

    function openEditor(index) {
        const s = state.plan.shots[index];
        editing = { index, original: { t: s.t, video: s.video, thumb: s.thumb, key: s.key } };
        $('editor').hidden = false;
        preview.className = state.plan.height > state.plan.width ? 'tall' : 'wide';
        $('editVideo').innerHTML = '';
        state.analysed.videos.forEach((v, i) => $('editVideo').add(new Option(name(v.path), i)));
        [...$('shots').children].forEach((c, i) => c.classList.toggle('selected', i === index));
        showEditor();
        showAlternatives();
        loadPreview();
        // A sticky element does not scroll into view by itself, so go to its place in the page.
        const editor = $('editor');
        editor.style.position = 'static';
        window.scrollTo(0, editor.getBoundingClientRect().top + window.scrollY - 8);
        editor.style.position = '';
    }

    function closeEditor() {
        editing = null;
        preview.pause();
        $('editor').hidden = true;
        [...$('shots').children].forEach(c => c.classList.remove('selected'));
    }

    preview.ontimeupdate = () => {
        if (!editing) return;
        const s = shotNow();
        if (preview.currentTime >= s.t + s.len / state.plan.fps || preview.currentTime < s.t - 0.2) preview.currentTime = s.t;
    };
    // timeupdate fires only a few times a second, so short shots are also looped here.
    setInterval(() => { if (editing && !preview.paused) preview.ontimeupdate(); }, 40);
    $('scrub').oninput = () => moveTo(Number($('scrub').value));
    $('editVideo').onchange = () => moveTo(shotNow().t, Number($('editVideo').value));
    for (const b of document.querySelectorAll('[data-move]')) b.onclick = () => moveTo(shotNow().t + Number(b.dataset.move));
    $('playPause').onclick = () => {
        if (preview.paused) preview.play(); else preview.pause();
        $('playPause').textContent = preview.paused ? 'Play' : 'Pause';
    };
    $('undoShot').onclick = () => { Object.assign(shotNow(), editing.original); moveTo(editing.original.t, editing.original.video); };
    $('closeEditor').onclick = closeEditor;
    window.addEventListener('keydown', e => {
        if (!editing || !['ArrowLeft', 'ArrowRight'].includes(e.key) || /INPUT|SELECT/.test(e.target.tagName)) return;
        e.preventDefault();
        moveTo(shotNow().t + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1));
    });

    function showPlan() {
        if (editing) closeEditor();
        const box = $('shots');
        box.innerHTML = '';
        beatLine.draw();
        if (!state.plan) return;
        const vertical = state.plan.height > state.plan.width;
        state.plan.shots.forEach((s, i) => {
            const card = document.createElement('div');
            card.className = 'shot';
            const img = document.createElement('img');
            img.src = s.thumb;
            img.style.filter = Planner.LOOKS[s.look].css;
            img.className = vertical ? 'tall' : 'wide';
            const text = document.createElement('small');
            text.textContent = label(s, i);
            img.onclick = text.onclick = () => openEditor(i);
            const swap = document.createElement('button');
            swap.textContent = 'Replace';
            swap.onclick = () => {
                try { Planner.replace(state.plan, i, input()); showPlan(); openEditor(i); } catch (e) { status(e.message, true); }
            };
            card.append(img, text, swap);
            box.appendChild(card);
        });
        status(`${state.plan.shots.length} shots, ${state.plan.length}s, music from ${state.plan.start.toFixed(1)}s. Click a shot to preview and shift it, then Build.`);
    }

    function replan(keepShots) {
        if (!state.analysed) return;
        const keep = keepShots && state.plan ? state.plan.shots : null;
        try { state.plan = Planner.makePlan({ ...input(), keep }); showPlan(); }
        catch (e) { state.plan = null; showPlan(); status(e.message, true); }
        refresh();
    }

    async function working(task) {
        state.busy = true; state.cancel = false; refresh();
        try { await task(); }
        catch (e) { status(e.message, true); }
        state.busy = false; progress(0); refresh();
    }

    async function analyze() {
        await working(async () => {
            status('Listening to the music…');
            const music = await Analyze.music(await api.readFile(state.music));
            const videos = [];
            for (const [i, path] of state.videos.entries()) {
                let info = await api.cacheGet(path);
                if (!info) {
                    const started = Date.now();
                    info = await Analyze.video(path, await api.fileUrl(path), p => {
                        progress(p);
                        status(`Watching ${name(path)} (${i + 1}/${state.videos.length}): ${Math.round(p * 100)}%, ${Math.round((Date.now() - started) / 1000)}s`);
                    }, () => state.cancel);
                    await api.cachePut(path, info);
                }
                info.fps = await api.videoFps(path).catch(() => 60); // the build asks Resolve again
                videos.push(info);
            }
            state.analysed = { music, videos };
            state.cuts = null;
            state.banned.clear();
            $('abpm').value = music.bpm; $('firstBeat').value = music.firstBeat; $('drop').value = music.drop;
        });
        if (state.analysed) replan();
    }

    async function build() {
        await working(async () => {
            const plan = state.plan;
            status('Building the timeline…');
            const res = await api.build({
                plan, music: state.music, videos: state.analysed.videos.map(v => ({ path: v.path, width: v.width, height: v.height })),
                intensity: settings().intensity, bpm: musicInfo().bpm, render: $('render').checked,
            });
            status(res.message, !res.ok);
        });
    }

    for (const id of ['lookBefore', 'lookAfter'])
        for (const look of Object.keys(Planner.LOOKS)) $(id).add(new Option(look, look));
    const STYLES = {
        free: { order: 'time', length: 30, beats: 4, hook: 0, lookBefore: 'none', lookAfter: 'none', flash: 0, glitch: 0, trans: 80 },
        hook: { order: 'time', length: 18, beats: 1, hook: 8, lookBefore: 'none', lookAfter: 'B&W hard', flash: 50, glitch: 30, trans: 35 },
    };
    $('style').onchange = () => {
        for (const [id, value] of Object.entries(STYLES[$('style').value])) $(id).value = value;
        $('musicStart').disabled = $('style').value === 'hook';
        state.cuts = null;
        replan(false);
    };
    let listening = null;
    $('listen').onclick = async () => {
        if (listening) listening.pause();
        if (!state.music) return;
        const audio = listening = new Audio(await api.fileUrl(state.music));
        audio.onloadedmetadata = () => {
            audio.currentTime = Math.max(0, Number($('drop').value) - 2);
            audio.play();
            setTimeout(() => audio.pause(), 4500);
        };
    };
    for (const type of TYPES) {
        const label = document.createElement('label');
        label.innerHTML = `<input type="checkbox" value="${type}" checked> ${type}`;
        $('types').appendChild(label);
    }
    for (const tab of document.querySelectorAll('.tab')) {
        tab.onclick = () => {
            document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
            document.querySelectorAll('.page').forEach(p => { p.hidden = p.id !== tab.dataset.page; });
            window.dispatchEvent(new Event('resize'));
        };
    }
    if (api) api.onProgress(text => status(text));
    $('addVideo').onclick = async () => { const f = await api.pick('video'); if (f.length) { state.videos = f; state.plan = state.analysed = state.cuts = null; showPlan(); refresh(); } };
    $('addMusic').onclick = async () => { const f = await api.pick('audio'); if (f.length) { stopMix(); state.music = f[0]; state.plan = state.analysed = state.cuts = null; showPlan(); refresh(); } };
    $('analyze').onclick = analyze;
    $('build').onclick = build;
    $('shuffle').onclick = () => { state.seed++; replan(); };
    $('cancel').onclick = () => { state.cancel = true; if (api) api.cancel(); };
    // These change which moments are needed; the styling controls keep the picked shots.
    for (const id of ['length', 'beats', 'format', 'order', 'musicStart', 'abpm', 'firstBeat', 'drop', 'hook']) $(id).onchange = () => {
        // These move the grid the hand-picked cuts were made on.
        if (id !== 'format' && id !== 'order') state.cuts = null;
        replan(false);
    };
    for (const id of ['ramps', 'effects_', 'trans', 'types', 'lookBefore', 'lookAfter', 'flash', 'glitch']) $(id).onchange = () => replan(true);
    window.AutoEdit = { state, refresh, analyze, build };
    refresh();
})();
