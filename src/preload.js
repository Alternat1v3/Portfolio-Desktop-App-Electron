// The only bridge between the page and Electron: window controls, nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  platform: process.platform,
  minimize: () => ipcRenderer.send('win:minimize'),
  toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
  close: () => ipcRenderer.send('win:close'),
  setFullScreen: (on) => ipcRenderer.send('win:fullscreen', on),
  setTheme: (theme) => ipcRenderer.send('win:theme', theme),
  getState: () => ipcRenderer.invoke('win:state'),
  onState: (fn) => {
    const listener = (_e, state) => fn(state);
    ipcRenderer.on('win:state', listener);
    return () => ipcRenderer.removeListener('win:state', listener);
  },
});
