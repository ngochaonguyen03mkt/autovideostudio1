const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const AVS_HOME = process.env.AVS_HOME || path.join(os.homedir(), '.ai-video-studio');
const LOG_FILE = path.join(AVS_HOME, 'desktop.log');
const ICON_PATH = path.join(ROOT, 'scripts', 'app', 'icon.ico');
const ICON_PNG = path.join(ROOT, 'scripts', 'app', 'icon_1024.png');

app.setName('Edit AI Video');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.editaivideo.studio');
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let serverProc = null;
let activePort = 5186;
let isQuitting = false;

function logLine(msg) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {}
}

function findFreePort(preferred = 5186) {
  return new Promise(resolve => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      const s2 = net.createServer();
      s2.unref();
      s2.listen(0, '127.0.0.1', () => {
        const { port } = s2.address();
        s2.close(() => resolve(port));
      });
    });
    srv.listen(preferred, '127.0.0.1', () => {
      srv.close(() => resolve(preferred));
    });
  });
}

function pingServer(port) {
  return new Promise(resolve => {
    const req = http.get(`http://127.0.0.1:${port}/api/features`, res => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(port, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (serverProc && serverProc.exitCode != null) {
      throw new Error(`Server thoát sớm với mã ${serverProc.exitCode}`);
    }
    if (await pingServer(port)) return true;
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error(`Server không phản hồi sau ${Math.round(timeoutMs / 1000)}s`);
}

function killServer() {
  if (!serverProc || serverProc.exitCode != null) return;
  const pid = serverProc.pid;
  serverProc = null;
  if (process.platform === 'win32' && pid) {
    try {
      execFile('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true }, () => {});
      return;
    } catch {}
  }
  try { serverProc?.kill?.('SIGTERM'); } catch {}
}

function extractCliArgs(argv) {
  // Ignore Electron's own flags and app path argument
  const clean = [];
  let seenApp = false;
  for (const a of argv.slice(1)) {
    if (!seenApp && (a === '.' || a === ROOT || path.resolve(a) === ROOT)) {
      seenApp = true;
      continue;
    }
    if (a.startsWith('--inspect') || a.startsWith('--remote-debugging') || a === '--allow-file-access-from-files') continue;
    clean.push(a);
  }
  return clean;
}

async function startBackend(extraArgs = []) {
  activePort = await findFreePort(5186);
  const serverScript = path.join(ROOT, 'studio', 'server.mjs');
  const nodeArgs = [serverScript, ...extraArgs, '--port', String(activePort)];
  logLine(`Starting backend: node ${nodeArgs.join(' ')}`);

  serverProc = spawn('node', nodeArgs, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, AVS_DESKTOP: '1' },
  });

  serverProc.stdout.on('data', d => logLine(String(d).trimEnd()));
  serverProc.stderr.on('data', d => logLine('[ERR] ' + String(d).trimEnd()));
  serverProc.on('error', err => logLine('[SPAWN ERR] ' + err.message));

  await waitForServer(activePort, 30000);
}

function buildMenu() {
  const tpl = [
    {
      label: 'Edit AI Video',
      submenu: [
        { label: 'Tải lại giao diện', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.reload() },
        { label: 'Bỏ cache & tải lại', accelerator: 'CmdOrCtrl+Shift+R', click: () => mainWindow?.webContents.reloadIgnoringCache() },
        { type: 'separator' },
        { label: 'Mở DevTools', accelerator: 'F12', click: () => mainWindow?.webContents.toggleDevTools() },
        { type: 'separator' },
        { label: 'Thoát', accelerator: 'Alt+F4', click: () => app.quit() },
      ],
    },
  ];
  Menu.setApplicationMenu(null);
  // Keep DevTools shortcut accessible via F12 / Ctrl+Shift+I without showing top menu bar
  if (mainWindow) {
    mainWindow.setMenuBarVisibility(false);
    mainWindow.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toUpperCase() === 'I'))) {
        mainWindow?.webContents.toggleDevTools();
      }
      if (input.type === 'keyDown' && input.control && input.key.toUpperCase() === 'R') {
        if (input.shift) mainWindow?.webContents.reloadIgnoringCache();
        else mainWindow?.reload();
      }
    });
  }
  void tpl;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: 'Edit AI Video',
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#09090A',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : (fs.existsSync(ICON_PNG) ? ICON_PNG : undefined),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  buildMenu();

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url)) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Lưu & ở lại', 'Thoát không lưu'],
      defaultId: 0,
      cancelId: 0,
      title: 'Edit AI Video',
      message: 'Dự án đang có thay đổi chưa lưu.',
      detail: 'Bạn có muốn thoát phần mềm mà không lưu thay đổi hiện tại không?',
    });
    if (choice === 1) {
      event.preventDefault();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`http://127.0.0.1:${activePort}/`);
}

app.on('second-instance', (_event, commandLine) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
  const extra = extractCliArgs(commandLine);
  if (extra.length && !extra[0].startsWith('--')) {
    // Open dropped video or project folder if passed
    const target = extra[0];
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      fetch(`http://127.0.0.1:${activePort}/api/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: target }),
      }).then(() => mainWindow?.reload()).catch(() => {});
    }
  }
});

app.whenReady().then(async () => {
  try {
    const cliArgs = extractCliArgs(process.argv);
    await startBackend(cliArgs);
    createWindow();
  } catch (err) {
    logLine('[FATAL] ' + err.message);
    dialog.showErrorBox(
      'Không khởi động được Edit AI Video',
      `${err.message}\n\nKiểm tra nhật ký tại: ${LOG_FILE}`
    );
    killServer();
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  killServer();
});

app.on('window-all-closed', () => {
  killServer();
  if (process.platform !== 'darwin' || isQuitting) {
    app.quit();
  }
});
