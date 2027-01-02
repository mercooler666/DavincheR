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
    // Before / after viewers (Enhancer: nr…, Motion Blur: mb…). The original lies on top, left of the slider's line.
    for (const p of ['nr', 'mb']) {
        const split = () => {
            $(p + 'Before').style.clipPath = `inset(0 ${100 - $(p + 'Split').value}% 0 0)`;
            $(p + 'Box').querySelector('.compare').style.setProperty('--split', $(p + 'Split').value + '%');
        };
        $(p + 'Split').oninput = split;
        split();
    }
    $('nrShow').onclick = async () => {
        $('nrShow').disabled = true;
        $('status').className = ''; $('status').textContent = 'DLSS: preview…';
        const res = await window.speedfx.frame({ exe: localStorage.getItem('speedfx.ve'), preset: localStorage.getItem('speedfx.vePreset'),
            model: value('nrModel'), style: Number(value('nrStyle')), strength: Number(value('nrStrength')), bars: value('nrBars') });
        if (res.ok) {
            const fresh = '?' + Date.now();
            $('nrBefore').src = await window.speedfx.fileUrl(res.before) + fresh;
            $('nrAfter').src = await window.speedfx.fileUrl(res.after) + fresh;
            $('nrNote').textContent = 'Left: original, right: DLSS. Drag the line.';
        }
        $('status').className = res.ok ? '' : 'err';
        $('status').textContent = res.ok ? 'DLSS preview ready' : res.message;
        $('nrShow').disabled = false;
    };
    // The frame as Resolve shows it now, kept as its own copy: the still file is overwritten by the next grab.
    async function grab(p) {
        const res = await window.speedfx.still();
        if (!res.ok) { $(p + 'Note').textContent = res.message; return ''; }
        const img = new Image();
        img.src = await window.speedfx.fileUrl(res.file) + '?' + Date.now();
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
        canvas.getContext('2d').drawImage(img, 0, 0);
        return canvas.toDataURL('image/jpeg', 0.92);
    }
    async function showFrame(p) {
        const frame = await grab(p);
        if (!frame) return;
        $(p + 'Before').src = $(p + 'After').src = frame;
        $(p + 'Note').textContent = 'This frame as it is. ' + (p === 'nr' ? 'Preview DLSS, or apply an effect to compare before and after.' : 'Apply the blur to compare before and after.');
    }
    // An effect shows what it did to the frame.
    async function compared(p, work) {
        const before = await grab(p);
        await work();
        const after = await grab(p);
        if (!before || !after) return;
        $(p + 'Before').src = before;
        $(p + 'After').src = after;
        $(p + 'Note').textContent = 'Left: before the change, right: after. Drag the line.';
    }
    for (const [page, p] of [['enhancer', 'nr'], ['blur', 'mb']]) {
        $(p + 'Refresh').onclick = () => showFrame(p);
        if (connected) document.querySelector(`.tab[data-page=${page}]`).addEventListener('click', () => showFrame(p));
    }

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
    // Slider and number show the same value. RSMB's amount 0.5 is a 180 degree shutter.
    const shutter = () => { $('mbShutter').textContent = num('mbAmount') < 0 ? 'sharpens streaks' : 'shutter ' + Math.round(num('mbAmount') * 360) + '°'; };
    for (const box of document.querySelectorAll('[data-for]')) {
        const slider = $(box.dataset.for);
        box.value = slider.value;
        slider.addEventListener('input', () => { box.value = slider.value; shutter(); });
        box.onchange = () => { slider.value = box.value; box.value = slider.value; shutter(); };
    }
    for (const b of document.querySelectorAll('[data-blur]')) b.onclick = () => { $('mbAmount').value = b.dataset.blur; $('mbAmount').dispatchEvent(new Event('input')); };
    shutter();
    $('blurApply').onclick = () => {
        const kind = $('blurKind').value;
        compared('mb', () => fx(kind, kind === 'resolveblur' ? { motionBlur: num('bmStrength') }
            : { MBAmount: num('mbAmount'), MBSensitivity: num('mbSens'), menuTrackFrame: num('mbTrack'), UseGPU: $('mbGpu').checked ? 1 : 0 },
        $('blurAll').checked));
    };
    $('blurRemove').onclick = () => compared('mb', () => off($('blurKind').value, $('blurAll').checked));

    for (const [page, button] of [['blur', 'blurApply'], ['depth', 'dofApply']])
        for (const e of $(page).querySelectorAll('input:not([type=checkbox]), select'))
            e.addEventListener('change', () => { if ($(page + 'Live').checked) $(button).click(); });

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
    for (const b of document.querySelectorAll('[data-fx]')) b.onclick = () => compared('nr', () => fx(b.dataset.fx, inputs[b.dataset.fx](), $('fxAll').checked));
    for (const b of document.querySelectorAll('[data-off]')) b.onclick = () => compared('nr', () => off(b.dataset.off, $('fxAll').checked));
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
        if (reference || shot) document.querySelector('.three').classList.add('filled');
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

    window.Studio = { sourceClip, openVideo, seek, toCanvas, once, say, guard };
    let drawing = 0;
    $('gradeStrength').oninput = () => { cancelAnimationFrame(drawing); drawing = requestAnimationFrame(guard(async () => preview())); };
    $('gradeApply').onclick = guard(async () => {
        if (!reference || !shot) throw new Error('Choose a reference and take a shot first');
        say('Saving the grade…');
        const map = Grade.matcher(Grade.stats(shot.data), Grade.stats(reference.data), num('gradeStrength') / 100);
        const res = await window.speedfx.grade({ cube: Grade.cube(map), name: $('gradeName').value || 'look', all: $('gradeAll').checked });
        say(res.message, !res.ok);
    });
})();
