// Runs engine.lua through fuscript: the Workflow Integration JS API cannot drive Fusion comps.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_FUSCRIPT = process.platform === 'darwin'
    ? '/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/Libraries/Fusion/fuscript'
    : 'C:\\Program Files\\Blackmagic Design\\DaVinci Resolve\\fuscript.exe';

function fuscriptPath() {
    try {
        return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8').replace(/^\uFEFF/, '')).fuscript;
    } catch {
        return DEFAULT_FUSCRIPT;
    }
}

function toLua(value) {
    if (Array.isArray(value)) return '{' + value.map(toLua).join(',') + '}';
    if (value && typeof value === 'object')
        return '{' + Object.entries(value).map(([k, v]) => `${k}=${toLua(v)}`).join(',') + '}';
    return JSON.stringify(value);
}

function run(request, options = {}) {
    if (typeof options === 'string') options = { fuscript: options };
    const { fuscript = fuscriptPath(), timeout = 180000, signal, onProgress } = options;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speedfx-'));
    const script = path.join(dir, 'request.lua');
    const engine = fs.readFileSync(path.join(__dirname, 'engine.lua'), 'utf8');
    fs.writeFileSync(script, `local REQ = ${toLua(request)}\n${engine}`, 'utf8');
    return new Promise(done => {
        let out = '', rest = '';
        const finish = answer => { fs.rmSync(dir, { recursive: true, force: true }); done(answer); };
        const child = execFile(fuscript, ['-l', 'lua', script], { timeout, signal, windowsHide: true, maxBuffer: 1 << 24 },
            (error, stdout, stderr) => {
                const match = /SPEEDFX\|(OK|ERR)\|(.*)/.exec(out);
                if (match) return finish({ ok: match[1] === 'OK', message: match[2].trim() });
                if (signal && signal.aborted) return finish({ ok: false, message: 'Cancelled' });
                finish({ ok: false, message: (stderr || out || (error && error.message) || 'No answer from Resolve').trim().slice(-300) });
            });
        child.stdout.on('data', chunk => {
            out += chunk;
            const lines = (rest + chunk).split(/\r?\n/);
            rest = lines.pop();
            for (const line of lines)
                if (onProgress && line.startsWith('SPEEDFX_PROGRESS|')) onProgress(line.slice(17));
        });
    });
}

module.exports = { run };
