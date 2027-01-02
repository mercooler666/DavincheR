const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const bridge = require('./bridge.js');
const Curve = require('./curve.js');
const auto = require('./auto-main.js');
const studio = require('./studio-main.js');
const { keepAboveResolve } = require('./ontop.js');

// Requests run one at a time so two clicks never edit the same comp at once.
let queue = Promise.resolve();
function enqueue(task) {
    const result = queue.then(task).catch(e => ({ ok: false, message: e.message }));
    queue = result;
    return result;
}

app.whenReady().then(() => {
    ipcMain.handle('speedfx:run', (_event, request) => {
        if (request.action === 'remap') {
            request = { action: 'remap', clip: request.clip, smooth: request.smooth, positions: Curve.positions(request.points, 600).pos };
        }
        // Many clips keyed frame by frame take longer than one.
        const options = request.action === 'beatFx' || request.action === 'beatRemap' ? { timeout: 900000 } : {};
        return enqueue(() => bridge.run(request, options));
    });
    const win = new BrowserWindow({
        width: 760, height: 860, useContentSize: true,
        backgroundColor: '#080808',
        webPreferences: { preload: path.join(__dirname, 'preload.js'), webSecurity: false, backgroundThrottling: false },
    });
    win.setMenu(null);
    keepAboveResolve(win);
    // Inspector-like width, keeping the right edge where it was; the wide size comes back as it was.
    let wide = null, narrow = null;
    ipcMain.handle('speedfx:narrow', (_event, on) => {
        const now = win.getBounds();
        if (on === (wide !== null)) return;
        if (on) {
            wide = now;
            win.setBounds(narrow || { x: now.x + now.width - 440, y: now.y, width: 440, height: now.height });
        } else {
            narrow = now;
            win.setBounds(wide);
            wide = null;
        }
    });
    auto.register(win, enqueue);
    studio.register(win, enqueue);
    win.loadFile('index.html');
});

app.on('window-all-closed', () => app.quit());
