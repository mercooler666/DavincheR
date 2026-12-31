// Turns analysed music and video moments into a shot list. Pure and seeded, so it can be tested.
(function (root) {
    const RAMPS = ['Montage', 'Velocity', 'Hero', 'Bullet', 'Jump Cut', 'Flash In', 'Flash Out'];
    const EFFECTS = ['punchIn', 'beatZoom', 'beatShake', 'zoomIn', 'swing'];

    // Colour looks: cdl goes to the Color page, css previews it on the shot cards.
    const cdl = (Slope, Offset, Power, Saturation) => ({ NodeIndex: 1, Slope, Offset, Power, Saturation });
    const LOOKS = {
        'none': { cdl: cdl('1 1 1', '0 0 0', '1 1 1', '1'), css: '' },
        'B&W': { cdl: cdl('1.05 1.05 1.05', '0 0 0', '1.1 1.1 1.1', '0'), css: 'grayscale(1) contrast(1.1)' },
        'B&W hard': { cdl: cdl('1.25 1.25 1.25', '-0.06 -0.06 -0.06', '1.3 1.3 1.3', '0'), css: 'grayscale(1) contrast(1.2)' },
        'Cold': { cdl: cdl('0.9 1 1.15', '-0.01 0 0.02', '1.1 1.1 1.1', '0.75'), css: 'saturate(0.75) hue-rotate(10deg) contrast(1.1)' },
        'Warm': { cdl: cdl('1.12 1.02 0.9', '0 0 -0.01', '1.05 1.05 1.05', '1.1'), css: 'sepia(0.3) saturate(1.2)' },
        'Vivid': { cdl: cdl('1.05 1.05 1.05', '-0.02 -0.02 -0.02', '1.12 1.12 1.12', '1.45'), css: 'saturate(1.45) contrast(1.15)' },
        'Faded': { cdl: cdl('0.92 0.92 0.92', '0.06 0.06 0.07', '1 1 1', '0.6'), css: 'saturate(0.6) contrast(0.85) brightness(1.08)' },
    };

    function random(seed) {
        let a = seed >>> 0;
        return () => {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Where in the track the edit starts: keeps the drop about a fifth of the way in.
    function musicStart(music, length, wanted) {
        const period = 60 / music.bpm;
        let start = wanted === null || wanted === undefined ? music.drop - length * 0.2 : wanted;
        start = Math.max(0, Math.min(start, music.duration - length));
        const beat = Math.round((start - music.firstBeat) / period);
        return Math.max(0, +(music.firstBeat + beat * period - 0.03).toFixed(3));
    }

    // Cut positions in frames. Before the drop the shots are twice as long.
    function cutList(music, start, length, beats, fps) {
        const period = 60 / music.bpm, total = Math.round(length * fps);
        const first = Math.ceil((start - music.firstBeat) / period - 0.1);
        const dropBeat = Math.round((music.drop - music.firstBeat) / period);
        const cuts = [0];
        let k = first;
        for (;;) {
            const step = k < dropBeat ? beats * 2 : beats;
            k = k < dropBeat && k + step > dropBeat ? dropBeat : k + step;
            const frame = Math.round((music.firstBeat + k * period - start) * fps);
            if (frame > total - fps * 0.5) break;
            if (frame >= fps * 0.3) cuts.push(frame);
        }
        cuts.push(total);
        return { cuts, dropFrame: Math.round((music.firstBeat + dropBeat * period - start) * fps) };
    }

    // With a hook: long calm shots up to the drop, then a cut every `beats`.
    function hookCuts(music, hook, beats, wanted, fps) {
        const period = 60 / music.bpm;
        const dropBeat = Math.round((music.drop - music.firstBeat) / period);
        const dropTime = music.firstBeat + dropBeat * period;
        // A track whose drop comes early only allows a shorter hook.
        hook = Math.max(1, Math.min(hook, Math.floor((dropTime - 0.03) / period)));
        const start = +Math.max(0, dropTime - hook * period - 0.03).toFixed(3);
        const length = Math.min(wanted, Math.floor(music.duration - start));
        const total = Math.round(length * fps), at = b => Math.round((music.firstBeat + b * period - start) * fps);
        const dropFrame = at(dropBeat), cuts = [0], parts = Math.ceil(hook / 8);
        for (let i = 1; i < parts; i++) cuts.push(at(dropBeat - hook + Math.round(hook * i / parts)));
        for (let b = dropBeat; at(b) <= total - fps * 0.3; b += beats) cuts.push(at(b));
        cuts.push(total);
        return { cuts, dropFrame, start, length };
    }

    function quality(m, vertical) {
        const q = vertical ? m.v : m.h;
        const still = q.motion < 1.5 ? 1 : 0;
        return Math.min(q.detail / 12, 1) + Math.min(q.motion / 25, 1) * 0.8 - q.dark * 2.2 - (q.jump ? 1.5 : 0) - still;
    }

    const difference = (a, b) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;

    // mode 'calm' suits the hook (steady, clear), 'action' the part after the drop (movement).
    function candidates(videos, vertical, mode) {
        const list = [];
        videos.forEach((video, index) => video.moments.forEach(m => {
            const q = vertical ? m.v : m.h;
            let score = quality(m, vertical);
            if (mode === 'calm') score -= Math.abs(q.motion - 8) / 15;
            if (mode === 'action') score += Math.min(q.motion / 25, 1) * 0.6;
            list.push({ key: index + '@' + m.t, video: index, t: m.t, thumb: m.thumb, sig: q.sig, score, base: quality(m, vertical) });
        }));
        return list;
    }

    // Best candidate for one slot: good, unlike the others and not from the same minute.
    function choose(list, used, banned, seconds, videos, rand, slots) {
        let best = null, bestValue = -Infinity;
        // Spread the picks over all the footage, not just its best-looking stretch.
        const spread = videos.reduce((sum, v) => sum + v.duration, 0) / (slots * 1.6);
        for (const c of list) {
            if (banned.has(c.key) || used.some(u => u.key === c.key)) continue;
            if (c.t + seconds + 1.5 > videos[c.video].duration) continue;
            let value = c.score + rand() * 0.6;
            // Every chosen video should show up in the edit.
            // Only a good moment earns this, so a dark or unrelated clip is not forced in.
            if (used.length && c.base > 0.8 && !used.some(u => u.video === c.video)) value += 1.5;
            for (const u of used) {
                if (u.video === c.video) {
                    const gap = Math.abs(u.t - c.t);
                    if (gap < seconds + 3) value -= 5;
                    else if (gap < spread) value -= 1.2;
                }
                const diff = difference(u.sig, c.sig);
                if (diff < 40) value -= 2 * (40 - diff) / 40;
            }
            if (value > bestValue) { bestValue = value; best = c; }
        }
        return best;
    }

    function size(settings) {
        return settings.format === '16:9' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
    }

    // Edit-page zoom that fills the frame after Resolve has fitted the clip inside it.
    function fillZoom(video, out) {
        const x = out.width / video.width, y = out.height / video.height;
        return +(Math.max(x, y) / Math.min(x, y)).toFixed(4);
    }

    // keep: shots whose moments must stay (only the styling is recomputed).
    function makePlan({ music, videos, settings, seed, banned = new Set(), keep = null }) {
        const rand = random(seed), style = random(seed + 7919);
        const fps = videos[0].fps >= 50 ? 60 : 30;
        const out = size(settings), vertical = settings.format !== '16:9';
        const hits = random(seed + 104729);
        let length = Math.min(settings.length, Math.floor(music.duration));
        let start, cuts, dropFrame;
        if (settings.hook) ({ start, cuts, dropFrame, length } = hookCuts(music, settings.hook, settings.beats, length, fps));
        else {
            start = musicStart(music, length, settings.musicStart);
            ({ cuts, dropFrame } = cutList(music, start, length, settings.beats, fps));
        }
        // Cuts picked by hand on the beat timeline, as times in the track.
        if (settings.cuts) {
            const total = Math.round(length * fps), gap = Math.round(fps * 0.15);
            const frames = [0];
            for (const t of settings.cuts) {
                const frame = Math.round((t - start) * fps);
                if (frame - frames[frames.length - 1] >= gap && total - frame >= gap) frames.push(frame);
            }
            cuts = frames.concat(total);
        }
        const count = cuts.length - 1;
        const mode = i => !settings.hook ? undefined : cuts[i] < dropFrame - 2 ? 'calm' : 'action';
        const lists = { calm: candidates(videos, vertical, 'calm'), action: candidates(videos, vertical, 'action') };
        const list = candidates(videos, vertical);
        const kept = !!keep && (keep.length === count || !!settings.cuts);
        const slots = new Array(count).fill(null);
        const copy = s => ({ key: s.key, video: s.video, t: s.t, thumb: s.thumb, sig: s.sig });
        if (kept && keep.length === count) keep.forEach((s, i) => { slots[i] = copy(s); });
        else if (kept) {
            // The number of cuts changed: a shot that starts where an old one started keeps its moment.
            const free = keep.slice();
            for (const window of [2, Math.round(fps * 0.3)])
                for (let i = 0; i < count; i++) {
                    const j = slots[i] ? -1 : free.findIndex(s => Math.abs(s.at - cuts[i]) <= window);
                    if (j >= 0) slots[i] = copy(free.splice(j, 1)[0]);
                }
        }
        const order = c => c.video * 1e7 + c.t;
        for (let i = 0; i < count; i++) {
            const seconds = (cuts[i + 1] - cuts[i]) / fps;
            if (slots[i]) {
                // A longer slot must not run past the end of the file.
                const last = Math.max(0, videos[slots[i].video].duration - seconds - 0.05);
                if (slots[i].t > last) slots[i].t = +last.toFixed(3);
                continue;
            }
            const used = slots.filter(Boolean), from = lists[mode(i)] || list;
            let c = null;
            // A new shot in an edited plan is looked for between its neighbours first.
            if (kept && settings.order !== 'shuffle') {
                const low = slots[i - 1] ? order(slots[i - 1]) : -Infinity, next = slots.slice(i + 1).find(Boolean);
                c = choose(from.filter(x => order(x) > low && (!next || order(x) < order(next))), used, banned, seconds, videos, rand, count);
            }
            c = c || choose(from, used, banned, seconds, videos, rand, count);
            if (!c) throw new Error(`Only ${used.length} usable moments for ${count} shots: add more video or cut less often`);
            slots[i] = c;
        }
        const picked = slots;
        if (!kept && settings.order !== 'shuffle') {
            // With a hook the calm opening and the rest are each put in filming order.
            const hooks = settings.hook ? cuts.slice(0, count).filter((_, i) => mode(i) === 'calm').length : 0;
            const order = (a, b) => a.video - b.video || a.t - b.t;
            picked.splice(0, count, ...picked.slice(0, hooks).sort(order), ...picked.slice(hooks).sort(order));
        }

        let lastType = '';
        const shots = picked.map((c, i) => {
            const len = cuts[i + 1] - cuts[i], isDrop = Math.abs(cuts[i] - dropFrame) <= 2;
            const pick = list_ => list_[Math.floor(style() * list_.length)];
            const wantRamp = style() < settings.ramps, wantEffect = style() < settings.effects, wantCut = style() < settings.transitions;
            const shot = {
                key: c.key, video: c.video, t: c.t, thumb: c.thumb, sig: c.sig, at: cuts[i], len,
                ramp: len >= fps * 0.7 && wantRamp ? pick(RAMPS) : null,
                effect: wantEffect ? pick(EFFECTS) : null,
                transition: null, transitionFrames: 0, flash: 0, glitch: 0, mode: mode(i),
                look: (cuts[i] < dropFrame - 2 ? settings.lookBefore : settings.lookAfter) || 'none',
            };
            if (shot.mode === 'calm') { shot.ramp = null; shot.effect = settings.effects > 0 ? 'zoomIn' : null; }
            if (isDrop && settings.ramps > 0) shot.ramp = 'Velocity';
            if (isDrop && settings.effects > 0) shot.effect = 'impact';
            if (i === 0 && settings.effects > 0) shot.effect = 'zoomIn';
            if (i === count - 1 && settings.effects > 0) shot.effect = 'zoomOut';
            // The hook flows into the drop with a hard cut, so the change of look lands on the beat.
            const beforeDrop = settings.hook && Math.abs(cuts[i + 1] - dropFrame) <= 2;
            if (i < count - 1 && wantCut && settings.types.length && !beforeDrop) {
                const options = settings.types.filter(t => t !== lastType);
                shot.transition = pick(options.length ? options : settings.types);
                if (Math.abs(cuts[i + 1] - dropFrame) <= 2 && settings.types.includes('Flash Shake')) shot.transition = 'Flash Shake';
                lastType = shot.transition;
                const shortest = Math.min(len, cuts[i + 2] - cuts[i + 1]);
                shot.transitionFrames = Math.max(4, Math.min(Math.round(fps * 0.27), Math.floor(shortest * 0.4)));
            }
            return shot;
        });
        // Flash and glitch open a shot that has no transition into it.
        shots.forEach((shot, i) => {
            const wantFlash = hits() < (settings.flash || 0), wantGlitch = hits() < (settings.glitch || 0);
            const isDrop = Math.abs(shot.at - dropFrame) <= 2;
            if (i === 0 || shots[i - 1].transition) return;
            if (settings.flash > 0 && (wantFlash || isDrop)) shot.flash = Math.min(Math.round(fps * 0.13), shot.len - 2);
            if (wantGlitch) shot.glitch = Math.min(Math.round(fps * 0.2), shot.len - 2);
        });
        return { fps, ...out, start, length, frames: cuts[count], dropFrame, shots,
            cutTimes: cuts.slice(1, -1).map(f => start + f / fps) };
    }

    // Swaps the moment in one slot and leaves every other shot alone.
    function replace(plan, index, { videos, settings, seed, banned }) {
        banned.add(plan.shots[index].key);
        const others = plan.shots.filter((_, i) => i !== index);
        const shot = plan.shots[index];
        const all = candidates(videos, settings.format !== '16:9', shot.mode);
        const order = c => c.video * 1e7 + c.t;
        const same = other => other && other.mode === shot.mode;
        const low = same(plan.shots[index - 1]) ? order(plan.shots[index - 1]) : -Infinity;
        const high = same(plan.shots[index + 1]) ? order(plan.shots[index + 1]) : Infinity;
        const find = list => choose(list, others, banned, shot.len / plan.fps, videos, random(seed + banned.size), plan.shots.length);
        // "As filmed": stay between the neighbouring shots when there is something there.
        const c = (settings.order !== 'shuffle' && find(all.filter(x => order(x) > low && order(x) < high))) || find(all);
        if (!c) throw new Error('No other moments left');
        Object.assign(shot, { key: c.key, video: c.video, t: c.t, thumb: c.thumb, sig: c.sig });
        return plan;
    }

    // Puts the shot at another time of its video (or of another video), inside the footage.
    function moveShot(plan, index, videos, t, video = plan.shots[index].video) {
        const shot = plan.shots[index], info = videos[video];
        const last = Math.max(0, info.duration - shot.len / plan.fps - 0.05);
        const at = +Math.max(0, Math.min(t, last)).toFixed(3);
        Object.assign(shot, { video, t: at, key: video + '@' + at.toFixed(2) });
        return shot;
    }

    // Best unused moments for one slot, best first.
    function alternatives(plan, index, { videos, settings, banned }, count = 12) {
        const shot = plan.shots[index], seconds = shot.len / plan.fps;
        const others = plan.shots.filter((_, i) => i !== index);
        const taken = new Set([...banned, shot.key]), found = [];
        const all = candidates(videos, settings.format !== '16:9', shot.mode);
        while (found.length < count) {
            const c = choose(all, others.concat(found), taken, seconds, videos, () => 0, plan.shots.length);
            if (!c) break;
            found.push(c);
        }
        return found;
    }

    const api = { LOOKS, hookCuts, moveShot, alternatives, makePlan, replace, musicStart, cutList, fillZoom, quality, RAMPS, EFFECTS };
    if (typeof module !== 'undefined') module.exports = api; else root.Planner = api;
})(this);
