// Motion Blur, Depth, Color and Enhancer tabs.
(function () {
    const $ = id => document.getElementById(id);
    const num = id => Number($(id).value);
    const connected = !!window.speedfx;

    // Each tab shows what Resolve answered in the shared status line.
    function place(page) { $(page).prepend($('status')); }
    for (const tab of document.querySelectorAll('.tab')) tab.addEventListener('click', () => {
        if (tab.dataset.page !== 'auto') place(tab.dataset.page);
    });

    const fx = (kind, inputs, all) => send({ action: 'fx', kind, inputs, all });
    const off = (kind, all) => send({ action: 'fxRemove', kind, all });

    // ---- Version and updates ----
    async function update() {
        $('updateText').textContent = 'checking…';
        const res = await window.speedfx.checkUpdate();
        $('openUpdate').hidden = !res.newer;
        $('updateText').textContent = !res.ok ? res.message : res.newer ? 'version ' + res.latest + ' is available' : 'up to date';
        return res;
    }
    let installed = false;
    async function install() {
        $('openUpdate').disabled = true;
        $('updateText').textContent = 'updating…';
        const res = await window.speedfx.update();
        installed = res.ok;
        $('openUpdate').hidden = res.ok;
        $('openUpdate').disabled = false;
        $('updateText').textContent = res.message;
    }
    $('checkUpdate').onclick = update;
    $('openUpdate').onclick = install;
    $('autoUpdate').checked = !!localStorage.getItem('speedfx.autoupdate');
    $('autoUpdate').onchange = () => localStorage.setItem('speedfx.autoupdate', $('autoUpdate').checked ? '1' : '');
    if (connected) {
        window.speedfx.version().then(v => { $('version').textContent = 'v' + v; });
        update().then(res => { if (res.newer && $('autoUpdate').checked && !installed) install(); });
    }

    // ---- DLSS 5 NR ----
    const NR = ['nrModel', 'nrStyle', 'nrStrength', 'nrBars', 'nrQuality', 'nrCodec'];
    const value = id => $(id).type === 'checkbox' ? $(id).checked : $(id).value;
    function dlssState() {
        const preset = localStorage.getItem('speedfx.vePreset');
        $('veName').textContent = localStorage.getItem('speedfx.ve') || 'not found';
        $('presetName').textContent = preset ? preset.split(/[\\/]/).pop() : '';
        $('presetClear').hidden = !preset;
        for (const id of ['nrModel', 'nrStyle', 'nrStrength', 'nrBars']) $(id).disabled = !!preset;
        $('nrStrengthText').textContent = Number($('nrStrength').value).toFixed(2);
    }
    const saved = JSON.parse(localStorage.getItem('speedfx.nr') || '{}');
    for (const id of NR) {
        if (id in saved) { if ($(id).type === 'checkbox') $(id).checked = saved[id]; else $(id).value = saved[id]; }
        $(id).oninput = () => { localStorage.setItem('speedfx.nr', JSON.stringify(Object.fromEntries(NR.map(n => [n, value(n)])))); dlssState(); };
    }
    async function choose(kind, key) {
        const picked = await window.speedfx.pick(kind);
        if (picked && picked.length) localStorage.setItem(key, picked[0]);
        dlssState();
    }
    $('vePick').onclick = () => choose('ve', 'speedfx.ve');
    $('presetPick').onclick = () => choose('preset', 'speedfx.vePreset');
    $('presetClear').onclick = () => { localStorage.removeItem('speedfx.vePreset'); dlssState(); };
    $('veSite').onclick = () => window.speedfx.openPage('ve');
    async function runDlss(seconds) {
        $('dlssRun').disabled = $('dlssTest').disabled = true;
        $('status').className = ''; $('status').textContent = 'DLSS: starting…';
        const res = await window.speedfx.dlss({ exe: localStorage.getItem('speedfx.ve'), preset: localStorage.getItem('speedfx.vePreset'), seconds,
            model: value('nrModel'), style: Number(value('nrStyle')), strength: Number(value('nrStrength')), bars: value('nrBars'),
            quality: value('nrQuality'), codec: value('nrCodec') });
        $('status').className = res.ok ? '' : 'err'; $('status').textContent = res.message;
        $('dlssRun').disabled = $('dlssTest').disabled = false;
    }
    // The original lies on top and is cut away from the left edge as the slider moves right.
    const split = () => { $('nrBefore').style.clipPath = `inset(0 0 0 ${$('nrSplit').value}%)`; };
    $('nrSplit').oninput = split;
    split();
    $('nrShow').onclick = async () => {
        $('nrShow').disabled = true;
        $('status').className = ''; $('status').textContent = 'DLSS: preview…';
        const res = await window.speedfx.frame({ exe: localStorage.getItem('speedfx.ve'), preset: localStorage.getItem('speedfx.vePreset'),
            model: value('nrModel'), style: Number(value('nrStyle')), strength: Number(value('nrStrength')), bars: value('nrBars') });
        if (res.ok) {
            const fresh = '?' + Date.now();
            $('nrBefore').src = await window.speedfx.fileUrl(res.before) + fresh;
            $('nrAfter').src = await window.speedfx.fileUrl(res.after) + fresh;
            $('nrBox').hidden = false;
        }
        $('status').className = res.ok ? '' : 'err';
        $('status').textContent = res.ok ? 'Preview: left side is the original, right side is DLSS' : res.message;
        $('nrShow').disabled = false;
    };
    // Narrow window.
    const narrow = on => {
        localStorage.setItem('speedfx.narrow', on ? '1' : '');
        $('narrow').textContent = on ? 'Wide' : 'Narrow';
        if (connected) window.speedfx.narrow(on);
    };
    $('narrow').onclick = () => narrow(!localStorage.getItem('speedfx.narrow'));
    if (localStorage.getItem('speedfx.narrow')) narrow(true);
    $('dlssRun').onclick = () => runDlss();
    $('dlssTest').onclick = () => runDlss(2);
    dlssState();
    if (connected) {
        window.speedfx.onProgress(text => { if (text.startsWith('DLSS:')) $('status').textContent = text; });
        if (!localStorage.getItem('speedfx.ve')) window.speedfx.findCli().then(exe => { if (exe) localStorage.setItem('speedfx.ve', exe); dlssState(); });
    }

    // ---- Motion blur ----
    $('blurKind').onchange = () => {
        const kind = $('blurKind').value;
        for (const e of document.querySelectorAll('.rv, .rsmbOnly')) e.hidden = kind === 'resolveblur';
        document.querySelector('.bm').hidden = kind !== 'resolveblur';
    };
    $('blurApply').onclick = () => {
        const kind = $('blurKind').value;
        fx(kind, kind === 'resolveblur' ? { motionBlur: num('bmStrength') }
            : { MBAmount: num('mbAmount'), MBSensitivity: num('mbSens'), menuTrackFrame: num('mbTrack'), UseGPU: $('mbGpu').checked ? 1 : 0 },
        $('blurAll').checked);
    };
    $('blurRemove').onclick = () => off($('blurKind').value, $('blurAll').checked);

    // ---- Depth of field ----
    $('dofApply').onclick = () => fx('cinefocus', { focusDistance: num('focus'), apertureFaster: num('aperture'),
        focusExtendRange: num('range_'), highlightBoost: num('boost'), apertureisShaped: num('blades') !== 6 ? 1 : 0,
        apertureNumBlades: num('blades'), isFocusPeaking: $('peaking').checked ? 1 : 0 }, $('dofAll').checked);
    $('dofRemove').onclick = () => off('cinefocus', $('dofAll').checked);

    // ---- Enhancer ----
    const inputs = {
        rezup: () => ({ mode: num('rezMode'), sharpenAmnt: num('rezAmount'), prefilter: num('rezPre') }),
        ultrasharpen: () => ({ sharpenStrength: num('sharpAmount') }),
        denoise: () => ({ temporalLumaThresh: num('nrAmount'), temporalChromaThresh: num('nrAmount'),
            spatialLumaThresh: num('nrAmount') / 2, spatialChromaThresh: num('nrAmount') }),
        deflicker: () => ({}),
        deblur: () => ({}),
    };
    // The AI method has no strength of its own.
    $('rezMode').onchange = () => { $('rezAmount').disabled = $('rezMode').value === '4'; };
    for (const b of document.querySelectorAll('[data-fx]')) b.onclick = () => fx(b.dataset.fx, inputs[b.dataset.fx](), $('fxAll').checked);
    for (const b of document.querySelectorAll('[data-off]')) b.onclick = () => off(b.dataset.off, $('fxAll').checked);
    $('scaleApply').onclick = () => send({ action: 'superscale', scale: $('scale').value, all: $('fxAll').checked });
    if (connected) window.speedfx.status().then(s => {
        $('gpuInfo').textContent = !s.gpu ? 'NVIDIA GPU not found' : s.platform === 'mac' ? s.gpu + '. Resolve uses Metal.'
            : s.gpu + '. Check DaVinci Resolve → Preferences → Memory and GPU: processing mode CUDA.';
    });

    // ---- PowerGrade from a reference ----
    let reference = null, shot = null, refVideo = null, refFile = '';

    function toCanvas(canvas, source, w, h) {
        const scale = Math.min(1, 480 / Math.max(w, h));
        canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
        canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
        return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    }
    const once = (target, event) => new Promise((done, fail) => {
        target.addEventListener(event, done, { once: true });
        target.addEventListener('error', () => fail(new Error('Cannot open this file')), { once: true });
    });
    async function openVideo(url) {
        const video = document.createElement('video');
        video.muted = true; video.preload = 'auto';
        const ready = once(video, 'loadeddata');
        video.src = url;
        await ready;
        return video;
    }
    async function seek(video, time) {
        const done = once(video, 'seeked');
        video.currentTime = Math.max(0, Math.min(video.duration - 0.05, time));
        await done;
    }
    function say(text, bad) { $('status').textContent = text; $('status').className = bad ? 'err' : ''; }
    const guard = task => async () => { try { await task(); } catch (e) { say(e.message, true); } };

    function preview() {
        if (!reference || !shot) return;
        const map = Grade.matcher(Grade.stats(shot.data), Grade.stats(reference.data), num('gradeStrength') / 100);
        const out = new ImageData(new Uint8ClampedArray(shot.data), shot.width, shot.height);
        for (let i = 0; i < out.data.length; i += 4) {
            const [r, g, b] = map(out.data[i] / 255, out.data[i + 1] / 255, out.data[i + 2] / 255);
            out.data[i] = r * 255; out.data[i + 1] = g * 255; out.data[i + 2] = b * 255;
        }
        $('outCanvas').width = shot.width; $('outCanvas').height = shot.height;
        $('outCanvas').getContext('2d').putImageData(out, 0, 0);
    }
    async function frameOfReference() {
        await seek(refVideo, num('refTime'));
        reference = toCanvas($('refCanvas'), refVideo, refVideo.videoWidth, refVideo.videoHeight);
        $('refTimeText').textContent = num('refTime').toFixed(1) + ' s';
        preview();
    }
    $('refPick').onclick = guard(async () => {
        const picked = await window.speedfx.pick('reference');
        if (!picked || !picked.length) return;
        refFile = picked[0];
        const url = await window.speedfx.fileUrl(refFile);
        $('refName').textContent = refFile.split(/[\\/]/).pop();
        const picture = /\.(png|jpe?g|webp|bmp)$/i.test(refFile);
        $('refTimeRow').hidden = picture;
        if (picture) {
            const image = new Image();
            const ready = once(image, 'load');
            image.src = url;
            await ready;
            reference = toCanvas($('refCanvas'), image, image.naturalWidth, image.naturalHeight);
            preview();
        } else {
            refVideo = await openVideo(url);
            $('refTime').max = refVideo.duration;
            $('refTime').value = refVideo.duration / 3;
            await frameOfReference();
        }
    });
    $('refTime').onchange = guard(frameOfReference);
    // The clip under the playhead: its file and where the playhead, start and end are in it.
    async function sourceClip() {
        const res = await window.speedfx.run({ action: 'source' });
        if (!res.ok) throw new Error(res.message);
        const parts = res.message.split(';');
        const [now, from, to] = parts.splice(-3).map(Number);
        return { file: parts.join(';'), now, from, to };
    }
    $('shotGrab').onclick = guard(async () => {
        say('Reading the shot…');
        const { file, now } = await sourceClip();
        const video = await openVideo(await window.speedfx.fileUrl(file));
        await seek(video, now);
        shot = toCanvas($('tgtCanvas'), video, video.videoWidth, video.videoHeight);
        video.removeAttribute('src'); video.load();
        say('Shot taken');
        preview();
    });

    // ---- Realism ----
    let real = null;
    // Frames from all over the clip, so the grade fits the whole of it; the one under the playhead is shown.
    async function realShot() {
        const { file, now, from, to } = await sourceClip();
        const canvas = document.createElement('canvas'), frames = [];
        let shown, still = false;
        try {
            const video = await openVideo(await window.speedfx.fileUrl(file));
            for (const time of [now, ...[0.1, 0.3, 0.5, 0.7, 0.9].map(k => from + (to - from) * k)]) {
                await seek(video, time);
                if (!video.videoWidth) throw new Error('no picture');
                const data = toCanvas(canvas, video, video.videoWidth, video.videoHeight);
                shown = shown || data;
                frames.push(data.data);
            }
            video.removeAttribute('src'); video.load();
        } catch {
            // A codec the panel cannot play, or a still picture: ask Resolve for the frame.
            const res = await window.speedfx.still();
            if (!res.ok) throw new Error(res.message);
            const image = new Image();
            const ready = once(image, 'load');
            image.src = await window.speedfx.fileUrl(res.file) + '?' + Date.now();
            await ready;
            shown = toCanvas(canvas, image, image.naturalWidth, image.naturalHeight);
            frames.length = 0; frames.push(shown.data);
            still = true;
        }
        const pixels = new Uint8ClampedArray(frames.reduce((n, f) => n + f.length, 0));
        frames.reduce((at, f) => { pixels.set(f, at); return at + f.length; }, 0);
        real = { shown, stats: Grade.stats(pixels), still };
    }
    const realMap = () => Grade.realism(real.stats, num('realStrength') / 100);
    function drawReal() {
        if (!real) return;
        const map = realMap(), { shown } = real;
        const out = new ImageData(new Uint8ClampedArray(shown.data), shown.width, shown.height);
        for (let i = 0; i < out.data.length; i += 4) {
            const [r, g, b] = map(out.data[i] / 255, out.data[i + 1] / 255, out.data[i + 2] / 255);
            out.data[i] = r * 255; out.data[i + 1] = g * 255; out.data[i + 2] = b * 255;
        }
        for (const [id, data] of [['realBefore', shown], ['realAfter', out]]) {
            $(id).width = data.width; $(id).height = data.height;
            $(id).getContext('2d').putImageData(data, 0, 0);
        }
        $('realBox').hidden = false;
    }
    const realNote = () => real.still ? ' (the panel cannot play this file: analysed the frame from Resolve, with any grade already on it)' : '';
    $('realShow').onclick = guard(async () => {
        say('Analysing the clip…');
        await realShot();
        drawReal();
        say('Left: original, right: Realism' + realNote());
    });
    $('realApply').onclick = guard(async () => {
        const strength = num('realStrength');
        if (!strength) throw new Error('Strength is 0: nothing to apply');
        say('Analysing the clip…');
        // Always read again: the playhead may have moved since the preview.
        await realShot();
        drawReal();
        say('Saving the grade…');
        const res = await window.speedfx.grade({ cube: Grade.cube(realMap()), name: 'Realism', all: $('realAll').checked });
        say(res.message + (res.ok ? realNote() : ''), !res.ok);
    });
    // ---- Film looks ----
    // AnalogDamage starts as a cropped 4:3 tube with its own colours: keep the frame whole and leave colour to the LUT.
    const tapeInputs = t => ({
        signalNoise: t.signalNoise, signalChromaNoise: t.chromaNoise, signalDetailLoss: t.detailLoss,
        signalChromaDetailLoss: t.chromaDetailLoss, signalGhosting: t.ghosting, signalGhostOffset: t.ghostOffset,
        signalChromaOffset: t.chromaOffset, lineSharp: t.lineSharp, telecineVignetting: t.vignetting,
        vhsShakyFootJitter: t.jitter, vhsShakyFootHeight: t.foot,
        dialsBrightness: 0, dialsContrast: 1, dialsSaturation: 1, dialsTint: 0,
        scanIsEnabled: 0, scanHShift: 0, scanOverscan: 1, scanVScale: 1, scanVBlanking: 0,
    });
    for (const [id, look] of Object.entries(Grade.FILMS)) {
        const button = document.createElement('button');
        button.className = 'look';
        button.dataset.look = id;
        button.append(document.createElement('canvas'), look.name);
        button.onclick = guard(async () => {
            const strength = num('lookStrength');
            if (!strength) throw new Error('Strength is 0: nothing to apply');
            say('Saving the look…');
            const res = await window.speedfx.grade({ cube: Grade.cube(Grade.film(id, strength / 100)), name: look.name,
                fixed: strength, all: $('lookAll').checked, tape: look.tape && tapeInputs(look.tape) });
            say(res.message, !res.ok);
        });
        $('looks').append(button);
    }
    $('lookPreview').onclick = guard(async () => {
        say('Reading the shot…');
        await realShot();
        const { shown } = real, full = document.createElement('canvas');
        full.width = shown.width; full.height = shown.height;
        full.getContext('2d').putImageData(shown, 0, 0);
        const data = toCanvas(document.createElement('canvas'), full, shown.width / 2, shown.height / 2);
        for (const button of document.querySelectorAll('[data-look]')) {
            const map = Grade.film(button.dataset.look, num('lookStrength') / 100);
            const out = new ImageData(new Uint8ClampedArray(data.data), data.width, data.height);
            for (let i = 0; i < out.data.length; i += 4) {
                const [r, g, b] = map(out.data[i] / 255, out.data[i + 1] / 255, out.data[i + 2] / 255);
                out.data[i] = r * 255; out.data[i + 1] = g * 255; out.data[i + 2] = b * 255;
            }
            const canvas = button.firstChild;
            canvas.width = out.width; canvas.height = out.height;
            canvas.getContext('2d').putImageData(out, 0, 0);
            await new Promise(requestAnimationFrame);
        }
        say('Colour preview of your shot. The VHS tape noise shows only in Resolve' + realNote());
    });
    $('vhsOff').onclick = () => send({ action: 'fxRemove', kind: 'vhs', all: $('lookAll').checked });

    $('realStrength').oninput = drawReal;
    $('realSplit').oninput = () => { $('realAfter').style.clipPath = `inset(0 0 0 ${$('realSplit').value}%)`; };
    $('gradeStrength').onchange = guard(async () => preview());
    // Shows the shot under the playhead with the look, then applies it.
    $('lookTeal').onclick = guard(async () => {
        const strength = num('lookStrength');
        if (!strength) throw new Error('Strength is 0: nothing to apply');
        const map = Grade.tealOrange(strength / 100);
        say('Saving the look…');
        const res = await window.speedfx.grade({ cube: Grade.cube(map), name: 'Teal and Orange', fixed: strength, all: $('lookAll').checked });
        say(res.message, !res.ok);
    });
    $('gradeApply').onclick = guard(async () => {
        if (!reference || !shot) throw new Error('Choose a reference and take a shot first');
        say('Saving the grade…');
        const map = Grade.matcher(Grade.stats(shot.data), Grade.stats(reference.data), num('gradeStrength') / 100);
        const res = await window.speedfx.grade({ cube: Grade.cube(map), name: $('gradeName').value || 'look', all: $('gradeAll').checked });
        say(res.message, !res.ok);
    });
})();
