'use strict';

const { app, BrowserWindow, ipcMain, nativeTheme, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

app.setName('Ghost Notes');

// Render natively on Wayland when possible, fall back to XWayland/X11 otherwise.
app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
// Smooth font rendering.
app.commandLine.appendSwitch('enable-features', 'OverlayScrollbar');
// Set the window app-id / WM_CLASS so the taskbar matches ghost-notes.desktop
// (this is how KDE/Wayland resolves the dock icon).
app.commandLine.appendSwitch('class', 'ghost-notes');

const DATA_FILE = path.join(app.getPath('userData'), 'ghost-notes-db.json');
// Older builds stored data under the "Nota" name — read it forward if present.
const LEGACY_FILES = [path.join(app.getPath('appData'), 'Nota', 'nota-db.json')];

const isValidDB = (db) =>
  db && typeof db === 'object' && Array.isArray(db.notes) && Array.isArray(db.folders);

const isWebUrl = (u) => {
  try { const p = new URL(u); return p.protocol === 'http:' || p.protocol === 'https:'; }
  catch (_) { return false; }
};

function readDBFile(file) {
  const db = JSON.parse(fs.readFileSync(file, 'utf-8')); // throws ENOENT / SyntaxError
  if (!isValidDB(db)) throw new Error('invalid database shape');
  return db;
}

function loadDB() {
  // 1) Primary file.
  try {
    return readDBFile(DATA_FILE);
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      // The file exists but is corrupt — preserve it instead of silently overwriting,
      // so the user (or we) can recover it later.
      try {
        const backup = `${DATA_FILE}.corrupt-${Date.now()}`;
        fs.renameSync(DATA_FILE, backup);
        console.error(`[Ghost Notes] db unreadable; backed up to ${backup}:`, err.message);
      } catch (_) {}
    }
  }
  // 2) Legacy file → migrate forward exactly once, then move it aside so it can
  //    never shadow a newer primary file (and can't resurrect deleted data).
  for (const file of LEGACY_FILES) {
    try {
      const db = readDBFile(file);
      try { saveDB(db); fs.renameSync(file, `${file}.migrated`); } catch (_) {}
      return db;
    } catch (_) { /* try next */ }
  }
  // 3) First run → renderer seeds.
  return null;
}

// Atomic write (tmp + rename) so a crash mid-save never corrupts the database.
function saveDB(db) {
  const tmp = DATA_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(db), 'utf-8');
    fs.renameSync(tmp, DATA_FILE);
    return { ok: true };
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    console.error('[Ghost Notes] save failed:', err && err.message);
    return { ok: false, error: String((err && err.message) || err) };
  }
}

/** @type {BrowserWindow} */
let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 720,
    minHeight: 460,
    resizable: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    titleBarStyle: 'hidden',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());

  win.on('maximize', () => win.webContents.send('win:state', { maximized: true }));
  win.on('unmaximize', () => win.webContents.send('win:state', { maximized: false }));

  // Open any external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Never let the top-level frame navigate away from the bundled app
  // (a stray link activation or redirect must not replace the UI).
  const blockNav = (e, url) => { if (url !== win.webContents.getURL()) e.preventDefault(); };
  win.webContents.on('will-navigate', blockNav);
  win.webContents.on('will-redirect', blockNav);
}

// IPC: persistence
ipcMain.handle('db:load', () => loadDB());
ipcMain.handle('db:save', (_e, db) => (isValidDB(db) ? saveDB(db) : { ok: false, error: 'invalid db' }));
// Synchronous save used on quit so the final write completes before the
// renderer is torn down (an async invoke() can be dropped mid-flight).
ipcMain.on('db:save-sync', (e, db) => {
  e.returnValue = isValidDB(db) ? saveDB(db) : { ok: false, error: 'invalid db' };
});
ipcMain.handle('open:external', (_e, url) => { if (isWebUrl(url)) shell.openExternal(url); });

// IPC: window controls
ipcMain.on('win:minimize', () => win && win.minimize());
ipcMain.on('win:maximize', () => {
  if (!win) return;
  if (win.isMaximized()) win.unmaximize(); else win.maximize();
});
ipcMain.on('win:close', () => win && win.close());

// Single instance — focus the existing window instead of spawning a second.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
