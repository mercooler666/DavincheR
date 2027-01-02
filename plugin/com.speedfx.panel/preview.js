// Hovering a Zoom & shake or Transitions tile plays it on your own frame (a drawn scene until there is one).
(function () {
    const W = 120, H = 68;
    let picture = null, asked = false;
    const scene = (() => {
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const x = c.getContext('2d'), sky = x.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#31517a'); sky.addColorStop(0.65, '#e39a5b'); sky.addColorStop(0.66, '#2c3a2a'); sky.addColorStop(1, '#131a12');
        x.fillStyle = sky; x.fillRect(0, 0, W, H);
        x.fillStyle = '#10141a';
        x.beginPath(); x.ellipse(62, 34, 20, 8, 0, 0, 7); x.fill();
        x.fillRect(78, 31, 22, 3); x.fillRect(30, 22, 66, 1.6); x.fillRect(61, 23, 2, 6);
        return c;
    })();
    async function frameOfYours() {
        if (asked || !window.speedfx) return;
        asked = true;
        try {
            const res = await window.speedfx.still();
            if (res.ok) {
                const img = new Image();
                img.onload = () => { picture = img; };
                img.src = await window.speedfx.fileUrl(res.file) + '?' + Date.now();
            } else asked = false; // no clip yet: try again on the next hover
        } catch { asked = false; }
    }
    const noise = (x, s) => Math.sin(x + s * 2.4) * 0.6 + Math.sin(x * 2.3 + s * 5.1) * 0.4;
    // The same shapes as the engine's motion effects: zoom, shift x, shift y, degrees.
    const MOTION = {
        'Zoom In': t => [1 + 0.35 * t * t * (3 - 2 * t)], 'Zoom Out': t => [1 + 0.35 * (1 - t * t * (3 - 2 * t))],
        'Punch In': (t, s) => [1 + 0.45 * Math.exp(-s * 9)], 'Snap & Hold': (t, s) => [1 + 0.3 * (1 - Math.exp(-s * 18))],
        'Beat Zoom': (t, s, b) => [1 + 0.2 * Math.exp(-b * 10)],
        'Shake': (t, s) => [1.08, 0.018 * noise(s * 22, 1), 0.018 * noise(s * 25, 4), 1.2 * noise(s * 18, 7)],
        'Impact': (t, s) => { const d = Math.exp(-s * 6); return [1 + 0.4 * d, 0.04 * d * noise(s * 45, 2), 0.04 * d * noise(s * 51, 5), 4 * d * noise(s * 33, 8)]; },
        'Beat Shake': (t, s, b) => { const d = Math.exp(-b * 9); return [1 + 0.18 * d, 0.025 * d * noise(s * 45, 2), 0.025 * d * noise(s * 51, 5), 2 * d * noise(s * 33, 8)]; },
        'Swing': (t, s) => [1.18, 0, 0, 5 * Math.sin(s * Math.PI * 1.5)],
    };
    function put(x, [zoom = 1, dx = 0, dy = 0, deg = 0], alpha = 1, filter = 'none') {
        x.save();
        x.globalAlpha = alpha; x.filter = filter;
        x.translate(W / 2 + dx * W, H / 2 + dy * H); x.rotate(deg * Math.PI / 180); x.scale(zoom, zoom);
        x.drawImage(picture || scene, -W / 2, -H / 2, W, H);
        x.restore();
    }
    // A cut from the frame to its colour-shifted twin; t runs 0..1 across the cut, k peaks in the middle.
    function cut(x, name, t) {
        const second = t >= 0.5, k = Math.pow(1 - Math.abs(t - 0.5) * 2, 2), other = second ? 'hue-rotate(140deg)' : 'none';
        const shake = [1 + 0.25 * k, 0.06 * k * noise(t * 60, 1), 0.06 * k * noise(t * 70, 3)];
        if (name.startsWith('Whip')) {
            const axis = name.endsWith('Left') || name.endsWith('Right') ? 'x' : 'y', sign = name.endsWith('Left') || name.endsWith('Up') ? -1 : 1;
            const e = t * t * (3 - 2 * t);
            const at = off => axis === 'x' ? [1, sign * off, 0] : [1, 0, sign * off];
            const blur = `blur(${(3 * k).toFixed(1)}px)`;
            put(x, at(e), 1, blur); put(x, at(e - 1), 1, 'hue-rotate(140deg) ' + blur);
        } else if (name === 'Zoom Through') put(x, [second ? 1 - 0.4 * k : 1 + 1.2 * k], 1, other);
        else if (name === 'Zoom Pull') put(x, [second ? 1 + 1.2 * k : 1 - 0.4 * k], 1, other);
        else if (name === 'Shake Zoom') put(x, [1 + 0.5 * k, shake[1], shake[2]], 1, other);
        else if (name === 'Punch Zoom') put(x, [1 + (second ? 0.6 * k : 0)], 1, other);
        else if (name === 'Blur Zoom') put(x, [1 + 0.6 * k], 1, `${second ? 'hue-rotate(140deg) ' : ''}blur(${(4 * k).toFixed(1)}px)`);
        else if (name === 'Spin Zoom') put(x, [1 + 0.8 * k, 0, 0, (second ? -1 : 1) * 40 * k], 1, other);
        else if (name === 'Flash Shake') { put(x, shake, 1, `${second ? 'hue-rotate(140deg) ' : ''}brightness(${(1 + 3 * k).toFixed(2)})`); }
        else { // RGB Hit: red and blue jump apart
            put(x, shake, 1, other);
            x.globalCompositeOperation = 'screen';
            put(x, [shake[0], 0.06 * k, 0], 0.6 * k, 'sepia(1) saturate(8) hue-rotate(-40deg)');
            put(x, [shake[0], -0.06 * k, 0], 0.6 * k, 'sepia(1) saturate(8) hue-rotate(180deg)');
            x.globalCompositeOperation = 'source-over';
        }
    }
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H; canvas.className = 'demo';
    const x = canvas.getContext('2d');
    let running = null;
    function play(tile, name, transition) {
        frameOfYours();
        tile.prepend(canvas);
        tile.classList.add('playing');
        const started = performance.now(), me = running = {};
        (function frame(now) {
            if (running !== me) return;
            const s = Math.max(0, now - started) / 1000 % 1.4, t = s / 1.4;
            x.clearRect(0, 0, W, H);
            if (transition) cut(x, name, Math.min(1, Math.max(0, (t - 0.2) / 0.6)));
            else put(x, MOTION[name](t, s, s % 0.47));
            requestAnimationFrame(frame);
        })(started);
    }
    function stop(tile) {
        running = null;
        canvas.remove();
        tile.classList.remove('playing');
    }
    // Before / after: drag the line on the picture, or pick a mode. `before` is the slider value that shows only the original.
    function compare(picture, sliderId, before) {
        const slider = document.getElementById(sliderId);
        const set = value => { slider.value = value; slider.dispatchEvent(new Event('input')); };
        const modes = document.createElement('div');
        modes.className = 'row modes';
        for (const [label, value] of [['Before', before], ['Split', 50], ['After', 100 - before]]) {
            const button = document.createElement('button');
            button.textContent = label;
            button.onclick = () => set(value);
            modes.append(button);
        }
        picture.after(modes);
        picture.classList.add('dragline');
        const move = e => {
            const box = picture.getBoundingClientRect(), ratio = (picture.width || box.width) / (picture.height || box.height);
            // The canvas may be letterboxed inside its element.
            const wide = picture.tagName === 'CANVAS' ? Math.min(box.width, box.height * ratio) : box.width;
            set(Math.round(Math.max(0, Math.min(1, (e.clientX - box.left - (box.width - wide) / 2) / wide)) * 100));
        };
        picture.addEventListener('pointerdown', e => { e.preventDefault(); picture.setPointerCapture(e.pointerId); move(e); });
        picture.addEventListener('pointermove', e => { if (picture.hasPointerCapture(e.pointerId)) move(e); });
    }
    // The wheel over a big preview zooms towards the pointer; a double click fits it again.
    function zoomable(picture) {
        const frame = document.createElement('div');
        frame.className = 'zoom';
        frame.title = 'Wheel: zoom. Double click: fit.';
        picture.before(frame);
        frame.append(picture);
        let scale = 1, x = 0, y = 0;
        const apply = () => { picture.style.transform = scale > 1 ? `translate(${x}px, ${y}px) scale(${scale})` : ''; };
        frame.addEventListener('wheel', e => {
            e.preventDefault();
            const box = frame.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
            const next = Math.max(1, Math.min(8, scale * (e.deltaY < 0 ? 1.25 : 0.8)));
            x = Math.min(0, Math.max(box.width * (1 - next), px - (px - x) * next / scale));
            y = Math.min(0, Math.max(box.height * (1 - next), py - (py - y) * next / scale));
            scale = next;
            apply();
        }, { passive: false });
        frame.addEventListener('dblclick', () => { scale = 1; x = y = 0; apply(); });
    }
    compare(document.getElementById('symView'), 'symSplit', 100);
    compare(document.getElementById('lookView'), 'lookSplit', 100);
    compare(document.querySelector('#nrBox .compare'), 'nrSplit', 100);
    compare(document.querySelector('#mbBox .compare'), 'mbSplit', 100);
    zoomable(document.getElementById('lookView'));
    zoomable(document.querySelector('#nrBox .compare'));
    zoomable(document.querySelector('#mbBox .compare'));

    for (const id of ['effects', 'transitions'])
        for (const tile of document.getElementById(id).children) {
            const name = tile.textContent.trim();
            for (const [on, off] of [['mouseenter', 'mouseleave'], ['focus', 'blur']]) {
                tile.addEventListener(on, () => play(tile, name, id === 'transitions'));
                tile.addEventListener(off, () => stop(tile));
            }
        }
})();
