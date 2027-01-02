// Beats tab: analyse the audio of a timeline clip, filter the hits, put markers on the timeline.
(function () {
    const $ = id => document.getElementById(id);
    const num = id => Number($(id).value);
    const RATE = 44100;
    const BANDS = { full: [20, 20000], kick: [20, 150], bass: [60, 300], voice: [300, 3000], snare: [1000, 5000], hats: [6000, 18000] };
    let source = null, samples = null, filtered = null, env = null, times = [], player = null, pps = 40;

    function say(text, bad) { $('status').textContent = text; $('status').className = bad ? 'err' : ''; }
    const guard = task => async () => { try { await task(); } catch (e) { say(e.message, true); } };

    function stop() { if (player) { player.close(); player = null; $('beatListen').textContent = '▶ Listen to the band'; } }

    function draw() {
        const canvas = $('markLine');
        canvas.parentElement.hidden = !env;
        if (!env) return;
        pps = Math.min(40, 30000 / source.length);
        const width = Math.max(1, Math.ceil(source.length * pps)), height = 100;
        canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
        canvas.width = width; canvas.height = height;
        const g = canvas.getContext('2d');
        for (let px = 0; px < width; px++) {
            const from = Math.floor((source.start + px / pps) / env.hop), to = Math.ceil((source.start + (px + 1) / pps) / env.hop);
            let level = 0;
            for (let i = from; i < to; i++) level = Math.max(level, env.level[i] || 0);
            g.fillStyle = '#4a4a55';
            g.fillRect(px, height / 2 - level * 40, 1, level * 80);
        }
        g.fillStyle = theme();
        for (const t of times) g.fillRect((t - source.start) * pps - 1, 0, 2, height);
    }

    function pick() {
        if (!env) return;
        times = BeatFilter.hits(env, { from: source.start, to: source.start + source.length, threshold: num('beatLevel') / 100,
            gap: num('beatGap') / 1000, every: num('beatEvery') });
        $('beatCount').textContent = times.length + ' hits';
        draw();
    }

    function refilter() {
        stop();
        if (!samples) return;
        const low = Math.max(20, num('lowHz')), high = Math.max(low * 1.1, num('highHz'));
        filtered = BeatFilter.band(samples, RATE, low, high);
        env = BeatFilter.envelope(filtered, RATE);
        pick();
    }

    $('beatAnalyze').onclick = guard(async () => {
        stop();
        say('Reading the audio…');
        const res = await window.speedfx.run({ action: 'audioInfo' });
        if (!res.ok) throw new Error(res.message);
        const [path, start, at, frames, fps, name] = res.message.split(';');
        source = { path, start: Number(start), at: Number(at), length: Number(frames) / Number(fps), fps: Number(fps) };
        const audio = await new OfflineAudioContext(1, 2, RATE).decodeAudioData(await window.speedfx.readFile(path));
        samples = audio.getChannelData(0).slice();
        if (audio.numberOfChannels > 1) { const right = audio.getChannelData(1); for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] + right[i]) / 2; }
        $('beatSource').textContent = name + ' · ' + source.length.toFixed(1) + ' s';
        refilter();
        say('Found ' + times.length + ' hits. Adjust the filter, then create markers.');
    });

    $('beatBand').onchange = () => { const b = BANDS[$('beatBand').value]; if (b) { $('lowHz').value = b[0]; $('highHz').value = b[1]; refilter(); } };
    $('lowHz').onchange = $('highHz').onchange = () => { $('beatBand').value = 'custom'; refilter(); };
    $('beatLevel').oninput = $('beatGap').onchange = $('beatEvery').onchange = pick;

    // Click removes the hit under the pointer or adds one there.
    $('markLine').onclick = e => {
        if (!env) return;
        const t = source.start + (e.clientX - $('markLine').getBoundingClientRect().left) / pps;
        const near = times.findIndex(x => Math.abs(x - t) * pps <= 5);
        if (near >= 0) times.splice(near, 1); else times = [...times, t].sort((a, b) => a - b);
        $('beatCount').textContent = times.length + ' hits';
        draw();
    };

    $('beatListen').onclick = () => {
        if (player) return stop();
        if (!filtered) return say('Press Analyze first', true);
        player = new AudioContext({ sampleRate: RATE });
        const first = Math.floor(source.start * RATE), part = filtered.subarray(first, first + Math.floor(source.length * RATE));
        const buffer = player.createBuffer(1, Math.max(1, part.length), RATE);
        buffer.copyToChannel(part, 0);
        const node = player.createBufferSource();
        node.buffer = buffer; node.connect(player.destination); node.onended = stop;
        node.start();
        $('beatListen').textContent = '■ Stop';
    };

    $('markCreate').onclick = () => {
        if (!times.length) return say('Press Analyze first', true);
        send({ action: 'beatMarkers', frames: hitFrames(), color: $('markColor').value });
    };

    // Hits as frames from the timeline start.
    const hitFrames = () => [...new Set(times.map(t => source.at + Math.round((t - source.start) * source.fps)))];

    $('beatFx').onclick = () => {
        if (!times.length) return say('Press Analyze first', true);
        send({ action: 'beatFx', frames: hitFrames(), strength: num('beatFxStrength') / 100 });
    };

    $('beatRamp').onclick = guard(async () => {
        if (!times.length) return say('Press Analyze first', true);
        say('Working…');
        const res = await window.speedfx.run({ action: 'beatClips' });
        if (!res.ok) throw new Error(res.message);
        const frames = hitFrames(), jobs = [], saved = {};
        for (const row of res.message.split(';')) {
            const [id, start, duration] = row.split(',');
            const hits = frames.map(f => (f - Number(start)) / Number(duration)).filter(x => x >= 0 && x < 1);
            if (!hits.length) continue;
            const points = Curve.beatPoints(hits, 0.15 * source.fps / Number(duration), num('beatSpeed'));
            jobs.push({ id, positions: Curve.positions(points, 600).pos });
            saved[id] = { points, active: '' };
        }
        if (!jobs.length) return say('No hits inside the selected clips', true);
        await send({ action: 'beatRemap', jobs, smooth: el('process').value !== '1' });
        if (el('status').className) return;
        // The Speed tab shows the new curve, and Apply there keeps it on the beat.
        localStorage.setItem('speedfx.clips', JSON.stringify({ ...curves(), ...saved }));
        clipId = '';
        el('method').value = 'fusion';
        el('method').onchange();
    });
    $('markClear').onclick = () => send({ action: 'beatClear' });
    window.addEventListener('resize', draw);
    for (const tab of document.querySelectorAll('.tab')) tab.addEventListener('click', stop);
})();
