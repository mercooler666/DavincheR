// Symbiote tab: turns the clips of the open timeline into a new graphic edit: cut-out subject, red world, titles.
(function () {
    const $ = id => document.getElementById(id);
    const { openVideo, seek } = window.Studio;
    const DEFAULTS = { symTexts: 'SOMETHING IS INSIDE\nSYMBIOTE\nWE ARE ONE\nNO MORE HIDING\nFEED',
        symAbout: 'IT DOES NOT ASK WHO YOU WERE.\nIT ONLY WANTS TO KNOW\nHOW FAR YOU WILL GO.',
        symCards: 'FIRST CONTACT\nSomething moves under the skin. It does not ask who you were, only how far you will go.\n\nHUNGER\nEvery strike feeds it. The more you take, the less of you is left to give back.\n\nWE ARE ONE\nNo more hiding. One body, one voice, and nothing that can pull them apart.' };
    const FIELDS = ['symStyle', 'symCards', 'symShot', 'symSpeed', 'symGlow', 'symRadius', 'symTone', 'symGlitch', 'symDot', 'symClear', 'symTexts', 'symAbout', 'symSeconds', 'symBpm', 'symPower', 'symFont', 'symCut', 'symScope', 'symPulse', 'symPulseAmt', 'symEvery', 'symCutAt', 'symSoft', 'symOutside', 'symAnim'];
    let icons = JSON.parse(localStorage.getItem('speedfx.symbioteIcons') || '[]'), iconImages = [], music = null, musicFile = '', footage = null, video = null, busy = false, analysed = '', picked = '';

    const saved = JSON.parse(localStorage.getItem('speedfx.symbiote') || '{}');
    for (const id of FIELDS) {
        const e = $(id), key = e.type === 'checkbox' ? 'checked' : 'value';
        if (id in DEFAULTS) e.value = DEFAULTS[id];
        if (id in saved) e[key] = saved[id];
        e.addEventListener('input', () => {
            localStorage.setItem('speedfx.symbiote', JSON.stringify(Object.fromEntries(FIELDS.map(n => [n, $(n).type === 'checkbox' ? $(n).checked : $(n).value]))));
            show();
        });
    }
    const say = (text, bad) => { $('symStatus').textContent = text; $('symStatus').className = bad ? 'err' : ''; };
    const card = () => $('symStyle').value === 'card';
    const plan = (clips, fps) => (card() ? Scene.cards : Scene.plan)(clips, music, { ...options(fps), cardText: $('symCards').value,
        shot: Number($('symShot').value), glitch: Number($('symGlitch').value) / 100, icons: icons.length,
        vertical: !!footage && footage.height > footage.width, exact: footage && footage.spot ? footage.spot.frames / footage.fps : 0,
        pulse: $('symPulse').value, every: Number($('symEvery').value), anim: anim() });
    const anim = () => Number($('symAnim').value) / 100;
    const options = fps => ({ fps, seconds: Number($('symSeconds').value) || 18, bpm: Math.max(60, Number($('symBpm').value) || 130),
        titles: $('symTexts').value.split('\n'), about: $('symAbout').value, cut: $('symCut').checked, intensity: Number($('symPower').value) / 100 });
    async function loadIcons() {
        iconImages = [];
        for (const file of icons) {
            const img = new Image();
            try { img.src = await window.speedfx.fileUrl(file); await img.decode(); } catch { /* shown as missing */ }
            iconImages.push(img);
        }
    }
    function show() {
        for (const e of document.querySelectorAll('.symCard')) e.hidden = !card();
        for (const e of document.querySelectorAll('.symComic')) e.hidden = card();
        $('symShotText').textContent = Number($('symShot').value).toFixed(1) + ' s';
        $('symSpeedText').textContent = Math.round($('symSpeed').value) + '%';
        $('symIconName').textContent = icons.length ? icons.length + ' picture(s), one per shot in turn' : 'no icons';
        $('symSecondsText').textContent = $('symSeconds').value + ' s';
        $('symBpm').disabled = !!music;
        $('symMusic').textContent = musicFile ? musicFile.split(/[\\/]/).pop() + (music ? ' · ' + music.bpm + ' BPM' : '') : 'no music: cuts follow the BPM field';
    }

    // ---- What is on the timeline ----
    async function read() {
        const res = await window.speedfx.run({ action: 'symClips', source: localStorage.getItem('speedfx.symbioteSource') || '',
            scope: $('symScope').value, seconds: Number($('symSeconds').value) });
        if (!res.ok) throw new Error(res.message);
        const [head, clips, audio, source, spot] = res.message.split('?');
        localStorage.setItem('speedfx.symbioteSource', source);
        const [fps, width, height] = head.split('*').map(Number);
        const list = clips ? clips.split('|').map(line => {
            const [path, from, length, w, h, alpha] = line.split('*');
            return { path, from: Number(from), length: Number(length), width: Number(w), height: Number(h), alpha: alpha === '1' };
        }) : [];
        const [at, frames] = (spot || '').split('*').map(Number);
        return { fps, width, height, clips: list, audio: audio || '', spot: spot ? { at, frames } : null };
    }
    async function analyse(file) {
        if (file === analysed) return;
        music = null; musicFile = file; analysed = file;
        if (!file) return show();
        say('Listening to the music…');
        try { music = await Analyze.music(await window.speedfx.readFile(file)); say(''); }
        catch { say('Cannot read the beats of this file: using the BPM field', true); }
        show();
    }
    async function open(path) {
        const v = await openVideo(await window.speedfx.fileUrl(path));
        v.dataset.path = path;
        return v;
    }
    async function load() {
        footage = await read();
        await analyse(picked || footage.audio);
        const first = footage.clips[0];
        if (!first) return say('Put one or more videos on the timeline, then press the button.');
        say(footage.spot ? 'Only this shot: ' + (footage.spot.frames / footage.fps).toFixed(1) + ' s' : footage.clips.length + ' clip(s) on the timeline');
        if (video && video.dataset.path === first.path) return;
        try { video = await open(first.path); video.loop = true; } catch { video = null; }
    }
    $('symScope').addEventListener('change', () => load().catch(e => say(e.message, true)));
    $('symIcons').onclick = async () => {
        const files = await window.speedfx.pick('icon');
        icons = files || [];
        localStorage.setItem('speedfx.symbioteIcons', JSON.stringify(icons));
        await loadIcons();
        show();
    };
    $('symPick').onclick = async () => {
        const files = await window.speedfx.pick('audio');
        if (!files || !files.length) return;
        picked = files[0];
        await analyse(picked);
    };

    const shifted = ({ lo, hi }) => {
        const by = Number($('symTone').value) / 100;
        return { lo: +(lo + by).toFixed(3), hi: +(hi + by).toFixed(3) };
    };

    // ---- Preview ----
    const view = $('symView').getContext('2d', { willReadFrequently: true });
    const small = document.createElement('canvas');
    small.width = 480; small.height = 270;
    const sc = small.getContext('2d', { willReadFrequently: true });
    let started = performance.now(), drawn = 0, tones = { lo: 0.18, hi: 0.45 }, tonesAt = -1e9;
    // The panel has no depth map: the middle of the picture stands in for the subject and fades into the background.
    function ink(style) {
        const { width: w, height: h } = small, img = sc.getImageData(0, 0, w, h), d = img.data;
        for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
            const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255 + (Math.random() - 0.5) * 0.08;
            if (style === 'calm') { d[i] = d[i + 1] = d[i + 2] = ((l - 0.5) * 1.1 + 0.54) * 255; continue; }
            const c = l < tones.lo ? [5, 3, 5] : l < tones.hi ? [184, 8, 15] : [242, 237, 235];
            d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
            if (style === 'cut') {
                const dx = (x / w - 0.5) / 0.4, dy = (y / h - 0.6) / 0.42;
                d[i + 3] = 255 * Math.max(0.3, Math.min(1, (1.25 - dx * dx - dy * dy) * 2.5));
            }
        }
        sc.putImageData(img, 0, 0);
    }
    function words(p, f, kind, w, h) {
        const t = p.titles.find(t => t.kind === kind && f >= t.at && f < t.at + t.len);
        if (!t) return;
        view.textAlign = 'center'; view.textBaseline = 'middle';
        if (kind === 'about') {
            view.font = 'bold 22px Arial, sans-serif'; view.fillStyle = '#f2edeb';
            t.text.split('\n').forEach((line, i) => view.fillText(line, w / 2, h * 0.44 + i * 27, w * 0.9));
        } else {
            view.font = `${kind === 'hook' ? 58 : 132}px ${$('symFont').value}, sans-serif`;
            view.fillStyle = kind === 'hook' ? '#fff' : '#e0101b';
            view.fillText(t.text, w / 2, h * (kind === 'hook' ? 0.8 : 0.2), w * 0.92);
        }
    }
    function keepToShot() {
        const c = footage && footage.spot && footage.clips[0];
        if (c && (video.currentTime < c.from - 0.1 || video.currentTime > c.from + c.length)) video.currentTime = c.from;
    }
    // Where the skill icon stands: a fifth of the short side, above the card's text.
    function drawIcon(ctx, w, h, p, f) {
        const icon = p.titles.find(t => t.kind === 'icon' && f >= t.at && f < t.at + t.len);
        const img = icon && iconImages[icon.icon - 1];
        if (!img || !img.naturalWidth) return;
        const size = 0.2 * Math.min(w, h), x = h > w ? w * 0.5 : w * 0.16, y = h * (h > w ? 0.16 : 0.26);
        const k = size / Math.max(img.naturalWidth, img.naturalHeight), iw = img.naturalWidth * k, ih = img.naturalHeight * k;
        ctx.drawImage(img, x - iw / 2, y - ih / 2, iw, ih);
    }
    // The card style: black and white halftone subject beside the icon, the name and the typed text.
    function cardFrame(p, f, shot, time) {
        const w = view.canvas.width, h = view.canvas.height;
        Scene.backdrop(view, w, h, p, f, $('symClear').checked);
        if (video && shot) {
            keepToShot();
            if (video.paused) video.play().catch(() => {});
            video.playbackRate = Number($('symSpeed').value) / 100;
            sc.clearRect(0, 0, small.width, small.height);
            sc.drawImage(video, 0, 0, small.width, small.height);
            if (time - tonesAt > 1000) { tonesAt = time; tones = Scene.levels(sc.getImageData(0, 0, small.width, small.height).data, small.width, small.height); }
            const { lo, hi } = shifted(tones);
            const img = sc.getImageData(0, 0, small.width, small.height), d = img.data, cell = Math.max(2, Number($('symDot').value) / 3);
            for (let y = 0, i = 0; y < small.height; y++) for (let x = 0; x < small.width; x++, i += 4) {
                const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
                const dots = Math.sin(x / cell * 6.2832) * Math.sin(y / cell * 6.2832) * 0.5 + 0.5;
                d[i] = d[i + 1] = d[i + 2] = (l - lo) / (hi - lo) > dots ? 247 : 4;
                if (shot.cut) {
                    const dx = (x / small.width - 0.5) / 0.4, dy = (y / small.height - 0.6) / 0.42;
                    const reach = 1.25 + (20 - Number($('symCutAt').value)) / 60;
                    d[i + 3] = 255 * Math.max(Number($('symOutside').value) / 100, Math.min(1, (reach - dx * dx - dy * dy) * 30 / Number($('symSoft').value)));
                }
                // The same fade as in the render, where the card's text stands.
                if ($('symClear').checked) d[i + 3] *= Math.max(0, Math.min(1, (x / small.width - 0.14) / 0.24));
            }
            sc.putImageData(img, 0, 0);
            const beat = p.beat * Number($('symEvery').value), style = $('symPulse').value;
            const kick = style === 'off' ? 0 : Number($('symPulseAmt').value) / 100 * Math.exp(-(f % beat) / p.beat * 5 * anim());
            const zoom = 1 + 0.12 * kick, shake = style === 'zoom' ? 0 : 14 * kick;
            view.save();
            view.translate(w * 0.66 + shake * Math.sin(f * 2.9), h / 2 + shake * Math.sin(f * 4.3)); view.scale(zoom, zoom);
            view.shadowColor = '#fff'; view.shadowBlur = $('symGlow').value > 0 ? Number($('symRadius').value) : 0;
            view.drawImage(small, -w / 2, -h / 2, w, h);
            view.restore();
        }
        const title = kind => p.titles.find(t => t.kind === kind && f >= t.at && f < t.at + t.len);
        const name = title('name'), desc = title('desc');
        drawIcon(view, w, h, p, f);
        view.textAlign = 'left'; view.textBaseline = 'top';
        if (name) {
            view.font = `56px ${$('symFont').value}, sans-serif`; view.fillStyle = '#ee1217';
            view.fillText(name.text.slice(0, Math.ceil((f - name.at) * anim() / 1.5)), w * 0.06, h * 0.45, w * 0.44);
        }
        if (desc) {
            view.font = '21px Bahnschrift, Arial, sans-serif'; view.fillStyle = '#f2f0ee';
            desc.text.slice(0, Math.ceil((f - desc.at) * anim() / 0.35)).split('\n').forEach((line, i) => view.fillText(line, w * 0.06, h * 0.58 + i * 25, w * 0.44));
        }
        if (shot && shot.flash && f - shot.at < shot.flash) { view.fillStyle = `rgba(255,255,255,${0.6 * (1 - (f - shot.at) / shot.flash)})`; view.fillRect(0, 0, w, h); }
    }
    // Before / after: the untouched footage left of the line.
    function compareLine() {
        const w = view.canvas.width, h = view.canvas.height, split = Number($('symSplit').value) / 100;
        if (!video || split <= 0) return;
        const x = Math.round(w * split);
        view.save(); view.beginPath(); view.rect(0, 0, x, h); view.clip(); view.drawImage(video, 0, 0, w, h); view.restore();
        if (split < 1) { view.fillStyle = '#fff'; view.fillRect(x - 1, 0, 2, h); }
    }
    function frame(time) {
        requestAnimationFrame(frame);
        if ($('symbiote').hidden || document.hidden || busy) { if (video && !video.paused) video.pause(); return; }
        if (time - drawn < 50) return;
        drawn = time;
        const clips = footage && footage.clips.length ? footage.clips : [{ path: '', from: 0, length: 60 }];
        let p;
        try { p = plan(clips, 30); } catch { return; }
        const f = Math.floor((time - started) / 1000 * p.fps) % p.frames;
        const w = view.canvas.width, h = view.canvas.height, shot = p.shots.find(s => f >= s.at && f < s.at + s.len);
        if (p.style === 'card') { cardFrame(p, f, shot, time); return compareLine(); }
        Scene.background(view, w, h, p, f);
        words(p, f, 'title', w, h);
        words(p, f, 'about', w, h);
        if (video && shot) {
            if (video.paused) video.play().catch(() => {});
            sc.clearRect(0, 0, small.width, small.height);
            sc.drawImage(video, 0, 0, small.width, small.height);
            if (time - tonesAt > 1000) { tonesAt = time; tones = Scene.levels(sc.getImageData(0, 0, small.width, small.height).data, small.width, small.height); }
            ink(shot.style);
            const zoom = 1 + (shot.style === 'calm' ? 0.08 * (f - shot.at) / shot.len : 0.09 * Math.exp(-(f % p.beat) / p.beat * 5));
            view.save(); view.translate(w / 2, h / 2); view.scale(zoom, zoom); view.drawImage(small, -w / 2, -h / 2, w, h); view.restore();
            if (shot.flash && f - shot.at < shot.flash) { view.fillStyle = `rgba(255,255,255,${0.8 * (1 - (f - shot.at) / shot.flash)})`; view.fillRect(0, 0, w, h); }
        }
        words(p, f, 'hook', w, h);
        compareLine();
    }

    // ---- Build ----
    // Two tone thresholds per shot, from its own middle frame.
    async function tune(shots, fps) {
        const open_ = {};
        for (const shot of shots) {
            const file = footage.clips[shot.video].path;
            Object.assign(shot, { lo: 0.18, hi: 0.45 });
            try {
                const v = open_[file] = open_[file] || await open(file);
                await seek(v, shot.t + shot.len / fps / 2);
                sc.drawImage(v, 0, 0, small.width, small.height);
                Object.assign(shot, Scene.levels(sc.getImageData(0, 0, small.width, small.height).data, small.width, small.height));
            } catch { /* a format the panel cannot decode keeps the defaults */ }
        }
    }
    async function renderBackground(p, width, height) {
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        const dir = await window.speedfx.symDir();
        for (let f = 0; f < p.frames; f++) {
            if (p.style === 'card') Scene.backdrop(ctx, width, height, p, f, $('symClear').checked);
            else Scene.background(ctx, width, height, p, f);
            await window.speedfx.symFrame(dir, f, canvas.toDataURL('image/png'));
            if (f % 15 === 0) { say('Painting the background ' + Math.round(100 * f / p.frames) + '%'); await new Promise(done => setTimeout(done)); } // not a frame callback: a covered window gets none
        }
        return dir;
    }
    // A see-through layer with the icons only.
    async function renderIcons(p, width, height) {
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d'), dir = await window.speedfx.symDir();
        let shown, url;
        for (let f = 0; f < p.frames; f++) {
            const icon = p.titles.find(t => t.kind === 'icon' && f >= t.at && f < t.at + t.len);
            if (!url || icon !== shown) {
                shown = icon;
                ctx.clearRect(0, 0, width, height);
                drawIcon(ctx, width, height, p, f);
                url = canvas.toDataURL('image/png');
            }
            await window.speedfx.symFrame(dir, f, url);
            if (f % 15 === 0) { say('Painting the icons ' + Math.round(100 * f / p.frames) + '%'); await new Promise(done => setTimeout(done)); }
        }
        return dir;
    }
    $('symGo').onclick = async () => {
        busy = true;
        $('symGo').disabled = true;
        try {
            say('Reading the timeline…');
            await load();
            if (!footage.clips.length) throw new Error('Put one or more videos on the timeline first');
            const p = plan(footage.clips, footage.fps);
            say('Looking at the shots…');
            await tune(p.shots, p.fps);
            // Half size is plenty for a background and renders four times faster.
            const dir = await renderBackground(p, Math.round(footage.width / 2), Math.round(footage.height / 2));
            const iconLayer = p.style === 'card' && iconImages.some(i => i.naturalWidth) ? await renderIcons(p, footage.width, footage.height) : '';
            const shots = p.shots.map(s => {
                const c = footage.clips[s.video];
                const tall = footage.height > footage.width, isCard = p.style === 'card';
                return { ...s, ...(isCard ? shifted(s) : {}), hits: p.hits.filter(h => h >= s.at && h < s.at + s.len).map(h => (h - s.at) / p.fps), path: c.path, w: c.width, h: c.height, alpha: c.alpha, zoom: Planner.fillZoom(c, footage),
                    speed: isCard ? Number($('symSpeed').value) / 100 : 1, glow: isCard ? Number($('symGlow').value) / 100 : 0,
                    pan: isCard && !tall && Math.round(footage.width * 0.16), tilt: isCard && tall && Math.round(footage.height * 0.13) };
            });
            const res = await window.speedfx.symBuild({ shots, titles: p.titles.filter(t => t.kind !== 'icon'), frames: p.frames, fps: p.fps, width: footage.width, height: footage.height,
                cut: $('symCut').checked, cutAt: Number($('symCutAt').value) / 100, soft: Number($('symSoft').value) / 100, outside: Number($('symOutside').value) / 100,
                anim: anim(), spot: footage.spot ? footage.spot.at : false, source: localStorage.getItem('speedfx.symbioteSource'), card: p.style === 'card', clear: $('symClear').checked, iconLayer, dot: Number($('symDot').value), radius: Number($('symRadius').value), glitch: Number($('symGlitch').value) / 100, music: footage.spot ? '' : musicFile, musicStart: p.musicStart, bpm: (music ? music.bpm : Number($('symBpm').value)) / Number($('symEvery').value), intensity: Number($('symPulseAmt').value) / 100, background: dir, font: $('symFont').value });
            say(res.message, !res.ok);
        } catch (e) {
            say(e.message, true);
        } finally {
            busy = false;
            $('symGo').disabled = false;
            started = performance.now();
        }
    };

    show();
    if (window.speedfx) {
        loadIcons();
        window.speedfx.onProgress(text => { if (busy) say(text); });
        document.querySelector('.tab[data-page=symbiote]').addEventListener('click', () => {
            started = performance.now();
            load().catch(e => say(e.message, true));
        });
    }
    requestAnimationFrame(frame);
})();
