const canvas = document.getElementById('graph'), ctx = canvas.getContext('2d');
const PAD = 34, LOG_MIN = Math.log(Curve.MIN_V), LOG_MAX = Math.log(Curve.MAX_V);
const clone = pts => pts.map(p => ({ ...p }));
let points = clone(Curve.PRESETS['Montage']), drag = null, chosen = -1, active = 'Montage';
// The visible part of the clip (zoom) and the playhead, both 0..1 along the graph; head < 0: outside the clip.
let view = { from: 0, span: 1 }, head = -1;
// Gizmo: arrow length and tangent handle length, in pixels.
const ARROW = 34, TANGENT = 46;

const custom = () => JSON.parse(localStorage.getItem('speedfx.custom') || '{}');
const W = () => canvas.clientWidth, H = () => canvas.clientHeight;
const sx = x => PAD + (x - view.from) / view.span * (W() - 2 * PAD);
const sy = v => H() - PAD - (Math.log(v) - LOG_MIN) / (LOG_MAX - LOG_MIN) * (H() - 2 * PAD);
const clamp = (a, lo, hi) => Math.min(hi, Math.max(lo, a));
const ux = px => clamp(view.from + (px - PAD) / (W() - 2 * PAD) * view.span, 0, 1);
const uv = py => Math.exp(clamp(LOG_MIN + (H() - PAD - py) / (H() - 2 * PAD) * (LOG_MAX - LOG_MIN), LOG_MIN, LOG_MAX));

// The two tangent handles of a point, as screen positions along the curve's direction.
function handles(i) {
    const p = points[i], m = Curve.slopes(points)[i];
    const dx = (W() - 2 * PAD) / view.span, dy = -m * (H() - 2 * PAD) / (LOG_MAX - LOG_MIN);
    const k = TANGENT / Math.hypot(dx, dy);
    return [-1, 1].filter(side => (side < 0 ? i > 0 : i < points.length - 1))
        .map(side => ({ side, x: sx(p.x) + side * dx * k, y: sy(p.v) + side * dy * k }));
}

function arrow(x1, y1, x2, y2, color) {
    const a = Math.atan2(y2 - y1, x2 - x1);
    ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2 + 7 * Math.cos(a), y2 + 7 * Math.sin(a));
    ctx.lineTo(x2 + 6 * Math.cos(a + 2.3), y2 + 6 * Math.sin(a + 2.3));
    ctx.lineTo(x2 + 6 * Math.cos(a - 2.3), y2 + 6 * Math.sin(a - 2.3)); ctx.fill();
}

function draw() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = W() * ratio; canvas.height = H() * ratio;
    ctx.scale(ratio, ratio);
    ctx.font = '11px Inter, Segoe UI';
    for (const v of [0.1, 0.25, 0.5, 1, 2, 4, 10]) {
        ctx.strokeStyle = v === 1 ? '#4a4a50' : '#1b1b1e'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(PAD, sy(v)); ctx.lineTo(W() - PAD, sy(v)); ctx.stroke();
        ctx.fillStyle = '#6b6b70'; ctx.fillText(v + 'x', 6, sy(v) + 4);
    }
    // Time ruler: dragging here moves the playhead.
    if (clipFrames) {
        const length = clipFrames / clipFps, step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60].find(s => s / length / view.span * (W() - 2 * PAD) > 55) || 120;
        ctx.fillStyle = '#6b6b70';
        for (let t = Math.ceil(view.from * length / step) * step; t <= (view.from + view.span) * length + 1e-6; t += step)
            ctx.fillText(Number(t.toFixed(2)) + 's', sx(t / length) - 8, H() - 4);
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(PAD - 7, 0, W() - 2 * PAD + 14, H()); ctx.clip();
    ctx.beginPath();
    for (let i = 0; i <= 400; i++) {
        const x = view.from + view.span * i / 400, y = sy(Curve.speedAt(points, x));
        i ? ctx.lineTo(sx(x), y) : ctx.moveTo(sx(x), y);
    }
    // Glowing curve over a soft fill down to the 1x line.
    ctx.lineWidth = 2.6; ctx.strokeStyle = theme(); ctx.shadowColor = theme('.75'); ctx.shadowBlur = 14; ctx.stroke();
    ctx.shadowBlur = 0; ctx.lineTo(sx(view.from + view.span), sy(1)); ctx.lineTo(sx(view.from), sy(1)); ctx.closePath();
    ctx.fillStyle = theme('.08'); ctx.fill();
    for (const [i, p] of points.entries()) {
        ctx.fillStyle = i === chosen ? theme() : '#fff'; ctx.strokeStyle = theme(); ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(sx(p.x), sy(p.v), 5.5, 0, 7); ctx.fill(); ctx.stroke();
    }
    if (head >= 0) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(sx(head), 22); ctx.lineTo(sx(head), H() - 14); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(sx(head) - 6, 16); ctx.lineTo(sx(head) + 6, 16); ctx.lineTo(sx(head), 26); ctx.fill();
    }
    ctx.restore();
    const p = points[chosen];
    if (p) {
        const x = sx(p.x), y = sy(p.v);
        for (const h of handles(chosen)) {
            ctx.strokeStyle = '#ffffff99'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(h.x, h.y); ctx.stroke();
            ctx.fillStyle = '#ffd34d'; ctx.beginPath(); ctx.arc(h.x, h.y, 4.5, 0, 7); ctx.fill();
        }
        if (chosen > 0 && chosen < points.length - 1) arrow(x + 9, y, x + ARROW, y, '#ff5a52');
        arrow(x, y - 9, x, y - ARROW, '#46d17a');
    }
    ctx.lineWidth = 1;
    const { mean } = Curve.positions(points, 100);
    ctx.fillStyle = '#aaa';
    ctx.fillText(el('keep').checked || el('method').value === 'fusion'
        ? `Real 1x = ${mean.toFixed(2)}x on the graph (clip length stays)` : 'Graph shows real speed, clip length changes', PAD, 11);
    showPoint();
    showDuration();
}

const el = id => document.getElementById(id);
async function send(request) {
    busy = true;
    try { await sendNow(request); } finally { busy = false; }
}
async function sendNow(request) {
    const status = el('status');
    status.className = ''; status.textContent = 'Working…';
    if (!window.speedfx) { status.textContent = 'Preview mode: Resolve is not connected'; return; }
    const res = await window.speedfx.run(request);
    status.className = res.ok ? '' : 'err'; status.textContent = res.message;
}
// Native: pieces of constant speed on their own track, so it is all editable on the Edit page.
let clipFrames = 0, clipFps = 60;
async function applyNow() {
    if (!active && !points.length) return;
    const clip = clipId;
    remember(clip);
    if (el('method').value === 'fusion') {
        await send({ action: 'remap', clip, points, smooth: el('process').value !== '1' });
        return readClip();
    }
    if (!await readClip()) return;
    return send({ action: 'ramp', clip: clipId, duration: clipFrames, process: Number(el('process').value),
        segments: Curve.segments(points, clipFrames, el('keep').checked) });
}
// Every clip keeps its own curve, so coming back to it shows what was applied.
let clipId = '', clipStart = 0, busy = false;
const curves = () => JSON.parse(localStorage.getItem('speedfx.clips') || '{}');
function remember(id = clipId) {
    if (!id) return;
    const all = curves();
    delete all[id];
    all[id] = { points: clone(points), active };
    for (const old of Object.keys(all).slice(0, -200)) delete all[old];
    localStorage.setItem('speedfx.clips', JSON.stringify(all));
}
function forget() {
    const all = curves();
    delete all[clipId];
    localStorage.setItem('speedfx.clips', JSON.stringify(all));
}
const flat = () => [{ x: 0, v: 1 }, { x: 0.5, v: 1 }, { x: 1, v: 1 }];
// Another clip brings its own curve, or a flat one: never the previous clip's.
function recall(id, curved) {
    if (id === clipId) return;
    clipId = id;
    clearTimeout(nudged);
    const saved = curves()[id];
    points = saved ? clone(saved.points) : flat();
    active = saved ? saved.active : 'None';
    chosen = -1; view = { from: 0, span: 1 };
    buildPresets();
    if (!saved && curved) {
        el('status').className = '';
        el('status').textContent = 'This clip has a curve from before that the panel does not know: editing replaces it';
    }
}
async function readClip() {
    if (!window.speedfx) return false;
    const res = await window.speedfx.run({ action: 'clipInfo' });
    if (!res.ok) { el('status').className = 'err'; el('status').textContent = res.message; return false; }
    const [frames, fps, percent, name, id, start, at, curved] = res.message.split(';');
    // Never swap the points under a mouse that is editing them.
    if (drag && id !== clipId) return false;
    clipFrames = Number(frames); clipFps = Number(fps); clipStart = Number(start);
    el('clipName').textContent = name;
    recall(id, curved === '1');
    setHead(Number(at) - clipStart);
    // Show the clip's own speed, but do not move a slider that is being dragged.
    if (document.activeElement !== el('speedSlider') && document.activeElement !== el('speedValue'))
        setSpeedControls(lastSpeed = Number(percent) / 100);
    draw();
    return true;
}

// ---- Playhead ----
// On a ramp of changing length the graph's x is source time, elsewhere it is time on the timeline.
const variable = () => el('method').value === 'native' && !el('keep').checked;
function setHead(frame) {
    if (!clipFrames) return head = -1;
    if (!variable()) return head = frame >= 0 && frame <= clipFrames ? frame / clipFrames : -1;
    const parts = Curve.segments(points, clipFrames, false);
    const part = parts.find(s => frame >= s.at && frame < s.at + s.len);
    head = part ? (part.src + (frame - part.at) * part.speed / 100) / clipFrames : -1;
}
function frameAt(x) {
    if (!variable()) return Math.min(clipFrames - 1, Math.round(x * clipFrames));
    const parts = Curve.segments(points, clipFrames, false);
    const part = [...parts].reverse().find(s => s.src <= x * clipFrames) || parts[0];
    return Math.round(part.at + Math.min(part.len - 1, (x * clipFrames - part.src) * 100 / part.speed));
}
let wanted = null, seeking = false;
// Only the newest position is sent: a drag makes far more of them than Resolve can take.
async function seek(x) {
    head = x;
    draw();
    wanted = x;
    if (seeking || !window.speedfx || !clipFrames) return;
    seeking = true;
    while (wanted !== null) {
        const frame = clipStart + frameAt(wanted);
        wanted = null;
        await window.speedfx.run({ action: 'seek', frame });
    }
    seeking = false;
}
// Follows the playhead moved in Resolve, only while the graph is on screen.
async function follow() {
    if (window.speedfx && canvas.offsetParent && !document.hidden && !drag && !seeking && !busy) {
        const res = await window.speedfx.run({ action: 'playhead' });
        if (res.ok && !drag && !seeking) {
            const [id, start, frames, at] = res.message.split(';');
            if (id !== clipId || Number(frames) !== clipFrames) await readClip();
            else {
                clipStart = Number(start);
                const before = head;
                setHead(Number(at) - clipStart);
                if (before !== head) draw();
            }
        }
    }
    setTimeout(follow, 500);
}
function setSpeedControls(x) {
    el('speedValue').value = Number(x.toFixed(2)); el('speedSlider').value = Math.log10(clamp(x, 0.1, 10));
    el('speedDuration').textContent = clipFrames ? (clipFrames / clipFps).toFixed(1) + 's' : '—';
}
// The duration the clip will have at the slider's speed.
function previewSpeed() {
    if (!clipFrames) return;
    const before = clipFrames / clipFps, ratio = appliedSpeed() / (Number(el('speedValue').value) || 1);
    el('speedDuration').textContent = before.toFixed(1) + 's → ' + (before * ratio).toFixed(1) + 's';
}
let lastSpeed = 1;
const appliedSpeed = () => lastSpeed;
async function applySpeed() {
    await send({ action: 'speed', percent: Math.round(clamp(Number(el('speedValue').value) || 1, 0.1, 10) * 1000) / 10,
        ripple: el('ripple').checked, pitch: el('pitch').checked, process: Number(el('process').value) });
    await readClip();
}
function showDuration() {
    if (!clipFrames) return;
    const before = clipFrames / clipFps;
    const after = el('keep').checked || el('method').value === 'fusion' ? before
        : Curve.segments(points, clipFrames, false).reduce((a, s) => a + s.len, 0) / clipFps;
    el('duration_').textContent = before.toFixed(1) + 's → ' + after.toFixed(1) + 's';
}

const EFFECTS = {
    'Zoom In': 'zoomIn', 'Zoom Out': 'zoomOut', 'Punch In': 'punchIn', 'Snap & Hold': 'punchHold',
    'Impact': 'impact', 'Shake': 'shake', 'Beat Zoom': 'beatZoom', 'Beat Shake': 'beatShake', 'Swing': 'swing',
};
const TRANSITIONS = ['Zoom Through', 'Zoom Pull', 'Shake Zoom', 'Punch Zoom', 'Blur Zoom', 'Spin Zoom',
    'Flash Shake', 'RGB Hit', 'Whip Left', 'Whip Right', 'Whip Up', 'Whip Down'];

// Tile icons, 32x32.
const zoomBox = '<rect x="5" y="5" width="22" height="22" rx="5"/>';
const ICONS = {
    'Zoom In': zoomBox + '<path d="M16 11v10M11 16h10"/>', 'Zoom Out': zoomBox + '<path d="M11 16h10"/>',
    'Punch In': '<path d="M5 11V5h6M21 5h6v6M27 21v6h-6M11 27H5v-6"/><circle cx="16" cy="16" r="4"/>',
    'Snap & Hold': '<path d="M5 26 L13 7 H27"/><circle cx="13" cy="7" r="2"/>',
    'Impact': '<path d="M16 4v7M16 21v7M4 16h7M21 16h7M8 8l5 5M19 19l5 5M24 8l-5 5M13 19l-5 5"/>',
    'Shake': '<path d="M3 16l4-8 5 16 5-18 5 20 4-14 3 4"/>', 'Beat Zoom': '<path d="M5 26V16M11 26V7M17 26V19M23 26V10M29 26V21"/>',
    'Beat Shake': '<path d="M3 16h6l3-9 6 18 4-13 2 4h5"/>', 'Swing': '<path d="M6 21a11 11 0 0 1 20 0M3 16l3 5 5-3M29 16l-3 5-5-3"/>',
    'Zoom Through': '<circle cx="16" cy="16" r="3"/><circle cx="16" cy="16" r="8"/><circle cx="16" cy="16" r="13"/>',
    'Zoom Pull': '<path d="M4 4l8 8M28 4l-8 8M4 28l8-8M28 28l-8-8M12 6v6H6M20 6v6h6M12 26v-6H6M20 26v-6h6"/>',
    'Shake Zoom': zoomBox + '<path d="M9 16l3-5 4 10 4-10 3 5"/>', 'Punch Zoom': '<circle cx="16" cy="16" r="6"/><path d="M16 3v5M16 24v5M3 16h5M24 16h5"/>',
    'Blur Zoom': '<circle cx="16" cy="16" r="5"/><circle cx="16" cy="16" r="12" stroke-dasharray="3 5"/>',
    'Spin Zoom': '<path d="M26 16a10 10 0 1 1-4-8M22 3v6h-6"/><circle cx="16" cy="16" r="2.5"/>',
    'Flash Shake': '<path d="M18 3L7 18h8l-2 11 12-16h-8z"/>', 'RGB Hit': '<circle cx="16" cy="11" r="7"/><circle cx="11" cy="20" r="7"/><circle cx="21" cy="20" r="7"/>',
    'Whip Left': '<path d="M27 16H6M13 8l-8 8 8 8M29 9h-9M29 23h-9"/>', 'Whip Right': '<path d="M5 16h21M19 8l8 8-8 8M3 9h9M3 23h9"/>',
    'Whip Up': '<path d="M16 27V6M8 13l8-8 8 8M9 29v-9M23 29v-9"/>', 'Whip Down': '<path d="M16 5v21M8 19l8 8 8-8M9 3v9M23 3v9"/>',
};
function tile(label, icon) {
    const b = document.createElement('button');
    b.className = 'tile';
    b.innerHTML = `<svg viewBox="0 0 32 32">${icon}</svg>`;
    b.append(label);
    return b;
}
// A preset's tile shows its own curve.
function curveIcon(pts) {
    const at = x => 29 - (Math.log(Curve.speedAt(pts, x)) - LOG_MIN) / (LOG_MAX - LOG_MIN) * 26;
    return '<path d="' + Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${(2 + i * 0.7).toFixed(1)} ${at(i / 40).toFixed(1)}`).join('') + '"/>';
}

function addButtons(box, entries, request) {
    for (const [label, value] of entries) {
        const b = tile(label, ICONS[label]);
        b.onclick = () => send(request(value));
        el(box).appendChild(b);
    }
}
addButtons('effects', Object.entries(EFFECTS), effect => ({
    action: 'motion', effect, intensity: Number(el('intensity').value),
    bpm: Number(el('bpm').value) || 120, fromPlayhead: el('playhead').checked,
}));
addButtons('transitions', TRANSITIONS.map(n => [n, 'SFX ' + n]), name => ({
    action: 'transition', name, edge: el('edge').value, duration: Number(el('duration').value) || 20,
}));
el('resetMotion').onclick = () => send({ action: 'reset', target: 'motion' });

function buildPresets() {
    const box = document.getElementById('presets');
    box.innerHTML = '';
    const mine = custom();
    const none = tile('None', '<circle cx="16" cy="16" r="11"/><path d="M8 24L24 8"/>');
    none.onclick = () => { active = 'None'; points = [{ x: 0, v: 1 }, { x: 1, v: 1 }]; chosen = -1; buildPresets(); draw();
        removeCurve(); };
    if (active === 'None') none.classList.add('active');
    const mineTile = tile('Custom', '<path d="M4 9h24M4 16h24M4 23h24"/><circle cx="11" cy="9" r="2.5"/><circle cx="21" cy="16" r="2.5"/><circle cx="13" cy="23" r="2.5"/>');
    mineTile.onclick = () => { active = ''; buildPresets(); };
    if (active === '') mineTile.classList.add('active');
    box.append(none, mineTile);
    for (const [name, pts] of Object.entries({ ...Curve.PRESETS, ...mine })) {
        const b = tile(name, curveIcon(pts));
        if (name === active) b.classList.add('active');
        b.onclick = async () => { await readClip(); active = name; points = clone(pts); buildPresets(); draw(); applyNow(); };
        if (mine[name]) {
            b.title = 'Right-click to delete this preset';
            b.oncontextmenu = e => {
                e.preventDefault();
                const all = custom(); delete all[name];
                localStorage.setItem('speedfx.custom', JSON.stringify(all));
                buildPresets();
            };
        }
        box.appendChild(b);
    }
}

// ---- Editing with the mouse, the number fields and the arrow keys ----
const near = (e, x, y, r = 10) => Math.hypot(x - e.offsetX, y - e.offsetY) < r;
const hit = e => points.findIndex(p => near(e, sx(p.x), sy(p.v)));

function grab(e) {
    const p = points[chosen];
    if (p) {
        const h = handles(chosen).find(h => near(e, h.x, h.y, 8));
        if (h) return { kind: 'tangent', side: h.side };
        const dx = e.offsetX - sx(p.x), dy = e.offsetY - sy(p.v);
        if (chosen > 0 && chosen < points.length - 1 && dx > 9 && dx < ARROW + 9 && Math.abs(dy) < 7) return { kind: 'x', off: dx };
        if (dy < -9 && dy > -ARROW - 9 && Math.abs(dx) < 7) return { kind: 'y', off: dy };
    }
    const i = hit(e);
    if (i >= 0) { chosen = i; return { kind: 'point' }; }
    if (e.offsetY < 28 || e.offsetY > H() - 16 || (head >= 0 && Math.abs(e.offsetX - sx(head)) < 6)) return { kind: 'head' };
    chosen = -1;
    return null;
}
function edited() {
    if (active) { active = ''; buildPresets(); }
    draw();
}
// Moves the chosen point, keeping the order of the points; the two ends stay at the ends.
function movePoint(x, v) {
    const p = points[chosen];
    if (v !== undefined) p.v = clamp(v, Curve.MIN_V, Curve.MAX_V);
    if (x !== undefined && chosen > 0 && chosen < points.length - 1) {
        const gap = Math.min(0.02, 1 / Math.max(1, clipFrames));
        p.x = clamp(x, points[chosen - 1].x + gap, points[chosen + 1].x - gap);
    }
    edited();
}
let moved = false;
canvas.onmousedown = e => { if (e.button === 0) { drag = grab(e); moved = false; if (drag && drag.kind === 'head') seek(ux(e.offsetX)); else draw(); } };
window.onmouseup = () => { if (drag && drag.kind !== 'head' && moved) applyNow(); drag = null; moved = false; };
canvas.onmousemove = e => {
    if (!drag) return;
    moved = true;
    if (drag.kind === 'head') return seek(ux(e.offsetX));
    const p = points[chosen];
    if (drag.kind === 'point') movePoint(ux(e.offsetX), uv(e.offsetY));
    else if (drag.kind === 'x') movePoint(ux(e.offsetX - drag.off));
    else if (drag.kind === 'y') movePoint(undefined, uv(e.offsetY - drag.off));
    else {
        const dx = (e.offsetX - sx(p.x)) * drag.side, dy = (e.offsetY - sy(p.v)) * drag.side;
        const slope = -dy / Math.max(4, dx) * (W() - 2 * PAD) / view.span / (H() - 2 * PAD) * (LOG_MAX - LOG_MIN);
        p.m = clamp(slope, -200, 200);
        edited();
    }
};
function addPoint(x, v) {
    if (points.some(p => Math.abs(p.x - x) < 0.5 / Math.max(50, clipFrames))) return false;
    if (v === undefined) ({ points, index: chosen } = Curve.insert(points, x));
    else {
        points.push({ x, v });
        points.sort((a, b) => a.x - b.x);
        chosen = points.findIndex(p => p.x === x);
    }
    edited();
    return true;
}
function deletePoint(i) {
    if (i <= 0 || i >= points.length - 1) return;
    points.splice(i, 1); chosen = -1; edited(); applyNow();
}
canvas.ondblclick = e => {
    // Double-click on a tangent handle gives the point its automatic smoothness back.
    if (chosen >= 0 && handles(chosen).some(h => near(e, h.x, h.y, 8))) { delete points[chosen].m; edited(); return applyNow(); }
    if (hit(e) >= 0) return;
    if (addPoint(ux(e.offsetX), uv(e.offsetY))) applyNow();
};
canvas.oncontextmenu = e => { e.preventDefault(); deletePoint(hit(e)); };

function zoom(span, at) {
    const least = Math.max(0.002, clipFrames ? 30 / clipFrames : 0.02);
    const next = clamp(span, Math.min(1, least), 1);
    view = { from: clamp(at - (at - view.from) / view.span * next, 0, 1 - next), span: next };
    el('pan').value = view.span >= 1 ? 0 : view.from / (1 - view.span);
    el('pan').disabled = view.span >= 1;
    el('zoomText').textContent = (1 / view.span).toFixed(view.span > 0.1 ? 1 : 0) + 'x';
    draw();
}
const focusX = () => chosen >= 0 ? points[chosen].x : head >= 0 ? head : view.from + view.span / 2;
canvas.onwheel = e => {
    e.preventDefault();
    if (e.shiftKey) { view.from = clamp(view.from + Math.sign(e.deltaY || e.deltaX) * view.span / 8, 0, 1 - view.span); return zoom(view.span, view.from); }
    zoom(view.span * (e.deltaY > 0 ? 1.25 : 0.8), ux(e.offsetX));
};
el('zoomIn').onclick = () => zoom(view.span / 2, focusX());
el('zoomOut').onclick = () => zoom(view.span * 2, focusX());
el('zoomFit').onclick = () => zoom(1, 0);
el('pan').oninput = () => { view.from = Number(el('pan').value) * (1 - view.span); draw(); };

function showPoint() {
    const p = points[chosen];
    for (const id of ['pointTime', 'pointFrame', 'pointSpeed']) el(id).disabled = !p;
    if (!p) { for (const id of ['pointTime', 'pointFrame', 'pointSpeed']) el(id).value = ''; return; }
    const show = (id, value) => { if (document.activeElement !== el(id)) el(id).value = value; };
    show('pointTime', (p.x * clipFrames / clipFps).toFixed(2));
    show('pointFrame', Math.round(p.x * clipFrames));
    show('pointSpeed', p.v.toFixed(2));
}
el('pointTime').onchange = () => { if (clipFrames) { movePoint(Number(el('pointTime').value) * clipFps / clipFrames); applyNow(); } };
el('pointFrame').onchange = () => { if (clipFrames) { movePoint(Number(el('pointFrame').value) / clipFrames); applyNow(); } };
el('pointSpeed').onchange = () => { movePoint(undefined, Number(el('pointSpeed').value) || 1); applyNow(); };

function goTo(step) {
    // From the playhead when no point is chosen.
    const from = chosen >= 0 ? chosen : points.findIndex(p => p.x > Math.max(0, head)) - (step > 0 ? 1 : 0);
    chosen = clamp(from + step, 0, points.length - 1);
    const x = points[chosen].x;
    if (x < view.from || x > view.from + view.span) { view.from = clamp(x - view.span / 2, 0, 1 - view.span); zoom(view.span, view.from); }
    seek(x);
}
el('prevPoint').onclick = () => goTo(-1);
el('nextPoint').onclick = () => goTo(1);
el('addAtHead').onclick = () => {
    if (head < 0) { el('status').className = 'err'; el('status').textContent = 'The playhead is outside the clip'; return; }
    if (addPoint(head)) applyNow();
};
// Arrows nudge the chosen point: 1 frame or 2% of speed, with Shift ten times more.
let nudged = null;
window.addEventListener('keydown', e => {
    const keys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (!keys[e.key] || chosen < 0 || !canvas.offsetParent || /INPUT|SELECT/.test(document.activeElement.tagName)) return;
    e.preventDefault();
    const [dx, dv] = keys[e.key], k = e.shiftKey ? 10 : 1, p = points[chosen];
    movePoint(dx ? p.x + dx * k / Math.max(1, clipFrames) : undefined, dv ? p.v * Math.pow(1.02, dv * k) : undefined);
    clearTimeout(nudged);
    nudged = setTimeout(applyNow, 700);
});

document.getElementById('apply').onclick = applyNow;
async function removeCurve() {
    await send({ action: 'reset', target: 'remap' });
    if (!el('status').className) forget();
}
el('reset').onclick = async () => { await removeCurve(); points = flat(); active = 'None'; chosen = -1; buildPresets(); draw(); };
el('resetCurve').onclick = () => { active = 'None'; points = [{ x: 0, v: 1 }, { x: 0.5, v: 1 }, { x: 1, v: 1 }]; chosen = -1; buildPresets(); draw(); removeCurve(); };
el('deletePoint').onclick = () => deletePoint(chosen);
const showKeep = () => draw();
el('keep').onchange = showKeep;
el('method').onchange = () => { localStorage.setItem('speedfx.method', el('method').value); showKeep(); };
el('method').value = localStorage.getItem('speedfx.method') || 'native';
for (const b of document.querySelectorAll('[data-speed]')) b.onclick = () => {
    document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('active', x === b));
    el('standardBox').hidden = b.dataset.speed !== 'standard';
    el('curveBox').hidden = b.dataset.speed !== 'curve';
    draw();
};
// Standard speed: a log slider from 0.1x to 10x.
el('speedSlider').oninput = () => { el('speedValue').value = Number(Math.pow(10, el('speedSlider').value).toFixed(2)); previewSpeed(); };
el('speedSlider').onchange = applySpeed;
el('speedValue').onchange = () => { el('speedSlider').value = Math.log10(clamp(Number(el('speedValue').value) || 1, 0.1, 10)); previewSpeed(); applySpeed(); };
el('resetSpeed').onclick = () => { el('speedValue').value = 1; el('speedSlider').value = 0; applySpeed(); };
// Coming back to the panel after picking another clip shows that clip.
window.addEventListener('focus', () => { if (!el('manual').hidden && !drag) readClip(); });
document.getElementById('save').onclick = () => {
    const all = custom();
    let n = 1;
    while (all['My ' + n]) n++;
    all['My ' + n] = clone(points);
    localStorage.setItem('speedfx.custom', JSON.stringify(all));
    active = 'My ' + n;
    buildPresets();
};
window.onresize = draw;
buildPresets();
zoom(1, 0);
if (window.speedfx) readClip().finally(follow);
