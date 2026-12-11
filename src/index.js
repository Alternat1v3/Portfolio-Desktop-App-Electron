const { app, BrowserWindow, ipcMain, nativeTheme, shell, Menu } = require('electron');
const path = require('path');

// Windows installer shortcuts (Squirrel).
if (require('electron-squirrel-startup')) app.quit();

// One window, one copy of the app.
if (!app.requestSingleInstanceLock()) app.quit();

const BG = { dark: '#0b0b0c', light: '#f7f7f5' };
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    frame: false,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? BG.dark : BG.light,
    title: 'Zaeem Studio',
    icon: path.join(__dirname, '..', 'assets', 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());

  const sendState = () => {
    if (mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('win:state', {
      maximized: mainWindow.isMaximized(),
      fullscreen: mainWindow.isFullScreen(),
    });
  };
  ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'].forEach((e) => mainWindow.on(e, sendState));

  // The app is a closed viewer: it never navigates away or opens windows.
  mainWindow.webContents.on('will-navigate', (e) => e.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url) || /^mailto:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

ipcMain.on('win:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize());
ipcMain.on('win:toggle-maximize', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (w.isFullScreen()) w.setFullScreen(false);
  else if (w.isMaximized()) w.unmaximize();
  else w.maximize();
});
ipcMain.on('win:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close());
ipcMain.on('win:fullscreen', (e, on) => BrowserWindow.fromWebContents(e.sender)?.setFullScreen(Boolean(on)));
ipcMain.on('win:theme', (e, theme) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w && BG[theme]) w.setBackgroundColor(BG[theme]);
});
ipcMain.handle('win:state', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  return { maximized: Boolean(w?.isMaximized()), fullscreen: Boolean(w?.isFullScreen()) };
});

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
