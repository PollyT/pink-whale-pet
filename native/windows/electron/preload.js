'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// A deliberately tiny bridge: the renderer only gets these two fixed channels,
// never Node, the filesystem, or a general-purpose IPC surface.
contextBridge.exposeInMainWorld('pinkWhaleHost', {
  postMessage(message) {
    ipcRenderer.send('pet-web-message', message)
  },
  onMessage(callback) {
    if (typeof callback !== 'function') return () => {}
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('pet-host-message', listener)
    return () => ipcRenderer.removeListener('pet-host-message', listener)
  },
})
