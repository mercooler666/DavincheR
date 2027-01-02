// Color tab: the clip under the playhead plays in the panel through each look on the GPU. Nothing changes until Apply.
(function () {
    const $ = id => document.getElementById(id);
    const { sourceClip, openVideo, seek, toCanvas, once, say, guard } = window.Studio;

    const LOOKS = [['realism', 'Realism'], ...Object.entries(Grade.FILMS).map(([id, f]) => [id, f.name]), ['teal', 'Teal and Orange']];
    const TILE_W = 192, TILE_H = 108;
    const strength = {};
    const strengthOf = id => strength[id] ?? (id === 'realism' ? 100 : 80);
    let selected = 'realism';
    let clip = null;          // { key, picture: <video> or <img>, w, h, stats, still }
    let loading = null, dirty = true, tilesAt = 0, paused = false;   // paused: by the user, not by a hidden tab

    const mapOf = (id, amount) => id === 'realism' ? Grade.realism(clip.stats, amount / 100)
        : id === 'teal' ? Grade.tealOrange(amount / 100) : Grade.film(id, amount / 100);

    // ---- GPU: one context draws the big view and every tile ----
    const glCanvas = document.createElement('canvas');
    const gl = glCanvas.getContext('webgl2');
    let program, frame, uniforms;
    const luts = new Map();   // 'id:size' -> { amount, texture }
    function setup() {
        const shader = (type, source) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, '#version 300 es\nprecision highp float; precision highp sampler3D;\n' + source);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
            return s;
        };
        program = gl.createProgram();
        gl.attachShader(program, shader(gl.VERTEX_SHADER, `out vec2 uv;
            void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`));
        // The tape part only hints at what Resolve's Analog Damage will do.
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `in vec2 uv; out vec4 color;
            uniform sampler2D picture; uniform sampler3D lut; uniform float size, split, time; uniform vec4 tape;
            float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
            vec3 look(vec3 c) { return texture(lut, c * ((size - 1.0) / size) + 0.5 / size).rgb; }
            void main() {
                if (uv.x < split) { color = vec4(texture(picture, uv).rgb, 1.0); return; }
                vec3 c = texture(picture, uv).rgb;
                if (tape.x > 0.0) c = vec3(texture(picture, uv + vec2(tape.y, 0.0)).r, c.g, texture(picture, uv - vec2(tape.y, 0.0)).b);
                c = look(c);
                if (tape.x > 0.0) {
                    c += (rnd(floor(uv * vec2(640.0, 360.0)) + fract(time)) - 0.5) * tape.x * 0.3;
                    c *= 1.0 - tape.z * 0.5 * step(0.5, fract(uv.y * 180.0));
                    c *= 1.0 - tape.w * smoothstep(0.3, 0.75, distance(uv, vec2(0.5)));
                }
                color = vec4(c, 1.0);
            }`));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);
        uniforms = Object.fromEntries(['picture', 'lut', 'size', 'split', 'time', 'tape'].map(n => [n, gl.getUniformLocation(program, n)]));
        gl.uniform1i(uniforms.picture, 0);
        gl.uniform1i(uniforms.lut, 1);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        frame = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, frame);
        for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    function lut(id, size) {
        const key = id + ':' + size, amount = strengthOf(id);
        let entry = luts.get(key);
        if (entry && entry.amount === amount) return entry.texture;
        if (!entry) luts.set(key, entry = { texture: gl.createTexture() });
        const map = mapOf(id, amount), data = new Uint8Array(size * size * size * 3);
        for (let b = 0, i = 0; b < size; b++)
            for (let g = 0; g < size; g++)
                for (let r = 0; r < size; r++)
                    for (const v of map(r / (size - 1), g / (size - 1), b / (size - 1))) data[i++] = Math.round(v * 255);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_3D, entry.texture);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, size, size, size, 0, gl.RGB, gl.UNSIGNED_BYTE, data);
        for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        entry.amount = amount;
        return entry.texture;
    }
    // Draws into the top left corner of the GPU canvas and copies it to a visible one.
    function render(target, id, size, w, h, split) {
        const texture = lut(id, size), tape = id !== 'realism' && id !== 'teal' && Grade.FILMS[id].tape;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_3D, texture);
        gl.viewport(0, glCanvas.height - h, w, h);
        gl.uniform1f(uniforms.size, size);
        gl.uniform1f(uniforms.split, split);
        gl.uniform1f(uniforms.time, performance.now() / 1000);
        gl.uniform4f(uniforms.tape, tape ? tape.signalNoise : 0, tape ? tape.chromaOffset : 0, tape ? tape.lineSharp : 0, tape ? tape.vignetting : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (target.width !== w || target.height !== h) { target.width = w; target.height = h; }
        target.getContext('2d').drawImage(glCanvas, 0, 0, w, h, 0, 0, w, h);
    }

    // ---- The clip ----
    // Frames from all over the clip, so Realism fits the whole of it.
    async function analyse(file, now, from, to) {
        const canvas = document.createElement('canvas'), frames = [];
        const video = await openVideo(await window.speedfx.fileUrl(file));
        for (const time of [now, ...[0.1, 0.3, 0.5, 0.7, 0.9].map(k => from + (to - from) * k)]) {
            await seek(video, time);
            if (!video.videoWidth) throw new Error('no picture');
            frames.push(toCanvas(canvas, video, video.videoWidth, video.videoHeight).data);
        }
        await seek(video, now);
        const pixels = new Uint8ClampedArray(frames.reduce((n, f) => n + f.length, 0));
        frames.reduce((at, f) => { pixels.set(f, at); return at + f.length; }, 0);
        return { video, stats: Grade.stats(pixels) };
    }
    async function read() {
        const { file, now, from, to } = await sourceClip();
        const key = [file, from, to].join('|');
        if (clip && clip.key === key) return;
        let next;
        try {
            const { video, stats } = await analyse(file, now, from, to);
            next = { key, picture: video, w: video.videoWidth, h: video.videoHeight, from, to, stats, still: false };
        } catch {
            // A codec the panel cannot play, or a still picture: ask Resolve for the frame.
            const res = await window.speedfx.still();
            if (!res.ok) throw new Error(res.message);
            const image = new Image();
            const ready = once(image, 'load');
            image.src = await window.speedfx.fileUrl(res.file) + '?' + Date.now();
            await ready;
            const data = toCanvas(document.createElement('canvas'), image, image.naturalWidth, image.naturalHeight);
            next = { key, picture: image, w: image.naturalWidth, h: image.naturalHeight, stats: Grade.stats(data.data), still: true };
        }
        if (clip && !clip.still) { clip.picture.pause(); clip.picture.removeAttribute('src'); clip.picture.load(); }
        clip = next;
        // Realism is built from the clip, so its tables are stale now.
        for (const key of [...luts.keys()]) if (key.startsWith('realism:')) { gl.deleteTexture(luts.get(key).texture); luts.delete(key); }
        const scale = Math.min(1, 960 / clip.w);
        glCanvas.width = Math.max(TILE_W, Math.round(clip.w * scale));
        glCanvas.height = Math.max(TILE_H, Math.round(clip.h * scale));
        $('lookScrub').hidden = $('lookPlay').hidden = clip.still;
        paused = false;
        if (!clip.still) { $('lookScrub').min = from; $('lookScrub').max = to; clip.picture.onseeked = () => { dirty = true; }; clip.picture.play().catch(() => {}); $('lookPlay').textContent = 'Pause'; }
        dirty = true; tilesAt = 0;
    }
    // One read at a time; whoever asks while it runs gets the same one.
    const load = () => loading || (loading = read().then(
        () => { $('lookNote').textContent = clip.still ? 'The panel cannot play this file: a single frame from Resolve, with any grade already on it.' : ''; },
        e => { $('lookNote').textContent = e.message; throw e; }).finally(() => { loading = null; }));

    const visible = () => !$('color').hidden && !document.hidden;
    function tick(time) {
        requestAnimationFrame(tick);
        if (!clip) return;
        const video = clip.still ? null : clip.picture;
        if (!visible()) { if (video && !video.paused) video.pause(); return; }
        if (video) {
            if (video.paused && !paused) video.play().catch(() => {});
            if (video.currentTime >= clip.to - 0.05 || video.currentTime < clip.from - 0.2 || video.ended) {
                video.currentTime = clip.from;
                if (video.ended) video.play().catch(() => {});
            }
            if (video.paused && !dirty) return;
            if (video.readyState < 2) return;
            $('lookScrub').value = video.currentTime;
        } else if (!dirty) return;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, frame);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, clip.picture);
        if (dirty || time - tilesAt > 100) {
            for (const [id] of LOOKS) render(document.querySelector(`[data-look=${id}] canvas`), id, 17, TILE_W, TILE_H, 0);
            tilesAt = time;
        }
        render($('lookView'), selected, 33, glCanvas.width, glCanvas.height, $('lookSplit').value / 100);
        // The line between original and look.
        const view = $('lookView').getContext('2d');
        view.fillStyle = '#fff';
        if ($('lookSplit').value > 0 && $('lookSplit').value < 100) view.fillRect(Math.round(glCanvas.width * $('lookSplit').value / 100) - 1, 0, 2, glCanvas.height);
        dirty = false;
    }

    // ---- Controls ----
    function select(id) {
        selected = id;
        for (const b of document.querySelectorAll('[data-look]')) b.classList.toggle('active', b.dataset.look === id);
        $('lookStrength').value = strengthOf(id);
        $('lookStrengthText').textContent = strengthOf(id);
        $('lookApply').textContent = 'Apply ' + LOOKS.find(l => l[0] === id)[1];
        dirty = true;
    }
    for (const [id, name] of LOOKS) {
        const button = document.createElement('button');
        button.className = 'look';
        button.dataset.look = id;
        const canvas = document.createElement('canvas');
        canvas.width = TILE_W; canvas.height = TILE_H;
        button.append(canvas, name);
        button.onclick = () => select(id);
        $('looks').append(button);
    }
    $('lookStrength').oninput = () => {
        strength[selected] = Number($('lookStrength').value);
        $('lookStrengthText').textContent = strength[selected];
        dirty = true;
    };
    $('lookSplit').oninput = () => { dirty = true; };
    $('lookPlay').onclick = () => {
        const video = clip.picture;
        paused = !video.paused;
        if (paused) video.pause(); else video.play().catch(() => {});
        $('lookPlay').textContent = paused ? 'Play' : 'Pause';
    };
    $('lookScrub').oninput = () => { clip.picture.currentTime = Number($('lookScrub').value); dirty = true; };
    document.addEventListener('visibilitychange', () => { dirty = true; });
    $('lookScrub').onchange = () => { setTimeout(() => { dirty = true; }, 150); };

    // AnalogDamage starts as a cropped 4:3 tube with its own colours: keep the frame whole and leave colour to the LUT.
    const tapeInputs = t => ({
        signalNoise: t.signalNoise, signalChromaNoise: t.chromaNoise, signalDetailLoss: t.detailLoss,
        signalChromaDetailLoss: t.chromaDetailLoss, signalGhosting: t.ghosting, signalGhostOffset: t.ghostOffset,
        signalChromaOffset: t.chromaOffset, lineSharp: t.lineSharp, telecineVignetting: t.vignetting,
        vhsShakyFootJitter: t.jitter, vhsShakyFootHeight: t.foot,
        dialsBrightness: 0, dialsContrast: 1, dialsSaturation: 1, dialsTint: 0,
        scanIsEnabled: 0, scanHShift: 0, scanOverscan: 1, scanVScale: 1, scanVBlanking: 0,
    });
    $('lookApply').onclick = guard(async () => {
        const id = selected, amount = strengthOf(id), name = LOOKS.find(l => l[0] === id)[1];
        if (!amount) throw new Error('Strength is 0: nothing to apply');
        $('lookApply').disabled = true;
        try {
            let job;
            if (id === 'realism') {
                // Read again: the playhead may have moved, and the grade belongs to this clip.
                say('Analysing the clip…');
                if (loading) await loading.catch(() => {});
                await load();
                job = { cube: Grade.cube(mapOf(id, amount)), name };
            } else {
                const look = Grade.FILMS[id];
                job = { cube: Grade.cube(id === 'teal' ? Grade.tealOrange(amount / 100) : Grade.film(id, amount / 100)), name, fixed: amount,
                    tape: look && look.tape && tapeInputs(look.tape) };
            }
            say('Saving the grade…');
            const res = await window.speedfx.grade({ ...job, all: $('lookAll').checked });
            say(res.message, !res.ok);
        } finally {
            $('lookApply').disabled = false;
        }
    });
    $('vhsOff').onclick = () => send({ action: 'fxRemove', kind: 'vhs', all: $('lookAll').checked });

    select('realism');
    if (!gl) { $('lookNote').textContent = 'This computer gives the panel no WebGL: looks can be applied, but not previewed.'; return; }
    setup();
    requestAnimationFrame(tick);
    // Opening the tab and moving the playhead only read the project.
    async function follow() {
        if (window.speedfx && visible() && !$('lookApply').disabled) await load().catch(() => {});
        setTimeout(follow, 1500);
    }
    follow();
})();
