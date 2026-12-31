// The panel stays above DaVinci Resolve only: on top while Resolve or the panel is in front, else right above Resolve.
const { spawn } = require('child_process');

// Prints "foregroundPid;foregroundName;resolveWindow" on every change, and ends with the panel.
const WATCH = `
Add-Type -Namespace Sfx -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint id);'
$last = ''
while (Get-Process -Id PARENT -ErrorAction SilentlyContinue) {
    $id = [uint32]0
    [void][Sfx.Win]::GetWindowThreadProcessId([Sfx.Win]::GetForegroundWindow(), [ref]$id)
    $name = (Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName
    $resolve = (Get-Process -Name Resolve -ErrorAction SilentlyContinue | Select-Object -First 1).MainWindowHandle
    $now = "$id;$name;$resolve"
    if ($now -ne $last) { $last = $now; [Console]::Out.WriteLine($now); [Console]::Out.Flush() }
    Start-Sleep -Milliseconds 300
}`;

const wantsTop = (line, self) => {
    const [pid, name] = line.split(';');
    return Number(pid) === self || name === 'Resolve';
};

function keepAboveResolve(win) {
    // Elsewhere there is no such watcher, so the window is an ordinary one.
    if (process.platform !== 'win32') return;
    const code = Buffer.from(WATCH.replace('PARENT', process.pid), 'utf16le').toString('base64');
    const child = spawn('powershell', ['-NoProfile', '-EncodedCommand', code], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let text = '';
    child.stdout.on('data', data => {
        const lines = (text + data).split(/\r?\n/);
        text = lines.pop();
        if (!lines.length || win.isDestroyed()) return;
        const line = lines.pop(), top = wantsTop(line, process.pid);
        if (top === win.isAlwaysOnTop()) return;
        win.setAlwaysOnTop(top);
        // Leaving the top would still cover the new program, so go down to just above Resolve.
        const resolve = line.split(';')[2];
        if (!top && Number(resolve)) { try { win.moveAbove(`window:${resolve}:0`); } catch { /* Resolve was closed */ } }
    });
    child.on('error', () => {});
    win.on('closed', () => child.kill());
}

module.exports = { keepAboveResolve, wantsTop };
