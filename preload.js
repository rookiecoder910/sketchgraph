/* ============================================================
   preload.js - safe bridge between the web page and Node

   Runs before the page scripts, with access to Electron APIs but
   isolated from the page. It exposes a single, narrow helper on
   window.sketchBridge so the app can make HTTP requests from the
   main process - which avoids browser CORS restrictions when talking
   to a local Ollama server or the Piston API.

   The page cannot touch Node directly; it can only ask the main
   process to perform an HTTP request and hand back the result.
   ============================================================ */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sketchBridge', {
  request: function (url, options) {
    return ipcRenderer.invoke('bridge:request', url, options);
  }
});
