// Colour match: a LUT that moves the shot's colours towards the reference's.
(function (root) {
    const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    const gam = c => c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    const clip = v => v < 0 ? 0 : v > 1 ? 1 : v;

    // Oklab: lightness 0..1 plus two colour axes.
    function toLab(r, g, b) {
        r = lin(r); g = lin(g); b = lin(b);
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
    }
    function toRgb(L, a, b) {
        const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
        const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
        const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
        return [clip(gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
            clip(gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
            clip(gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s))];
    }

    // pixels: RGBA bytes. Pure black borders of the frame are not part of the look.
    function stats(pixels) {
        const hist = new Float64Array(256);
        let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0;
        for (let i = 0; i < pixels.length; i += 4) {
            if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) < 4) continue;
            const [L, a, b] = toLab(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255);
            hist[Math.min(255, Math.max(0, Math.round(L * 255)))]++;
            sa += a; sb += b; saa += a * a; sbb += b * b; n++;
        }
        if (n < 100) throw new Error('The picture is almost completely black');
        const cdf = new Float64Array(256);
        for (let i = 0, sum = 0; i < 256; i++) { sum += hist[i]; cdf[i] = sum / n; }
        const ma = sa / n, mb = sb / n;
        return { cdf, a: ma, b: mb, sda: Math.sqrt(Math.max(0, saa / n - ma * ma)), sdb: Math.sqrt(Math.max(0, sbb / n - mb * mb)) };
    }

    // Returns a function (r, g, b) -> [r, g, b], all 0..1.
    function matcher(source, target, strength) {
        // Tone curve by matching the lightness histograms, then smoothed and slope-limited to avoid banding.
        const raw = new Float64Array(256);
        for (let i = 0, j = 0; i < 256; i++) {
            while (j < 255 && target.cdf[j] < source.cdf[i] - 1e-9) j++;
            raw[i] = j / 255;
        }
        const tone = new Float64Array(256);
        for (let i = 0; i < 256; i++) {
            let sum = 0;
            for (let k = -12; k <= 12; k++) sum += raw[Math.min(255, Math.max(0, i + k))];
            tone[i] = sum / 25;
        }
        tone[0] = Math.min(tone[0], 0.08);
        for (let i = 1; i < 256; i++) tone[i] = Math.min(tone[i - 1] + 2.5 / 255, Math.max(tone[i - 1], tone[i]));
        const ratio = (t, s) => Math.min(1.6, Math.max(0.6, t / Math.max(s, 0.005)));
        const ka = ratio(target.sda, source.sda), kb = ratio(target.sdb, source.sdb);
        return (r, g, b) => {
            const [L, a, bb] = toLab(r, g, b);
            const x = Math.min(255, Math.max(0, L * 255)), i = Math.min(254, Math.floor(x));
            const mapped = tone[i] + (tone[i + 1] - tone[i]) * (x - i);
            const na = (a - source.a) * ka + target.a, nb = (bb - source.b) * kb + target.b;
            const fade = strength * Math.min(1, L / 0.12);
            return toRgb(L + (mapped - L) * fade, a + (na - a) * fade, bb + (nb - bb) * fade);
        };
    }

    // A fixed look, the same on every shot: teal shadows and blues, orange highlights and warm colours.
    function tealOrange(strength) {
        return (r, g, b) => {
            const [L, a, bb] = toLab(r, g, b);
            const chroma = Math.hypot(a, bb), hue = (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360;
            const cool = near(hue, 250, 100), warm = near(hue, 60, 75), green = near(hue, 140, 55);
            const h = (hue + turn(hue, 215) * 0.55 * cool + turn(hue, 55) * 0.3 * warm) * Math.PI / 180;
            const c = chroma * (1 + 0.18 * warm + 0.1 * cool - 0.3 * green);
            const tone = L + 0.22 * (L * L * (3 - 2 * L) - L);
            const shadow = (1 - L) * (1 - L) * Math.min(1, L / 0.18);
            const light = L * L * Math.max(0, Math.min(1, (1 - L) / 0.2));
            const na = c * Math.cos(h) - 0.038 * shadow + 0.018 * light;
            const nb = c * Math.sin(h) - 0.03 * shadow + 0.036 * light;
            return toRgb(L + (tone - L) * strength, a + (na - a) * strength, bb + (nb - bb) * strength);
        };
    }

    // How close a hue is to a centre: 1 there, fading smoothly to 0 at `width` degrees.
    const near = (h, centre, width) => {
        const d = Math.abs(((h - centre + 540) % 360) - 180);
        return d >= width ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d / width);
    };
    const turn = (h, to) => ((to - h + 540) % 360) - 180;

    // Game picture towards camera picture, adjusted to what the shot itself has.
    function realism(shot, strength) {
        const at = q => { const i = shot.cdf.findIndex(v => v >= q); return (i < 0 ? 255 : i) / 255; };
        const low = at(0.01), mid = at(0.5), high = at(0.995);
        // A washed-out shot gets its black back; a shot with no bright point gets a little more light. Night stays night.
        const black = Math.min(0.08, Math.max(0, low - 0.22) * 0.5);
        const gain = high > 0.6 && high < 0.92 ? Math.min(1.1, 0.92 / high) : 1;
        // Exposure: a third of the way to a normal middle, never far.
        const lift = mid > 0.3 ? Math.min(0.012, Math.max(-0.04, (0.57 - mid) * 0.15)) : 0;
        const tone = L => {
            let t = clip((L - black) / (1 - black) * gain);
            t += lift * 4 * t * (1 - t);
            // Camera contrast, then a film shoulder: highlights roll off instead of clipping.
            t += 0.35 * (t - 0.6) * t * (1 - t);
            if (t > 0.65) t -= 0.04 * Math.pow((t - 0.65) / 0.35, 2);
            // Camera toe: shadows are never dead black. Pure black (frame borders) stays.
            if (t < 0.3) t += 0.11 * Math.pow(1 - t / 0.3, 2) * Math.min(1, t / 0.02);
            return t;
        };
        return (r, g, b) => {
            const [L, a, bb] = toLab(r, g, b);
            const chroma = Math.hypot(a, bb), hue = (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360;
            const green = near(hue, 140, 55), blue = near(hue, 255, 60);
            const h = (hue + turn(hue, 108) * 0.4 * green) * Math.PI / 180;
            // Only loud colours are pulled in, quiet ones are left alone.
            const over = Math.max(0, chroma - 0.045);
            let c = (chroma - over + over / (1 + over / 0.12)) * (1 - 0.35 * green - 0.1 * blue);
            // A camera keeps little colour in deep shadows and bright highlights.
            c *= 1 - 0.35 * Math.max(0, 1 - L / 0.35) - 0.4 * Math.max(0, (L - 0.8) / 0.2);
            // No white balance: a game has no wrong lamp, its tints are haze and time of day.
            const na = c * Math.cos(h), nb = c * Math.sin(h);
            return toRgb(L + (tone(L) - L) * strength, a + (na - a) * strength, bb + (nb - bb) * strength);
        };
    }

    function cube(map, size = 33) {
        const lines = ['LUT_3D_SIZE ' + size];
        for (let b = 0; b < size; b++)
            for (let g = 0; g < size; g++)
                for (let r = 0; r < size; r++)
                    lines.push(map(r / (size - 1), g / (size - 1), b / (size - 1)).map(v => v.toFixed(6)).join(' '));
        return lines.join('\n') + '\n';
    }

    const api = { toLab, toRgb, stats, matcher, tealOrange, realism, cube };
    if (typeof module !== 'undefined') module.exports = api; else root.Grade = api;
})(this);
