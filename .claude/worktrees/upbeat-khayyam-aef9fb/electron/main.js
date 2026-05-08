const { app, BrowserWindow, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

const isDev = !app.isPackaged;

let mainWindow;
let serverProcess;

// Poll a URL until it responds, then resolve
function waitForServer(url, retries = 30, delay = 300) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const attempt = () => {
      http.get(url, (res) => {
        res.resume(); // drain to avoid keeping socket alive
        if (res.statusCode < 500) return resolve();
        retry();
      }).on('error', retry);
    };
    const retry = () => {
      if (++attempts >= retries) return reject(new Error(`Server not ready: ${url}`));
      setTimeout(attempt, delay);
    };
    attempt();
  });
}

function startServer() {
  const serverEntry = isDev
    ? path.join(__dirname, '../server/index.js')
    : path.join(process.resourcesPath, 'server', 'index.js');

  // ELECTRON_RUN_AS_NODE=1 makes the Electron binary behave as plain Node,
  // which lets us run an ESM server script without shipping a separate node binary.
  serverProcess = spawn(process.execPath, [serverEntry], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: '5174' },
    stdio: isDev ? 'inherit' : 'ignore',
  });

  serverProcess.on('error', (err) => console.error('[server]', err));
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset', // macOS traffic lights sit inside the toolbar
    backgroundColor: '#0e0f12',
    show: false, // reveal after content loads to avoid white flash
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (isDev) {
    // In dev, wait-on in the npm script guarantees Vite + Express are already up
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    await waitForServer('http://127.0.0.1:5174/api/health');
    mainWindow.loadFile(path.join(__dirname, '../client/dist/index.html'));
  }

  mainWindow.once('ready-to-show', () => mainWindow.show());

  // Open <a target="_blank"> in the system browser, not a new Electron window
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(async () => {
  // In dev the Express server is started by the npm script; only spawn it in production
  if (!isDev) startServer();
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  serverProcess?.kill();
});
