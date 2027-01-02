// The Symbiote edit: its plan and its red-black background. Pure and seeded, so the preview,
// the rendered frames and the tests see the same thing.
(function (root) {
    function random(seed) {
        let a = seed >>> 0;
        return () => {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // The chosen way to pulse replaces the mix of effects.
    const PULSE = { zoom: 'beatZoom', shake: 'beatShake', off: '' };
    const pulsed = (effect, pulse) => pulse in PULSE ? PULSE[pulse] : effect;
    const beats_ = (at, frames, every) => { const hits = []; for (let b = 0; at(b) < frames; b += every) hits.push(at(b)); return hits; };

    // One chosen shot in the comic style: a single scene, no opening.
    function single(clips, music, { fps, seconds, bpm, titles, about = '', cut = true, intensity = 1, exact, pulse = 'mix', every = 1, anim = 1 }) {
        const period = 60 / (music ? music.bpm : bpm), frames = Math.round(exact * fps);
        const short = n => Math.max(0, Math.min(Math.round(fps * n / anim), frames - 2));
        const lines = titles.map(s => s.trim()).filter(Boolean), len = Math.min(frames, Math.floor(fps * 4.5)), text = [];
        if (lines.length) text.push({ text: lines[1] || lines[0], at: 0, len, kind: 'title' });
        if (about.trim()) text.push({ text: about.trim(), at: 0, len, kind: 'about' });
        return { fps, frames, drop: 0, titles: text, musicStart: 0, beat: period * fps, intensity, anim,
            hits: beats_(b => Math.round(b * period * fps), frames, every),
            shots: [{ video: 0, t: clips[0].from, at: 0, len: frames, style: cut ? 'cut' : 'full', effect: pulsed('beatShake', pulse), flash: short(0.12), glitch: short(0.2) }] };
    }

    // clips: [{ path, from, length (seconds), ... }] in timeline order. music: { bpm, firstBeat, drop, duration } or null.
    // A calm grey hook, then from the drop graphic scenes of four beats each.
    function plan(clips, music, options) {
        const { fps, seconds, bpm, titles, about = '', cut = true, intensity = 1, exact = 0, pulse = 'mix', every = 1, anim = 1 } = options;
        if (!clips.length) throw new Error('Put at least one video on the timeline');
        if (exact) return single(clips, music, options);
        const period = 60 / (music ? music.bpm : bpm);
        const total = Math.max(6, Math.min(seconds, music ? Math.floor(music.duration) : seconds));
        const scene = period < 0.4 ? 8 : 4;
        const hookBeats = Math.max(4, Math.round(total * 0.22 / period / 4) * 4);
        const scenes = Math.max(2, Math.floor((total / period - hookBeats) / scene));
        const beats = hookBeats + scenes * scene;
        let musicStart = 0;
        if (music) {
            const wanted = music.drop - hookBeats * period;
            musicStart = music.firstBeat + Math.max(0, Math.round((wanted - music.firstBeat) / period)) * period;
            musicStart = Math.max(0, Math.min(musicStart, music.duration - beats * period));
        }
        const at = beat => Math.round(beat * period * fps);
        const frames = at(beats), drop = at(hookBeats);
        const cuts = [0, at(hookBeats / 2)];
        for (let i = 0; i <= scenes; i++) cuts.push(at(hookBeats + i * scene));

        // Footage in filming order, spread over everything the clips hold; one clip gives jump cuts.
        const count = cuts.length - 1, sum = clips.reduce((s, c) => s + c.length, 0);
        const effects = ['beatZoom', 'beatShake', 'punchIn'];
        const shots = [];
        for (let i = 0; i < count; i++) {
            const len = cuts[i + 1] - cuts[i], need = len / fps + 0.1;
            let where = i / (count - 1) * Math.max(0, sum - need), index = 0;
            while (index < clips.length - 1 && where >= clips[index].length) where -= clips[index++].length;
            if (clips[index].length < need) index = clips.findIndex(c => c.length >= need);
            if (index < 0) throw new Error('The clips are too short: each shot needs ' + need.toFixed(1) + ' s');
            const clip = clips[index], calm = cuts[i] < drop, isDrop = cuts[i] === drop;
            shots.push({
                video: index, t: +(clip.from + Math.max(0, Math.min(where, clip.length - need))).toFixed(3), at: cuts[i], len,
                style: calm ? 'calm' : cut ? 'cut' : 'full',
                effect: pulsed(calm ? 'zoomIn' : isDrop ? 'impact' : effects[i % effects.length], pulse),
                flash: calm ? 0 : Math.min(Math.round(fps * (isDrop ? 0.2 : 0.12) / anim), len - 2),
                glitch: !calm && !isDrop && i % 2 ? Math.min(Math.round(fps * 0.2 / anim), len - 2) : 0,
            });
        }

        // The first line is the hook, in front of the footage. Each scene takes the next line, behind the subject.
        const lines = titles.map(s => s.trim()).filter(Boolean), text = [];
        const most = Math.floor(fps * 4.5); // a Text+ made by Resolve is 5 s long
        const put = (value, from, to, kind) => text.push({ text: value, at: from, len: Math.min(to - from, most), kind });
        if (lines.length) {
            put(lines[0], cuts[1], drop, 'hook');
            const rest = lines.length > 1 ? lines.slice(1) : lines;
            for (let i = 0; i < scenes; i++) {
                const end = i === scenes - 1;
                put(end ? rest[rest.length - 1] : rest[i % Math.max(1, rest.length - 1)], at(hookBeats + i * scene), at(hookBeats + (i + 1) * scene), 'title');
            }
        }
        if (about.trim())
            for (let i = 0; i < scenes; i++) put(about.trim(), at(hookBeats + i * scene), at(hookBeats + (i + 1) * scene), 'about');

        const hits = [];
        for (let b = hookBeats; b < beats; b += every) hits.push(at(b));
        return { fps, frames, drop, shots, titles: text, musicStart: +musicStart.toFixed(3), beat: period * fps, intensity, anim, hits };
    }

    // "NAME / description" blocks separated by empty lines.
    function blocks(text, width = 34) {
        return text.split(/\n\s*\n/).map(b => b.split('\n').map(s => s.trim()).filter(Boolean)).filter(b => b.length).map(([name, ...rest]) => {
            const lines = [''];
            for (const word of rest.join(' ').split(/\s+/).filter(Boolean)) {
                const last = lines[lines.length - 1];
                if (last && (last + ' ' + word).length > width) lines.push(word); else lines[lines.length - 1] = last ? last + ' ' + word : word;
            }
            return { name, text: lines.join('\n') };
        });
    }

    // Shots of a few seconds snapped to the beat, each with its subject on one side and a card (icon, name, text) on the other.
    function cards(clips, music, { fps, seconds, bpm, cardText = '', shot = 3.5, cut = true, intensity = 1, icons = 0, glitch = 1, vertical = false, exact = 0, pulse = 'mix', every = 1, anim = 1 }) {
        if (!clips.length) throw new Error('Put at least one video on the timeline');
        const period = 60 / (music ? music.bpm : bpm);
        const total = Math.max(3, Math.min(seconds, music ? Math.floor(music.duration) : seconds));
        const beatsPer = Math.max(2, Math.round(shot / period));
        // A chosen shot keeps its own length and plays on from where it starts.
        const count = Math.max(1, exact ? Math.round(exact / shot) : Math.floor(total / (beatsPer * period)));
        let musicStart = 0;
        if (music) {
            musicStart = music.firstBeat + Math.max(0, Math.round((music.drop - music.firstBeat) / period)) * period;
            musicStart = Math.max(0, Math.min(musicStart, music.duration - count * beatsPer * period));
        }
        const at = beat => Math.round(beat * period * fps), frames = exact ? Math.round(exact * fps) : at(count * beatsPer);
        const edge = i => exact ? Math.round(i * frames / count) : at(i * beatsPer);
        const sum = clips.reduce((s, c) => s + c.length, 0), list = blocks(cardText, vertical ? 30 : 34);
        const effects = ['punchIn', 'beatShake', 'zoomIn', 'beatZoom'], shots = [], titles = [];
        for (let i = 0; i < count; i++) {
            const from = edge(i), len = edge(i + 1) - from, need = exact ? 0 : len / fps + 0.1;
            let where = count === 1 ? 0 : i / (count - 1) * Math.max(0, sum - need), index = 0;
            while (index < clips.length - 1 && where >= clips[index].length) where -= clips[index++].length;
            if (clips[index].length < need) index = clips.findIndex(c => c.length >= need);
            if (index < 0) throw new Error('The clips are too short: each shot needs ' + need.toFixed(1) + ' s');
            const clip = clips[index];
            shots.push({
                video: index, t: +(clip.from + (exact ? from / fps : Math.max(0, Math.min(where, clip.length - need)))).toFixed(3), at: from, len,
                style: 'card', cut: cut || !!clip.alpha, effect: pulsed(effects[i % effects.length], pulse),
                flash: i || exact ? Math.min(Math.round(fps * 0.12 / anim), len - 2) : 0,
                glitch: glitch > 0 && (i % 2 || exact) ? Math.min(Math.round(fps * 0.25 * glitch / anim), len - 2) : 0,
            });
            if (list.length) {
                const block = list[i % list.length], keep = Math.min(len, Math.floor(fps * 4.5));
                titles.push({ kind: 'name', text: block.name, at: from, len: keep });
                if (block.text) titles.push({ kind: 'desc', text: block.text, at: from, len: keep });
            }
            if (icons) titles.push({ kind: 'icon', icon: i % icons + 1, at: from, len });
        }
        return { style: 'card', fps, frames, drop: 0, shots, titles, musicStart: +musicStart.toFixed(3), beat: period * fps, intensity, anim, hits: beats_(at, frames, every) };
    }

    // Black backdrop with glossy blood running down. keepClear: no blood behind the text (left side, or the bottom of a tall frame).
    function backdrop(ctx, w, h, p, f, keepClear = true) {
        const step = Math.max(1, Math.round(p.fps / 30));
        f = Math.floor(f / step) * step;
        const unit = Math.min(w, h) / 100, k = p.intensity;
        let since = Infinity;
        for (let i = 0; i < p.hits.length && p.hits[i] <= f; i++) since = f - p.hits[i];
        const pulse = Math.exp(-since / (p.fps * 0.15));
        f *= p.anim || 1; // what moves on its own runs at the animation speed
        ctx.globalAlpha = 1; ctx.shadowBlur = 0;
        ctx.fillStyle = '#030102';
        ctx.fillRect(0, 0, w, h);
        const glow = ctx.createRadialGradient(w * 0.65, h * 0.4, 0, w * 0.65, h * 0.4, Math.max(w, h) * 0.6);
        glow.addColorStop(0, `rgba(120,4,10,${0.35 + 0.2 * pulse * k})`);
        glow.addColorStop(1, 'rgba(120,4,10,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);
        const drip = random(911), tall = h > w;
        ctx.lineCap = 'round';
        for (let i = 0, n = tall ? 14 : 26; i < n; i++) {
            const x = (i + drip() * 0.9) / n * w, thick = (0.5 + Math.pow(drip(), 2) * 1.8) * unit;
            const length = Math.min(h * 0.95, (drip() * 0.45 + (0.04 + drip() * 0.09) * f / p.fps) * h);
            if (keepClear && !tall && x < w * 0.4) continue;
            const end = keepClear && tall ? Math.min(length, h * 0.6) : length;
            ctx.shadowColor = '#ff1a24'; ctx.shadowBlur = thick * 2.2 * k;
            ctx.strokeStyle = '#a3050d'; ctx.lineWidth = thick;
            ctx.beginPath(); ctx.moveTo(x, -thick); ctx.lineTo(x, end); ctx.stroke();
            ctx.fillStyle = '#c4101a';
            ctx.beginPath(); ctx.arc(x, end, thick * 0.85, 0, 6.2832); ctx.fill();
            ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,150,150,0.7)'; ctx.lineWidth = thick * 0.18;
            ctx.beginPath(); ctx.moveTo(x - thick * 0.22, 0); ctx.lineTo(x - thick * 0.22, end - thick); ctx.stroke();
        }
        const speck = random(404);
        for (let i = 0; i < 90; i++) {
            const speed = 2 + speck() * 8, size = (0.15 + Math.pow(speck(), 3) * 0.7) * unit;
            const x = speck() * w, y = (speck() * h + speed * unit * f / p.fps) % h;
            ctx.fillStyle = i % 3 ? '#7d050c' : '#e8dada';
            ctx.beginPath(); ctx.arc(x, y, size, 0, 6.2832); ctx.fill();
        }
        // A glowing red edge round the picture.
        ctx.shadowColor = '#ff1a24'; ctx.shadowBlur = 5 * unit * (0.6 + pulse) * k;
        ctx.strokeStyle = 'rgba(200,10,20,0.8)'; ctx.lineWidth = 0.6 * unit;
        ctx.strokeRect(0, 0, w, h);
        ctx.shadowBlur = 0;
    }

    // Black and two-level thresholds from the brightness of the middle of a picture (r,g,b,a bytes).
    function levels(data, width, height) {
        const values = [];
        for (let y = height >> 2; y < height * 3 >> 2; y++)
            for (let x = width >> 2; x < width * 3 >> 2; x++) {
                const i = (y * width + x) * 4;
                values.push((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255);
            }
        values.sort((a, b) => a - b);
        const at = q => values[Math.floor(values.length * q)];
        const lo = Math.min(0.45, Math.max(0.05, at(0.4)));
        return { lo: +lo.toFixed(3), hi: +Math.min(0.75, Math.max(lo + 0.1, at(0.75))).toFixed(3) };
    }

    // The background behind the cut-out subject for one frame: glow, drips, splashes, lightning, specks.
    function background(ctx, w, h, p, f) {
        // Drawn on every second frame at 30 fps: the stepped, printed look.
        const step = Math.max(1, Math.round(p.fps / 15));
        f = Math.floor(f / step) * step;
        const k = p.intensity, unit = h / 100;
        let since = Infinity, hit = -1;
        for (let i = 0; i < p.hits.length && p.hits[i] <= f; i++) { since = f - p.hits[i]; hit = i; }
        const pulse = Math.exp(-since / (p.fps * 0.18));
        f *= p.anim || 1; // what moves on its own runs at the animation speed
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#0b0203';
        ctx.fillRect(0, 0, w, h);
        const glow = ctx.createRadialGradient(w / 2, h * 0.52, 0, w / 2, h * 0.52, w * 0.55);
        glow.addColorStop(0, `rgb(${Math.round(150 + 80 * pulse * k)},10,18)`);
        glow.addColorStop(0.6, '#3c0408');
        glow.addColorStop(1, '#0b0203');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);

        const dot = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill(); };
        // Splashes that change with every scene.
        const scene = Math.max(0, Math.floor(hit / (p.beat < 12 ? 8 : 4)));
        const splash = random(311 + scene * 97);
        ctx.fillStyle = '#b30a12';
        for (let i = 0; i < 5; i++) {
            const x = splash() < 0.5 ? splash() * w * 0.3 : w - splash() * w * 0.3, y = splash() * h;
            for (let j = 0; j < 60; j++) {
                const a = splash() * 6.283, d = Math.pow(splash(), 2) * 22 * unit;
                dot(x + Math.cos(a) * d, y + Math.sin(a) * d, (0.2 + Math.pow(splash(), 3) * 2.6 * (1 - d / (24 * unit))) * unit);
            }
        }
        // Drips running down from the top edge.
        const drip = random(523);
        for (let i = 0; i < 38; i++) {
            const x = (i + drip()) / 38 * w, thick = (0.35 + Math.pow(drip(), 2) * 1.7) * unit, speed = 2 + drip() * 9, start = drip() * 30;
            const length = Math.min(70, start * 0.4 + speed * f / p.fps * (0.5 + k * 0.5)) * unit;
            ctx.fillStyle = i % 3 ? '#8e060d' : '#c40d16';
            ctx.fillRect(x - thick / 2, 0, thick, length);
            dot(x, length, thick * 0.85);
        }
        // Lightning on the beat, gone a moment later.
        if (since < p.fps * 0.3) {
            const bolt = random(1009 + hit);
            ctx.lineCap = 'round';
            const branch = (x, y, a, length, width) => {
                const points = [[x, y]];
                for (let s = 0; s < 14; s++) {
                    x += Math.cos(a + (bolt() - 0.5) * 2.2) * length / 14;
                    y += Math.sin(a + (bolt() - 0.5) * 2.2) * length / 14;
                    points.push([x, y]);
                    if (width > 0.5 * unit && bolt() < 0.14) branch(x, y, a + (bolt() - 0.5) * 2, length * 0.35, width * 0.5);
                }
                for (const [color, times, alpha] of [['#ff1020', 5, 0.25], ['#ff3a44', 2, 0.8], ['#ffe6e6', 0.7, 1]]) {
                    ctx.strokeStyle = color; ctx.lineWidth = width * times; ctx.globalAlpha = alpha * Math.max(0, 1 - since / (p.fps * 0.3));
                    ctx.beginPath(); points.forEach(([px, py], n) => ctx[n ? 'lineTo' : 'moveTo'](px, py)); ctx.stroke();
                }
                ctx.globalAlpha = 1;
            };
            for (let i = 0; i < 2; i++) {
                const left = (hit + i) % 2 === 0;
                branch(left ? 0 : w, bolt() * h, (left ? 0 : Math.PI) + (bolt() - 0.5), w * (0.3 + 0.2 * bolt()) * k, 0.55 * unit);
            }
        }
        // Flying specks.
        const speck = random(733);
        for (let i = 0; i < 130; i++) {
            const speed = 3 + speck() * 14, size = (0.12 + Math.pow(speck(), 3) * 0.8) * unit;
            const x = (speck() * w + Math.sin(f / p.fps + i) * 2 * unit) % w, y = (speck() * h + speed * unit * f / p.fps) % h;
            ctx.fillStyle = i % 4 ? '#e9dede' : '#e3121d';
            ctx.save(); ctx.translate(x, y); ctx.rotate(speck() * 3 + f * 0.05);
            ctx.fillRect(-size, -size / 3, size * 2, size * 0.66);
            ctx.restore();
        }
        const shade = ctx.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.62);
        shade.addColorStop(0, 'rgba(0,0,0,0)');
        shade.addColorStop(1, 'rgba(0,0,0,0.78)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, w, h);
    }

    const api = { plan, cards, blocks, levels, background, backdrop };
    if (typeof module !== 'undefined') module.exports = api; else root.Scene = api;
})(this);
