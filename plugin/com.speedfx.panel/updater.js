// Downloads the newest DavincheR from its public repository and installs it over this one.
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), https = require('https');
const { execFile } = require('child_process');

const REPO = 'mercooler666/DavincheR';
const NEEDED = ['manifest.xml', 'package.json', 'main.js', 'preload.js', 'bridge.js', 'engine.lua', 'index.html', 'updater.js', 'looks.js', 'scene.js', 'symbiote.js', 'preview.js'];

const run = (exe, args, options = {}) => new Promise((done, fail) =>
    execFile(exe, args, { windowsHide: true, timeout: 120000, maxBuffer: 1 << 27, ...options },
        (error, out) => error ? fail(error) : done(out)));

// GET over HTTPS, following redirects.
function get(url, hops = 5) {
    return new Promise((done, fail) => {
        const request = https.get(url, { headers: { 'User-Agent': 'DavincheR' }, timeout: 60000 }, res => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops) {
                res.resume();
                return done(get(new URL(res.headers.location, url).href, hops - 1));
            }
            if (res.statusCode !== 200) { res.resume(); return fail(new Error('GitHub answered ' + res.statusCode)); }
            const parts = [];
            res.on('data', part => parts.push(part));
            res.on('end', () => done(Buffer.concat(parts)));
            res.on('error', fail);
        });
        request.on('timeout', () => request.destroy(new Error('GitHub did not answer')));
        request.on('error', fail);
    });
}

const latestVersion = async () =>
    JSON.parse(await get(`https://raw.githubusercontent.com/${REPO}/main/plugin/com.speedfx.panel/package.json`)).version;

async function download(file) {
    let data;
    try { data = await get(`https://codeload.github.com/${REPO}/tar.gz/refs/heads/main`); }
    catch (e) { throw new Error('Download failed, check the internet (' + e.message + ')'); }
    fs.writeFileSync(file, data);
}

const newer = (a, b) => {
    const [x, y] = [a, b].map(v => String(v).split('.').map(Number));
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
};

// Where the installers put things.
function places() {
    const mac = process.platform === 'darwin';
    const support = mac ? '/Library/Application Support/Blackmagic Design/DaVinci Resolve'
        : path.join(process.env.ProgramData, 'Blackmagic Design', 'DaVinci Resolve', 'Support');
    const fusion = mac ? path.join(support, 'Fusion') : path.join(process.env.APPDATA, 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'Fusion');
    return {
        'templates/Edit/Transitions/SpeedFX': path.join(fusion, 'Templates', 'Edit', 'Transitions', 'DavincheR'),
        'templates/Edit/Effects/SpeedFX': path.join(fusion, 'Templates', 'Edit', 'Effects', 'DavincheR'),
        'templates/LUT/SpeedFX': path.join(support, 'LUT', 'SpeedFX'),
    };
}

// The downloaded copy must be complete and newer before anything is touched.
function check(source, current) {
    const plugin = path.join(source, 'plugin', 'com.speedfx.panel');
    for (const name of NEEDED) if (!fs.existsSync(path.join(plugin, name))) throw new Error('The download is incomplete: ' + name);
    const version = JSON.parse(fs.readFileSync(path.join(plugin, 'package.json'), 'utf8')).version;
    if (!newer(version, current)) throw new Error('Already up to date');
    for (const name of fs.readdirSync(plugin).filter(n => n.endsWith('.js'))) new vm.Script(fs.readFileSync(path.join(plugin, name), 'utf8'), { filename: name });
    return version;
}

// Line endings differ between a download and a Windows checkout; that is not a change.
const text = file => fs.readFileSync(file, 'latin1').replace(/\r\n/g, '\n');
const same = (a, b) => fs.existsSync(b) && text(a) === text(b);

// Copies the new files over the installed ones; if any copy fails, everything goes back.
function install(source, target, extras, backup) {
    const plan = [], add = (from, to) => { if (fs.existsSync(from)) for (const name of fs.readdirSync(from)) plan.push([path.join(from, name), path.join(to, name)]); };
    add(path.join(source, 'plugin', 'com.speedfx.panel'), target);
    for (const [from, to] of Object.entries(extras)) add(path.join(source, from), to);
    const changed = plan.filter(([from, to]) => !same(from, to));
    // Resolve reads templates only when it starts.
    const restart = changed.some(([, to]) => to.endsWith('.setting'));
    const done = [];
    fs.rmSync(backup, { recursive: true, force: true });
    fs.mkdirSync(backup, { recursive: true });
    try {
        changed.forEach(([from, to], k) => {
            fs.mkdirSync(path.dirname(to), { recursive: true });
            const old = fs.existsSync(to) ? path.join(backup, `${k}_${path.basename(to)}`) : null;
            if (old) fs.copyFileSync(to, old);
            done.push([to, old]);
            fs.copyFileSync(from, to);
        });
    } catch (e) {
        for (const [to, old] of done.reverse()) { try { old ? fs.copyFileSync(old, to) : fs.rmSync(to, { force: true }); } catch { /* keep restoring */ } }
        throw new Error('Cannot write the new files, nothing was changed (' + e.code + ')');
    }
    // Library folders under the old name would show every effect twice.
    for (const [from, to] of Object.entries(extras)) {
        const old = path.join(path.dirname(to), 'SpeedFX');
        if (path.basename(to) === 'DavincheR' && fs.existsSync(path.join(source, from)) && fs.existsSync(old)) {
            try { fs.rmSync(old, { recursive: true, force: true }); } catch { /* stays as a duplicate */ }
        }
    }
    return { files: changed.length, restart };
}

async function update({ current, backup, target = __dirname, extras = places(), fetch = download }) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'speedfx-'));
    try {
        const archive = path.join(work, 'speedfx.tar.gz');
        await fetch(archive);
        // The system tar: another one found on PATH may not understand Windows paths.
        const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
        await run(tar, ['-xzf', 'speedfx.tar.gz'], { cwd: work }).catch(() => { throw new Error('The downloaded file is damaged, try again'); });
        const top = fs.readdirSync(work, { withFileTypes: true }).find(e => e.isDirectory());
        if (!top) throw new Error('The download is empty');
        const source = path.join(work, top.name);
        const version = check(source, current);
        return { version, ...install(source, target, extras, backup) };
    } finally {
        fs.rmSync(work, { recursive: true, force: true });
    }
}

module.exports = { REPO, update, check, install, places, latestVersion };
