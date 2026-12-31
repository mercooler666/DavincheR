// Music and video analysis in the panel window (Chromium decodes both).
(function () {
    const RATE = 22050, HOP = 441;

    async function music(bytes) {
        const audio = await new OfflineAudioContext(1, 2, RATE).decodeAudioData(bytes);
        const x = audio.getChannelData(0), rms = [], low = [], high = [];
        const a = 1 - Math.exp(-2 * Math.PI * 150 / RATE);
        let lp = 0;
        for (let i = 0; i + HOP <= x.length; i += HOP) {
            let s = 0, l = 0, h = 0;
            for (let j = i; j < i + HOP; j++) { lp += a * (x[j] - lp); s += x[j] * x[j]; l += lp * lp; h += (x[j] - lp) * (x[j] - lp); }
            rms.push(Math.sqrt(s / HOP)); low.push(Math.sqrt(l / HOP)); high.push(Math.sqrt(h / HOP));
        }
        const hop = HOP / RATE;
        const onset = rms.map((r, i) => i ? Math.max(0, low[i] - low[i - 1]) + 0.5 * Math.max(0, r - rms[i - 1]) : 0);
        const mean = onset.reduce((s, v) => s + v, 0) / onset.length;
        for (let i = 0; i < onset.length; i++) onset[i] -= mean;
        const at = p => { const i = Math.floor(p), f = p - i; return onset[i] + ((onset[i + 1] || 0) - onset[i]) * f; };
        let best = { score: -Infinity };
        for (let bpm10 = 800; bpm10 <= 1800; bpm10++) {
            const period = 600 / bpm10 / hop;
            for (let offset = 0; offset < period; offset += 0.5) {
                let s = 0, n = 0;
                for (let p = offset; p < onset.length - 1; p += period) { s += at(p); n++; }
                if (s / n > best.score) best = { score: s / n, bpm: bpm10 / 10, firstBeat: offset * hop };
            }
        }
        // Drop: the biggest jump in bass between one 4 s window and the next.
        const win = Math.round(4 / hop);
        const avg = (from, to) => low.slice(from, to).reduce((s, v) => s + v, 0) / Math.max(1, to - from);
        let drop = 0, jump = -Infinity;
        for (let i = Math.round(2 / hop); i < low.length * 0.7; i += 5) {
            const d = avg(i, i + win) - avg(Math.max(0, i - win), i);
            if (d > jump) { jump = d; drop = i * hop; }
        }
        const period = 60 / best.bpm;
        drop = best.firstBeat + Math.round((drop - best.firstBeat) / period) * period;
        // For the beat timeline: loudness and rises in loudness, scaled to 0..1.
        const scale = list => { const top = list.slice().sort((a, b) => a - b)[Math.floor(list.length * 0.99)] || 1; return list.map(v => Math.min(1, v / top)); };
        const rise = list => scale(list.map((v, i) => i ? Math.max(0, v - list[i - 1]) : 0));
        return { bpm: best.bpm, firstBeat: +best.firstBeat.toFixed(3), drop: +drop.toFixed(2), duration: audio.duration,
            hop, level: scale(rms), hits: { all: rise(rms), bass: rise(low), highs: rise(high) } };
    }

    function measure(frames, x0, x1) {
        const W = 160, H = 90;
        const gray = d => { const g = new Float32Array(W * H); for (let i = 0; i < W * H; i++) g[i] = 0.3 * d[i * 4] + 0.6 * d[i * 4 + 1] + 0.1 * d[i * 4 + 2]; return g; };
        const gs = frames.map(gray);
        let dark = 0, detail = 0, n = 0;
        for (const g of gs) for (let y = 0; y < H - 1; y++) for (let x = x0; x < x1 - 1; x++) {
            const i = y * W + x;
            if (g[i] < 38) dark++;
            detail += Math.abs(g[i] - g[i + 1]) + Math.abs(g[i] - g[i + W]);
            n++;
        }
        const diffs = [1, 2].map(k => {
            let s = 0, c = 0;
            for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) { s += Math.abs(gs[k][y * W + x] - gs[k - 1][y * W + x]); c++; }
            return s / c;
        });
        const sig = [];
        for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
            const px = Math.floor(x0 + (gx + 0.5) * (x1 - x0) / 4), py = Math.floor((gy + 0.5) * H / 4);
            const i = (py * W + px) * 4;
            sig.push(frames[0][i], frames[0][i + 1], frames[0][i + 2]);
        }
        return {
            dark: +(dark / n).toFixed(3), detail: +(detail / n).toFixed(2), motion: +Math.min(...diffs).toFixed(2),
            jump: Math.max(...diffs) > 55, sig,
        };
    }

    async function video(path, url, progress, cancelled) {
        const v = document.createElement('video');
        v.muted = true; v.preload = 'auto';
        v.src = url;
        await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('Cannot decode ' + path)); });
        const seek = t => new Promise((ok, no) => { v.onseeked = ok; v.onerror = () => no(new Error('Read error in ' + path)); v.currentTime = t; });
        const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const thumb = document.createElement('canvas'); thumb.width = 192; thumb.height = Math.round(192 * v.videoHeight / v.videoWidth);
        // The part of the picture that survives a 9:16 centre crop.
        const share = Math.min(1, (v.videoHeight * 9 / 16) / v.videoWidth);
        const x0 = Math.floor(80 - 80 * share), x1 = Math.ceil(80 + 80 * share);
        const step = Math.max(2.5, v.duration / 1200);
        const moments = [];
        for (let t = 2; t < v.duration - 4; t += step) {
            if (cancelled()) throw new Error('Cancelled');
            const frames = [];
            for (const d of [0, 0.7, 1.6]) {
                await seek(t + d);
                ctx.drawImage(v, 0, 0, 160, 90);
                frames.push(ctx.getImageData(0, 0, 160, 90).data);
                if (d === 0) thumb.getContext('2d').drawImage(v, 0, 0, thumb.width, thumb.height);
            }
            moments.push({ t: +t.toFixed(2), thumb: thumb.toDataURL('image/jpeg', 0.6), v: measure(frames, x0, x1), h: measure(frames, 0, 160) });
            progress(t / v.duration);
        }
        const info = { path, width: v.videoWidth, height: v.videoHeight, duration: v.duration, moments };
        v.removeAttribute('src'); v.load();
        return info;
    }

    window.Analyze = { music, video };
})();
