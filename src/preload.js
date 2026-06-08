'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('db:load'),
  save: (db) => ipcRenderer.invoke('db:save', db),
  // Blocking save for use on quit — guarantees the write finishes before teardown.
  saveSync: (db) => ipcRenderer.sendSync('db:save-sync', db),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),

  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close'),
  onWinState: (cb) => ipcRenderer.on('win:state', (_e, s) => cb(s)),
});
