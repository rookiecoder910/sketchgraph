/* ============================================================
   main.js - Electron main process

   This is the "desktop shell". It opens a native OS window and
   loads your existing index.html inside it. Your Sketchgraph web
   app runs unchanged - Electron just gives it a window and a
   spot in the taskbar / Start menu.
   ============================================================ */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

/* ------------------------------------------------------------------
   HTTP bridge for the renderer.

   The page calls window.sketchBridge.request(url, options) (see
   preload.js); that arrives here and we perform the fetch from the
   main process, where there are no CORS restrictions. This is what
   lets the Code Block talk to a local Ollama server and to Piston.
   ------------------------------------------------------------------ */
ipcMain.handle('bridge:request', async (_event, url, options) => {
  const res = await fetch(url, options || {});
  const body = await res.text();
  return {
    ok: res.ok,
    status: res.status,
    statusText: res.statusText,
    body
  };
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'Sketchgraph',
    backgroundColor: '#fdfaf3',
    webPreferences: {
      // The app is fully local/trusted, so the defaults are fine.
      // No Node access is exposed to the page - it stays a plain web app.
      // The preload adds only a narrow HTTP bridge (see preload.js).
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Load your existing app exactly as it is.
  win.loadFile(path.join(__dirname, 'index.html'));

  // Handy while prototyping - uncomment to open dev tools automatically:
  // win.webContents.openDevTools();
}

app.whenReady().then(() => {
  createWindow();

  // macOS: re-create a window when the dock icon is clicked and none are open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Quit when all windows are closed (except on macOS, per platform convention).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
