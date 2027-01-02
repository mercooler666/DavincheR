// Main-process side of the Auto Edit tab: files, cache and the build request.
const { app, dialog, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const bridge = require('./bridge.js');
const Curve = require('./curve.js');
const Planner = require('./planner.js');

const FILTERS = {
    video: [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'm4v'] }],
    reference: [{ name: 'Picture or video', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'mp4', 'mov', 'mkv', 'webm', 'm4v'] }],
    ve: [{ name: 'VE_CLI', extensions: ['exe'] }],
    preset: [{ name: 'Visual Enhancer preset', extensions: ['json'] }],
    icon: [{ name: 'Picture', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
    audio: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'] }],
};
const CACHE_VERSION = 1;

function cacheFile(file) {
    const stat = fs.statSync(file);
    const key = crypto.createHash('sha1').update([CACHE_VERSION, file, stat.size, stat.mtimeMs].join('|')).digest('hex');
    return path.join(app.getPath('userData'), 'speedfx-cache', key + '.json');
}

// Turns a plan from the panel into the request engine.lua understands.
function buildRequest({ plan, music, videos, intensity, bpm, render }) {
    const curves = {};
    for (const shot of plan.shots)
        if (shot.ramp) curves[shot.ramp] = null;
    const names = Object.keys(curves);
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    return {
        action: 'build', name: 'DavincheR Auto ' + stamp, width: plan.width, height: plan.height, fps: plan.fps,
        frames: plan.frames, music, musicStart: plan.start, intensity, bpm,
        curves: names.map(n => Curve.positions(Curve.PRESETS[n], 300).pos),
        shots: plan.shots.map(s => ({
            path: videos[s.video].path, t: s.t, at: s.at, len: s.len,
            zoom: Planner.fillZoom(videos[s.video], plan),
            curve: s.ramp ? names.indexOf(s.ramp) + 1 : 0, effect: s.effect || '',
            transition: s.transition ? 'SFX ' + s.transition : '', transitionFrames: s.transitionFrames,
            flash: s.flash, glitch: s.glitch, cdl: s.look && s.look !== 'none' ? Planner.LOOKS[s.look].cdl : false,
        })),
        render: render ? { dir: path.join(app.getPath('videos'), 'SpeedFX').replace(/\\/g, '/'), name: 'SpeedFX_' + stamp } : false,
    };
}

function register(win, enqueue) {
    let job = null;
    ipcMain.handle('auto:pick', async (_e, kind) => {
        const res = await dialog.showOpenDialog(win, {
            properties: kind === 'video' || kind === 'icon' ? ['openFile', 'multiSelections'] : ['openFile'], filters: FILTERS[kind],
        });
        return res.canceled ? [] : res.filePaths;
    });
    ipcMain.handle('auto:read', (_e, file) => {
        const b = fs.readFileSync(file);
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    });
    ipcMain.handle('auto:url', (_e, file) => pathToFileURL(file).href);
    ipcMain.handle('auto:fps', async (_e, file) => {
        const res = await enqueue(() => bridge.run({ action: 'fps', path: file }));
        if (!res.ok) throw new Error(res.message);
        return Number(res.message);
    });
    ipcMain.handle('auto:cacheGet', (_e, file) => {
        try { return JSON.parse(fs.readFileSync(cacheFile(file), 'utf8')); } catch { return null; }
    });
    ipcMain.handle('auto:cachePut', (_e, file, data) => {
        const target = cacheFile(file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, JSON.stringify(data));
    });
    ipcMain.handle('auto:build', (_e, data) => enqueue(() => {
        job = new AbortController();
        const request = buildRequest(data);
        if (request.render) fs.mkdirSync(request.render.dir, { recursive: true });
        return bridge.run(request, {
            timeout: 45 * 60 * 1000, signal: job.signal,
            onProgress: text => { if (!win.isDestroyed()) win.webContents.send('auto:progress', text); },
        });
    }));
    ipcMain.handle('auto:cancel', async () => {
        if (!job) return;
        job.abort();
        job = null;
        await bridge.run({ action: 'stopRender' });
    });
}

module.exports = { register, buildRequest };
