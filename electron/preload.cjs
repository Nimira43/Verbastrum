// Verbastrum - preload bridge
// The only doorway between the screen (renderer) and the real disk.

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('verbastrum', {
  list: (drive) => ipcRenderer.invoke('fs:list', drive),
  exists: (drive, name) => ipcRenderer.invoke('fs:exists', drive, name),
  read: (drive, name) => ipcRenderer.invoke('fs:read', drive, name),
  write: (drive, name, bytes) =>
    ipcRenderer.invoke('fs:write', drive, name, bytes),
  rename: (drive, from, to) => ipcRenderer.invoke('fs:rename', drive, from, to),
  copy: (fromDrive, from, toDrive, to) =>
    ipcRenderer.invoke('fs:copy', fromDrive, from, toDrive, to),
  remove: (drive, name) => ipcRenderer.invoke('fs:remove', drive, name),
  isProtected: (drive, name) =>
    ipcRenderer.invoke('fs:isProtected', drive, name),
  protect: (drive, name, on) =>
    ipcRenderer.invoke('fs:protect', drive, name, on),
  printToPrinter: (html, copies) =>
    ipcRenderer.invoke('print:printer', html, copies),
  printToPdf: (html, suggested) =>
    ipcRenderer.invoke('print:pdf', html, suggested),
  quit: () => ipcRenderer.invoke('app:quit'),
  toggleFullScreen: () => ipcRenderer.invoke('app:fullscreen'),
  root: () => ipcRenderer.invoke('app:root'),
})
