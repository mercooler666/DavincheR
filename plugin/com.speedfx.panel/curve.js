// Speed curve: points {x: 0..1 along the clip, v: relative speed}.
(function (root) {
    const MIN_V = 0.1, MAX_V = 10;

    // Slope of log(v) at every point: the one set by hand (p.m), else the monotone spline's own.
    function slopes(points) {
        const xs = points.map(p => p.x), ys = points.map(p => Math.log(p.v)), n = xs.length;
        const d = [];
        for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
        return ys.map((_, i) => {
            if (points[i].m !== undefined) return points[i].m;
            if (i === 0) return d[0];
            if (i === n - 1) return d[n - 2];
            return d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
        });
    }

    // Value and derivative of log(v) at x.
    function hermite(points, m, x) {
        let i = 0;
        while (i < points.length - 2 && x > points[i + 1].x) i++;
        const a = points[i], b = points[i + 1], h = b.x - a.x, t = (x - a.x) / h, t2 = t * t, t3 = t2 * t;
        const ya = Math.log(a.v), yb = Math.log(b.v);
        return {
            y: (2 * t3 - 3 * t2 + 1) * ya + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * yb + (t3 - t2) * h * m[i + 1],
            d: ((6 * t2 - 6 * t) * (ya - yb)) / h + (3 * t2 - 4 * t + 1) * m[i] + (3 * t2 - 2 * t) * m[i + 1],
        };
    }

    // Cubic spline over log(v). Without hand-set tangents it never overshoots between points.
    function speedAt(points, x) {
        const n = points.length;
        if (x <= points[0].x) return points[0].v;
        if (x >= points[n - 1].x) return points[n - 1].v;
        const v = Math.exp(hermite(points, slopes(points), x).y);
        return points.some(p => p.m !== undefined) ? Math.min(MAX_V, Math.max(MIN_V, v)) : v;
    }

    // A new point on the curve at x that leaves its shape as it is. Returns the new list and the point's index.
    function insert(points, x) {
        const m = slopes(points), at = hermite(points, m, x);
        const list = points.map((p, i) => ({ ...p, m: m[i] }));
        list.push({ x, v: Math.exp(at.y), m: at.d });
        list.sort((a, b) => a.x - b.x);
        return { points: list, index: list.findIndex(p => p.x === x) };
    }

    // Normalised integral of speed: source position for each of n+1 samples.
    // mean is the average speed of the curve: real speed = v / mean.
    function positions(points, n) {
        const SUB = 16, acc = [0];
        let sum = 0;
        for (let i = 0; i < n * SUB; i++) {
            sum += speedAt(points, (i + 0.5) / (n * SUB));
            if ((i + 1) % SUB === 0) acc.push(sum);
        }
        return { pos: acc.map(a => a / sum), mean: sum / (n * SUB) };
    }

    // Pieces of constant speed that follow the curve. at/len: place on the timeline, src: offset in the source,
    // all in timeline frames. keep: the clip stays as long as it was; otherwise the curve gives real speeds.
    function segments(points, duration, keep) {
        // A ramp that changes the length needs finer steps: every piece has one speed.
        const n = Math.max(1, Math.min(keep ? 24 : 60, Math.floor(duration / 4)));
        const out = [];
        let at = 0, exact = 0;
        const pos = keep ? positions(points, n).pos : null;
        for (let k = 0; k < n; k++) {
            let len, src, used;
            if (keep) {
                len = Math.round((k + 1) * duration / n) - Math.round(k * duration / n);
                src = pos[k] * duration;
                used = (pos[k + 1] - pos[k]) * duration;
            } else {
                src = k * duration / n;
                used = duration / n;
                // Rounded on the running total, so the pieces never drift from the true length.
                exact += used / speedAt(points, (k + 0.5) / n);
                len = Math.max(1, Math.round(exact) - at);
            }
            out.push({ at, len, src: Math.round(src * 1000) / 1000, speed: Math.round(used / len * 100000) / 1000 });
            at += len;
        }
        return out;
    }

    // A speed spike on every hit, normal speed between. hits: ascending, 0..1 along the clip; width: half a spike.
    function beatPoints(hits, width, strength) {
        const out = [{ x: 0, v: 1 }];
        const inside = hits.filter(h => h > 0.005 && h < 0.995);
        inside.forEach((h, i) => {
            // A third of the way to each neighbour at most, so that x always grows.
            const w = Math.min(width, (h - (i ? inside[i - 1] : 0)) / 3, ((i + 1 < inside.length ? inside[i + 1] : 1) - h) / 3);
            out.push({ x: h - w, v: 1 }, { x: h, v: strength }, { x: h + w, v: 1 });
        });
        // A clip cut on the beat: it starts fast.
        if (hits.some(h => h >= 0 && h <= 0.005)) {
            out[0].v = strength;
            const w = Math.min(width, (out[1] ? out[1].x : 1) / 2);
            out.splice(1, 0, { x: w, v: 1 });
        }
        out.push({ x: 1, v: 1 });
        return out;
    }

    const P = (...a) => a.map(([x, v]) => ({ x, v }));
    const PRESETS = {
        'Montage':   P([0, 1], [0.2, 4], [0.45, 0.4], [0.6, 0.4], [0.8, 4], [1, 1]),
        'Hero':      P([0, 2.5], [0.3, 2.5], [0.45, 0.3], [0.6, 0.3], [0.75, 2.5], [1, 2.5]),
        'Bullet':    P([0, 5], [0.3, 5], [0.42, 0.2], [0.62, 0.2], [0.74, 5], [1, 5]),
        'Jump Cut':  P([0, 1], [0.35, 0.5], [0.5, 8], [0.65, 0.5], [1, 1]),
        'Flash In':  P([0, 6], [0.25, 4], [0.5, 1], [1, 0.8]),
        'Flash Out': P([0, 0.8], [0.5, 1], [0.75, 4], [1, 6]),
        'Velocity':  P([0, 4], [0.22, 0.35], [0.4, 4.5], [0.62, 0.35], [0.8, 4.5], [1, 0.4]),
        'Smooth Slow': P([0, 2.5], [0.5, 0.3], [1, 2.5]),
    };

    const api = { MIN_V, MAX_V, slopes, speedAt, insert, positions, segments, beatPoints, PRESETS };
    if (typeof module !== 'undefined') module.exports = api; else root.Curve = api;
})(this);
