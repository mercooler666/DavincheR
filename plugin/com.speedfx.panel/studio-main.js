// Main-process side of the Motion Blur, Depth, Color and Enhancer tabs.
const { app, ipcMain, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bridge = require('./bridge.js');

const LUT_DIR = process.platform === 'darwin'
    ? '/Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT/SpeedFX'
    : path.join(process.env.ProgramData || 'C:\\ProgramData', 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'LUT', 'SpeedFX');

function status() {
    if (process.platform === 'darwin')
        return Promise.resolve({ platform: 'mac', gpu: `${os.cpus()[0].model} (Metal)` });
    return new Promise(done => execFile('nvidia-smi', ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader'],
        { windowsHide: true, timeout: 8000 }, (error, out) => done({ platform: 'win', gpu: error ? '' : out.trim().split('\n')[0] })));
}

// Updates: the repository is private, so the GitHub CLI reads it with the sign-in it already keeps.
const updater = require('./updater.js');
const { REPO } = updater;
const VERSION = require('./package.json').version;
const newer = (a, b) => a.localeCompare(b, undefined, { numeric: true }) > 0;

async function checkUpdate() {
    try {
        const latest = await updater.latestVersion();
        return { ok: true, newer: newer(latest, VERSION), latest };
    } catch (e) {
        return { ok: false, message: 'Cannot check for updates (' + e.message + ')' };
    }
}

// Visual Enhancer is the user's own install; the preset saved in it holds all the DLSS settings.
const VIDEO = /\.(mp4|mov|mkv|webm|avi|m4v)$/i;

function runTool(exe, args, onLine) {
    return new Promise((done, fail) => {
        let tail = '';
        const child = execFile(exe, args, { cwd: path.dirname(exe), windowsHide: true, timeout: 4 * 3600e3, maxBuffer: 1 << 26 },
            error => error ? fail(new Error('Visual Enhancer failed: ' + (tail.trim().slice(-250) || error.message))) : done());
        for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
            tail = (tail + chunk).slice(-2000);
            const line = String(chunk).trim().split(/[\r\n]+/).pop();
            if (line) onLine(line.slice(-120));
        });
    });
}

// The newest video in the folder: the tool chooses the file name itself.
function newestVideo(dir) {
    const found = fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, String(f))).filter(f => VIDEO.test(f));
    return found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

// Where the Windows installer put Visual Enhancer.
function findCli() {
    if (process.platform !== 'win32') return Promise.resolve('');
    const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -EA 0 | Where-Object DisplayName -eq 'Visual Enhancer' | ForEach-Object InstallLocation";
    return new Promise(done => execFile('powershell', ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 20000 }, (error, out) => {
        const exe = path.join(String(out || '').trim().split(/\r?\n/)[0].replace(/"/g, ''), 'VE_CLI.exe');
        done(!error && fs.existsSync(exe) ? exe : '');
    }));
}

// The Neural Rendering settings as VE_CLI flags. A preset, when given, replaces them.
function nrArgs({ preset, model = 'a', style = 1, strength = 1, bars, quality = 'max', codec = 'h264' }) {
    const out = ['--codec', codec === 'hevc' ? 'hevc' : 'h264', '--quality', ['good', 'best', 'max'].includes(quality) ? quality : 'max'];
    if (preset) return ['--preset', preset, ...out];
    return ['--nr-preset', model === 'b' ? 'b' : 'a', '--style', String([0, 1, 2].includes(Number(style)) ? Number(style) : 1),
        '--strength', String(Math.min(2, Math.max(0, Number(strength) || 0))), ...(bars ? ['--skip-black-bars'] : []), ...out];
}

// One frame through Neural Rendering: seconds instead of a render, shown before and after in the panel.
async function nrPreview(job, { resolveRun, tool = runTool, root, say }) {
    const { exe, preset } = job;
    if (!exe || !fs.existsSync(exe)) throw new Error('Choose VE_CLI.exe from the Visual Enhancer folder');
    const dir = path.join(root, 'preview');
    fs.rmSync(dir, { recursive: true, force: true });
    const out = path.join(dir, 'out'), before = path.join(dir, 'frame.png');
    fs.mkdirSync(out, { recursive: true });
    say('Grabbing the frame');
    const res = await resolveRun({ action: 'frame', path: before });
    if (!res.ok) throw new Error(res.message);
    say('Neural Rendering');
    const args = preset ? ['--preset', preset] : nrArgs(job).filter((a, i, all) => !['--codec', '--quality'].includes(a) && !['--codec', '--quality'].includes(all[i - 1]));
    await tool(exe, ['render', before, '-o', out, '--format', 'png', ...args], say);
    const after = fs.readdirSync(out).find(f => f.toLowerCase().endsWith('.png'));
    if (!after) throw new Error('Visual Enhancer made no picture. Check the settings or the preset');
    return { before, after: path.join(out, after) };
}

async function dlss(job, { resolveRun, tool = runTool, root, say }) {
    const { exe, preset, seconds } = job;
    if (!exe || !fs.existsSync(exe)) throw new Error('Choose VE_CLI.exe from the Visual Enhancer folder');
    if (preset && !fs.existsSync(preset)) throw new Error('The preset file is gone: choose it again or clear it');
    const dir = path.join(root, 'dlss_' + Date.now().toString(36));
    const out = path.join(dir, 'out');
    fs.mkdirSync(out, { recursive: true });
    say('Rendering the clip…');
    const rendered = await resolveRun({ action: 'dlssRender', dir: dir.replace(/\\/g, '/'), name: 'input', ...(seconds ? { seconds } : {}) });
    if (!rendered.ok) return rendered;
    const [start, duration] = rendered.message.split(';').map(Number);
    say('Visual Enhancer is working…');
    await tool(exe, ['render', path.join(dir, 'input.mp4'), '-o', out, ...nrArgs(job)], say);
    const file = newestVideo(out);
    if (!file) throw new Error('Visual Enhancer made no video. Check the settings or the preset');
    return resolveRun({ action: 'dlssPlace', file: file.replace(/\\/g, '/'), start, duration });
}

function register(win, enqueue) {
    let busy = false;
    ipcMain.handle('studio:findCli', () => findCli());
    ipcMain.handle('studio:nrPreview', async (_event, job) => {
        if (busy) return { ok: false, message: 'DLSS is already running' };
        busy = true;
        try {
            const files = await nrPreview(job, {
                resolveRun: request => enqueue(() => bridge.run(request)),
                root: path.join(app.getPath('videos'), 'SpeedFX'),
                say: text => win.webContents.send('auto:progress', 'DLSS: ' + text),
            });
            return { ok: true, ...files };
        } catch (e) {
            return { ok: false, message: e.message };
        } finally {
            busy = false;
        }
    });
    ipcMain.handle('studio:dlss', async (_event, job) => {
        if (busy) return { ok: false, message: 'DLSS is already running' };
        busy = true;
        try {
            return await dlss(job, {
                resolveRun: request => enqueue(() => bridge.run(request, { timeout: 3600e3 })),
                root: path.join(app.getPath('videos'), 'SpeedFX'),
                say: text => win.webContents.send('auto:progress', 'DLSS: ' + text),
            });
        } catch (e) {
            return { ok: false, message: e.message };
        } finally {
            busy = false;
        }
    });
    ipcMain.handle('studio:version', () => VERSION);
    ipcMain.handle('studio:checkUpdate', () => checkUpdate());
    ipcMain.handle('studio:openPage', (_event, name) => name === 've' && shell.openExternal('https://github.com/Merserk/dlss5-visual-enhancer/releases'));
    let updating = false;
    ipcMain.handle('studio:update', () => enqueue(async () => {
        if (updating || busy) return { ok: false, message: 'Wait until the current job is finished' };
        updating = true;
        try {
            // The version on disk: after an update it is ahead of the one that is running.
            const current = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;
            const res = await updater.update({ current, backup: path.join(app.getPath('userData'), 'speedfx-backup') });
            return { ok: true, message: 'Updated to ' + res.version + '. Close the panel and open it again' + (res.restart ? ', and restart DaVinci for the effects' : '') };
        } catch (e) {
            return { ok: false, message: e.message };
        } finally {
            updating = false;
        }
    }));
    ipcMain.handle('studio:openRepo', () => shell.openExternal('https://github.com/' + REPO));
    ipcMain.handle('studio:status', () => status());
    // Symbiote: the panel draws the goo frames, they are written here, then the engine builds the edit.
    ipcMain.handle('sym:dir', () => {
        const dir = path.join(app.getPath('videos'), 'SpeedFX', 'symbiote_' + Date.now().toString(36));
        fs.mkdirSync(dir, { recursive: true });
        return dir.replace(/\\/g, '/');
    });
    ipcMain.handle('sym:frame', (_event, dir, index, url) =>
        fs.promises.writeFile(path.join(dir, 'back_' + String(index).padStart(5, '0') + '.png'), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')));
    ipcMain.handle('sym:build', (_event, job) => enqueue(() => {
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        return bridge.run({
            ...job, action: 'symbiote', name: 'DavincheR Symbiote ' + stamp, render: false, curves: [],
            shots: job.shots.map(s => ({ path: s.path, t: s.t, at: s.at, len: s.len, zoom: s.zoom, effect: s.effect || '',
                style: s.style, lo: s.lo, hi: s.hi, hits: s.hits || false, cut: !!s.cut, w: s.w, h: s.h, alpha: !!s.alpha, speed: s.speed || 1, glow: s.glow || 0, pan: s.pan || false, tilt: s.tilt || false, curve: 0, transition: '', transitionFrames: 0, flash: s.flash, glitch: s.glitch, cdl: false })),
        }, { timeout: 45 * 60 * 1000, onProgress: text => { if (!win.isDestroyed()) win.webContents.send('auto:progress', text); } });
    }));
    ipcMain.handle('studio:still', () => enqueue(async () => {
        const file = path.join(app.getPath('userData'), 'speedfx-still.png');
        const res = await bridge.run({ action: 'frame', path: file });
        return res.ok ? { ok: true, file } : res;
    }));
    ipcMain.handle('studio:grade', (_event, { cube, name, all, fixed, tape }) => enqueue(() => {
        const safe = String(name).replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'look';
        // A preset is the same every time, so it keeps one file; a match gets its own.
        const file = fixed ? `${safe} ${Math.round(fixed)}.cube` : `${safe}_${Date.now().toString(36)}.cube`;
        fs.mkdirSync(LUT_DIR, { recursive: true });
        fs.writeFileSync(path.join(LUT_DIR, file), cube, 'utf8');
        return bridge.run({ action: 'grade', lut: 'SpeedFX/' + file, label: fixed ? `${safe} ${Math.round(fixed)}` : safe, all, once: !!fixed, ...(tape ? { tape } : {}) },
            { timeout: 900000 });
    }));
}

module.exports = { register, LUT_DIR, checkUpdate, dlss, nrPreview, findCli, nrArgs };
