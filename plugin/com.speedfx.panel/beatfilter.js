// Hits inside a chosen frequency band.
(function (root) {
    const HOP_S = 0.01;

    // Second order Butterworth section (RBJ cookbook), run twice for a steeper edge.
    function pass(x, rate, freq, high) {
        const w = 2 * Math.PI * freq / rate, cos = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2, a0 = 1 + alpha;
        const b1 = (high ? -(1 + cos) : 1 - cos) / a0, b0 = Math.abs(b1) / 2, a1 = -2 * cos / a0, a2 = (1 - alpha) / a0;
        for (let n = 0; n < 2; n++) {
            let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
            for (let i = 0; i < x.length; i++) {
                const y = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
                x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
            }
        }
        return x;
    }

    function band(samples, rate, low, high) {
        const x = Float32Array.from(samples);
        if (low > 20) pass(x, rate, low, true);
        if (high < rate * 0.45) pass(x, rate, high, false);
        return x;
    }

    // Loudness of the band and how sharply it rises, one value per 10 ms, the rise scaled to 0..1.
    function envelope(x, rate) {
        const hop = Math.round(rate * HOP_S), level = [], onset = [];
        for (let i = 0; i + hop <= x.length; i += hop) {
            let s = 0;
            for (let j = i; j < i + hop; j++) s += x[j] * x[j];
            level.push(Math.sqrt(s / hop));
        }
        // Against the last 30 ms, so a slow swell does not count as a hit.
        for (let i = 0; i < level.length; i++)
            onset.push(i ? Math.max(0, level[i] - (level[i - 1] + (level[i - 2] || 0) + (level[i - 3] || 0)) / Math.min(3, i)) : level[0]);
        const scale = list => { const top = list.slice().sort((a, b) => a - b)[Math.floor(list.length * 0.995)] || 1; return list.map(v => Math.min(1, v / top)); };
        return { hop: hop / rate, level: scale(level), onset: scale(onset) };
    }

    // Times of the hits. threshold 0..1, gap: seconds between two hits, every: keep each Nth.
    function hits({ onset, hop }, { from = 0, to = Infinity, threshold = 0.3, gap = 0.2, every = 1 }) {
        const peaks = [];
        for (let i = Math.max(1, Math.floor(from / hop)); i < onset.length && i * hop < to; i++)
            if (onset[i] >= threshold && onset[i] > 0 && onset[i] >= onset[i - 1] && onset[i] >= (onset[i + 1] || 0)) peaks.push({ t: i * hop, s: onset[i] });
        const chosen = [];
        // Strongest first: of two close hits the louder one stays.
        for (const p of peaks.sort((a, b) => b.s - a.s))
            if (chosen.every(t => Math.abs(t - p.t) >= gap)) chosen.push(p.t);
        return chosen.sort((a, b) => a - b).filter((_, i) => i % every === 0);
    }

    const api = { band, envelope, hits };
    if (typeof module !== 'undefined') module.exports = api; else root.BeatFilter = api;
})(this);
