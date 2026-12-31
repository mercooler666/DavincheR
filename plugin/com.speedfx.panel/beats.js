// Small music timeline of the Auto Edit tab: shows the hits and lets the cuts be picked by hand.
(function (root) {
    const PPS = 42, HEIGHT = 92, MIN_GAP = 0.2;

    // How strong the hit at time t is, 0..1. hits: one value per `hop` seconds.
    function strength(hits, hop, t) {
        let best = 0;
        for (let i = Math.max(0, Math.round((t - 0.06) / hop)); i <= Math.round((t + 0.06) / hop) && i < hits.length; i++)
            best = Math.max(best, hits[i]);
        return best;
    }

    // Cuts on the beats (or half beats) whose hit is strong enough. level 0..1: share of beats left out.
    function cutsFromHits({ hits, hop, bpm, firstBeat, from, to, level, half, drop }) {
        const step = 60 / bpm / (half ? 2 : 1), all = [];
        for (let k = Math.ceil((from + MIN_GAP - firstBeat) / step); firstBeat + k * step < to - MIN_GAP; k++) {
            const t = firstBeat + k * step;
            all.push({ t, s: strength(hits, hop, t) });
        }
        const ranked = all.map(b => b.s).sort((a, b) => a - b);
        const limit = ranked[Math.min(ranked.length - 1, Math.floor(level * ranked.length))] || 0;
        // Strongest first, so that of two close beats the louder one stays.
        const chosen = drop > from && drop < to ? [drop] : [];
        for (const b of all.filter(b => b.s >= limit).sort((a, b) => b.s - a.s))
            if (chosen.every(t => Math.abs(t - b.t) >= MIN_GAP)) chosen.push(b.t);
        return chosen.sort((a, b) => a - b);
    }

    // view(): { from, to, bpm, firstBeat, drop, level[], hits[], hop, cuts[] } or null; change(cuts) is called after an edit.
    function create(canvas, view, change) {
        let drag = null, playhead = null;
        const x = (v, t) => (t - v.from) * PPS;
        const time = (v, e) => v.from + (e.clientX - canvas.getBoundingClientRect().left) / PPS;
        const snap = (v, t, free) => {
            if (free) return t;
            const step = 30 / v.bpm;
            return v.firstBeat + Math.round((t - v.firstBeat) / step) * step;
        };

        function draw() {
            const v = view();
            canvas.parentElement.hidden = !v;
            if (!v) return;
            const width = Math.ceil((v.to - v.from) * PPS), ratio = window.devicePixelRatio || 1;
            canvas.style.width = width + 'px';
            canvas.style.height = HEIGHT + 'px';
            canvas.width = width * ratio;
            canvas.height = HEIGHT * ratio;
            const g = canvas.getContext('2d');
            g.scale(ratio, ratio);
            for (let px = 0; px < width; px++) {
                const i = Math.round((v.from + px / PPS) / v.hop);
                const level = v.level[i] || 0, hit = v.hits[i] || 0;
                g.fillStyle = '#3a3a42';
                g.fillRect(px, 46 - level * 30, 1, level * 60);
                g.fillStyle = theme('.45');
                g.fillRect(px, HEIGHT - hit * 22, 1, hit * 22);
            }
            const half = 30 / v.bpm;
            for (let k = Math.ceil((v.from - v.firstBeat) / half); v.firstBeat + k * half < v.to; k++) {
                const px = x(v, v.firstBeat + k * half);
                g.fillStyle = k % 8 === 0 ? '#ddd' : k % 2 === 0 ? '#999' : '#555';
                g.fillRect(px, 0, 1, k % 8 === 0 ? 14 : k % 2 === 0 ? 9 : 5);
            }
            g.fillStyle = '#fff';
            g.fillRect(x(v, v.drop) - 1, 0, 3, HEIGHT);
            g.fillText('DROP', x(v, v.drop) + 5, 24);
            g.fillStyle = theme();
            for (const t of v.cuts) {
                g.fillRect(x(v, t) - 1, 14, 2, HEIGHT - 14);
                g.fillRect(x(v, t) - 5, 14, 10, 9);
            }
            if (playhead !== null) { g.fillStyle = '#5588ff'; g.fillRect(x(v, playhead), 0, 1, HEIGHT); }
        }

        window.addEventListener('resize', draw);
        canvas.addEventListener('mousedown', e => {
            const v = view();
            if (!v) return;
            const t = time(v, e);
            const near = v.cuts.findIndex(c => Math.abs(c - t) * PPS <= 6);
            drag = { near, cuts: v.cuts.slice(), start: e.clientX, moved: false };
        });
        window.addEventListener('mousemove', e => {
            if (!drag || drag.near < 0) return;
            if (Math.abs(e.clientX - drag.start) > 3) drag.moved = true;
            if (!drag.moved) return;
            const v = view();
            v.cuts[drag.near] = Math.max(v.from + MIN_GAP, Math.min(v.to - MIN_GAP, snap(v, time(v, e), e.shiftKey)));
            draw();
        });
        window.addEventListener('mouseup', e => {
            if (!drag) return;
            const v = view(), { near, moved, cuts } = drag;
            drag = null;
            if (!v) return;
            let next;
            if (moved) next = v.cuts.slice();
            else if (near >= 0) next = cuts.filter((_, i) => i !== near);
            else {
                const t = snap(v, time(v, e), e.shiftKey);
                if (e.target !== canvas || t < v.from + MIN_GAP || t > v.to - MIN_GAP || cuts.some(c => Math.abs(c - t) < MIN_GAP)) return;
                next = cuts.concat(t);
            }
            change(next.sort((a, b) => a - b));
        });

        return { draw, playhead(t) { playhead = t; draw(); } };
    }

    const api = { create, cutsFromHits, strength };
    if (typeof module !== 'undefined') module.exports = api; else root.BeatLine = api;
})(this);
