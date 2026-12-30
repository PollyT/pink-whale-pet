'use strict'

const { app, BrowserWindow, ipcMain, Menu, screen } = require('electron')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const BASE_WIDTH = 432
const BASE_HEIGHT = 270
const MAX_HEIGHT = 1200
const POLL_MS = 40
const debugLogPath = process.env.PINK_WHALE_DEBUG_LOG || ''
const ipcPath = process.env.PINK_WHALE_IPC || ''

function argValue(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : ''
}

function log(message) {
  try {
    const line = `[win ${new Date().toISOString()}] ${message}\n`
    process.stderr.write(line)
    if (debugLogPath) fs.appendFileSync(debugLogPath, line, 'utf8')
  } catch (_error) {
    // Logging must never take the pet down.
  }
}

const webRoot = process.env.PINK_WHALE_WEB_ROOT || argValue('--web-root')
if (!webRoot || !fs.existsSync(path.join(webRoot, 'index.html'))) {
  log('missing --web-root or index.html')
  process.exit(2)
}

app.setName('PinkWhalePet')
app.setPath('userData', path.join(app.getPath('appData'), 'PinkWhalePet'))

let win = null
let webReady = false
let shown = false
let isTyping = false
let isDragging = false
let quitting = false
let pendingHostMessages = []
let interactiveRects = []
let clickThrough = null
let dragTimer = null
let dragStartCursor = { x: 0, y: 0 }
let dragStartBounds = { x: 0, y: 0, width: BASE_WIDTH, height: BASE_HEIGHT }
let lastDragTarget = null
let ipcServer = null
let ipcSocket = null
let ipcIncoming = ''
let outgoingQueue = []

function sendHost(value) {
  if (quitting) return
  try {
    const line = typeof value === 'string' ? value : JSON.stringify(value)
    if (ipcPath) {
      if (!writeLineToSocket(line)) {
        outgoingQueue.push(line)
        if (outgoingQueue.length > 50) outgoingQueue.shift()
      }
    } else {
      process.stdout.write(`${line}\n`)
    }
  } catch (error) {
    log(`host channel write failed: ${error.message}`)
    shutdown()
  }
}

function writeLineToSocket(line) {
  if (!ipcSocket || ipcSocket.destroyed || !ipcSocket.writable) return false
  try {
    ipcSocket.write(`${line}\n`)
    return true
  } catch (_error) {
    return false
  }
}

function sendToWeb(message) {
  if (!win || win.isDestroyed() || !webReady) return
  win.webContents.send('pet-host-message', typeof message === 'string' ? message : JSON.stringify(message))
}

function positionFile() {
  return path.join(app.getPath('userData'), 'window.json')
}

function readSavedPosition() {
  try {
    const saved = JSON.parse(fs.readFileSync(positionFile(), 'utf8'))
    if (!Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return null
    for (const display of screen.getAllDisplays()) {
      const area = display.workArea
      const overlapX = Math.min(saved.x + BASE_WIDTH, area.x + area.width) - Math.max(saved.x, area.x)
      const overlapY = Math.min(saved.y + BASE_HEIGHT, area.y + area.height) - Math.max(saved.y, area.y)
      if (overlapX < 100 || overlapY < 80) continue
      // A drag while result bubbles were open can leave a saved Y negative.
      // Restoring with the compact height would then hide the top of the dock.
      return {
        x: Math.max(area.x, Math.min(saved.x, area.x + area.width - BASE_WIDTH)),
        y: Math.max(area.y, Math.min(saved.y, area.y + area.height - BASE_HEIGHT)),
      }
    }
    return null
  } catch (_error) {
    return null
  }
}

function savePosition() {
  if (!win || win.isDestroyed()) return
  try {
    const bounds = win.getBounds()
    fs.mkdirSync(app.getPath('userData'), { recursive: true })
    const target = positionFile()
    const temporary = `${target}.tmp`
    fs.writeFileSync(temporary, JSON.stringify({ x: bounds.x, y: bounds.y }), 'utf8')
    fs.renameSync(temporary, target)
  } catch (error) {
    log(`could not save position: ${error.message}`)
  }
}

function initialBounds() {
  const saved = readSavedPosition()
  if (saved) return { x: Math.round(saved.x), y: Math.round(saved.y), width: BASE_WIDTH, height: BASE_HEIGHT }
  const area = screen.getPrimaryDisplay().workArea
  return {
    x: area.x + area.width - BASE_WIDTH - 18,
    y: area.y + area.height - BASE_HEIGHT - 8,
    width: BASE_WIDTH,
    height: BASE_HEIGHT,
  }
}

function createWindow() {
  const bounds = initialBounds()
  log(`creating window at ${bounds.x},${bounds.y} ${bounds.width}x${bounds.height}; webRoot=${webRoot}`)
  win = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    focusable: true,
    roundedCorners: false,
    thickFrame: false,
    acceptFirstMouse: true,
    title: 'DSH 粉粉鱼',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      zoomFactor: 1,
      backgroundThrottling: false,
    },
  })
  win.setAlwaysOnTop(true, 'floating')
  // Keep the dock at its designed width. Only result bubbles may grow the
  // height upward; the width must never drift with repeated setBounds calls.
  win.setMinimumSize(BASE_WIDTH, BASE_HEIGHT)
  win.setMaximumSize(BASE_WIDTH, MAX_HEIGHT)
  win.setMenuBarVisibility(false)
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  try {
    win.setAppDetails({
      appId: 'local.pink-whale-pet',
      appIconPath: path.join(webRoot, 'assets', 'avatar.png'),
      relaunchDisplayName: '粉粉鱼',
    })
  } catch (_error) {
    // Window metadata is cosmetic.
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {})
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('did-fail-load', (_event, code, description) => {
    log(`load failed: ${code} ${description}`)
  })
  win.webContents.on('did-finish-load', () => log('did-finish-load'))
  win.webContents.on('dom-ready', () => log('dom-ready'))
  win.on('unresponsive', () => log('window unresponsive'))
  win.on('responsive', () => log('window responsive'))
  win.webContents.on('render-process-gone', (_event, details) => {
    log(`renderer gone: ${details.reason}`)
    shutdown()
  })
  win.on('closed', () => {
    log('window closed event')
    win = null
    shutdown()
  })

  ipcMain.on('pet-web-message', (event, message) => {
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return
    handleWebMessage(message)
  })

  win.loadURL(pathToFileURL(path.join(webRoot, 'index.html')).toString()).catch((error) => log(`loadURL rejected: ${error.message}`))
}

function revealWindow() {
  if (shown || !win || win.isDestroyed()) return
  shown = true
  win.showInactive()
  win.setAlwaysOnTop(true, 'floating')
  refreshClickThrough()
}

function setClickThrough(ignore) {
  if (!win || win.isDestroyed() || clickThrough === ignore) return
  clickThrough = ignore
  win.setIgnoreMouseEvents(ignore, { forward: ignore })
}

function refreshClickThrough() {
  if (!win || win.isDestroyed() || !shown) return
  let interactive = isDragging || isTyping
  if (!interactive) {
    const cursor = screen.getCursorScreenPoint()
    const bounds = win.getBounds()
    const x = cursor.x - bounds.x
    const y = cursor.y - bounds.y
    for (const rect of interactiveRects) {
      if (x >= rect.x - 2 && x <= rect.x + rect.w + 2 && y >= rect.y - 2 && y <= rect.y + rect.h + 2) {
        interactive = true
        break
      }
    }
  }
  setClickThrough(!interactive)
}

function pinDockWidth(context) {
  if (!win || win.isDestroyed()) return null
  let bounds = win.getBounds()
  // Windows can report 433 DIP for the 540 physical px window at 125%; that
  // one-DIP rounding is not drift. Real drift was 488 / 596 DIP.
  if (Math.abs(bounds.width - BASE_WIDTH) <= 1) return bounds
  log(`${context}: correcting window width ${bounds.width} -> ${BASE_WIDTH}`)
  win.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: BASE_WIDTH,
    height: bounds.height,
  }, false)
  bounds = win.getBounds()
  return bounds
}

function updateRegions(message) {
  const next = []
  if (Array.isArray(message.rects)) {
    for (const item of message.rects) {
      if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.y)
        || !Number.isFinite(item.w) || !Number.isFinite(item.h)
        || item.w <= 0 || item.h <= 0) continue
      next.push({ x: item.x, y: item.y, w: item.w, h: item.h })
    }
  }
  interactiveRects = next
  refreshClickThrough()
}

function resizeWindow(desiredHeight) {
  if (!win || win.isDestroyed() || !Number.isFinite(desiredHeight)) return
  const bounds = win.getBounds()
  const workArea = screen.getDisplayMatching(bounds).workArea
  let target = Math.min(MAX_HEIGHT, Math.max(BASE_HEIGHT, Math.ceil(desiredHeight)))
  const bottom = bounds.y + bounds.height
  const availableAboveBottom = bottom - workArea.y
  if (availableAboveBottom >= BASE_HEIGHT) target = Math.min(target, availableAboveBottom)
  if (target < BASE_HEIGHT) target = BASE_HEIGHT
  const widthOk = Math.abs(bounds.width - BASE_WIDTH) <= 1
  if (target === bounds.height && widthOk) return
  if (!widthOk) {
    log(`resize: correcting window width ${bounds.width} -> ${BASE_WIDTH}`)
  }
  win.setBounds({ x: bounds.x, y: bottom - target, width: BASE_WIDTH, height: target }, false)
  refreshClickThrough()
}

function beginDrag() {
  if (isDragging || !win || win.isDestroyed()) return
  isDragging = true
  dragStartCursor = screen.getCursorScreenPoint()
  dragStartBounds = pinDockWidth('drag started') || win.getBounds()
  lastDragTarget = { x: dragStartBounds.x, y: dragStartBounds.y }
  dragTimer = setInterval(tickDrag, 8)
  refreshClickThrough()
  log('drag started')
}

function tickDrag() {
  if (!isDragging || !win || win.isDestroyed()) return
  const cursor = screen.getCursorScreenPoint()
  const x = dragStartBounds.x + cursor.x - dragStartCursor.x
  const y = dragStartBounds.y + cursor.y - dragStartCursor.y
  // Do not touch the native window while the cursor is stationary: repeated
  // identical setPosition calls at 125% DPI made Electron grow the width.
  if (lastDragTarget && x === lastDragTarget.x && y === lastDragTarget.y) return
  const current = win.getBounds()
  // setBounds with the constant dock width also prevents fractional-DPI
  // setPosition calls from changing the horizontal size while dragging.
  win.setBounds({ x, y, width: BASE_WIDTH, height: current.height }, false)
  lastDragTarget = { x, y }
}

function endDrag() {
  if (!isDragging) return
  if (dragTimer) clearInterval(dragTimer)
  dragTimer = null
  isDragging = false
  lastDragTarget = null
  pinDockWidth('drag ended')
  savePosition()
  refreshClickThrough()
  sendToWeb({ type: 'drag-ended' })
  log('drag ended')
}

function handleWebMessage(raw) {
  let message = raw
  if (typeof raw === 'string') {
    try {
      message = JSON.parse(raw)
    } catch (_error) {
      return
    }
  }
  if (!message || typeof message !== 'object') return
  switch (message.type) {
    case 'ready':
      webReady = true
      sendHost({ type: 'ready' })
      for (const line of pendingHostMessages) sendToWeb(line)
      pendingHostMessages = []
      revealWindow()
      break
    case 'log':
      log(`[web] ${String(message.message || '')}`)
      break
    case 'regions':
      updateRegions(message)
      break
    case 'typing':
      isTyping = Boolean(message.value)
      refreshClickThrough()
      break
    case 'drag-start':
      beginDrag()
      break
    case 'drag-end':
      endDrag()
      break
    case 'resize':
      resizeWindow(Number(message.height))
      break
    case 'move-by':
      break
    case 'ping':
      sendHost({ type: 'pong' })
      break
    default:
      sendHost(message)
      break
  }
}

function handleHostLine(line) {
  if (!webReady || !win || win.isDestroyed()) {
    pendingHostMessages.push(line)
    if (pendingHostMessages.length > 30) pendingHostMessages.shift()
    return
  }
  win.webContents.send('pet-host-message', line)
}

function dispatchHostChunk(chunk) {
  ipcIncoming += chunk
  let newline = ipcIncoming.indexOf('\n')
  while (newline >= 0) {
    const line = ipcIncoming.slice(0, newline).trim()
    ipcIncoming = ipcIncoming.slice(newline + 1)
    if (line) handleHostLine(line)
    newline = ipcIncoming.indexOf('\n')
  }
}

function startIpcServer() {
  ipcServer = net.createServer((socket) => {
    if (ipcSocket) {
      socket.destroy()
      return
    }
    ipcSocket = socket
    ipcIncoming = ''
    socket.setEncoding('utf8')
    log('ipc host connected')
    const queued = outgoingQueue
    outgoingQueue = []
    for (const line of queued) writeLineToSocket(line)
    socket.on('data', (chunk) => dispatchHostChunk(chunk))
    socket.on('error', (error) => log(`ipc socket error: ${error.message}`))
    socket.on('close', () => {
      if (ipcSocket === socket) ipcSocket = null
      log('ipc host disconnected')
      if (!quitting) shutdown()
    })
  })
  ipcServer.on('error', (error) => {
    log(`ipc server error: ${error.message}`)
    shutdown()
  })
  ipcServer.listen(ipcPath)
}

function startStdinFallback() {
  process.stdin.setEncoding('utf8')
  let buffer = ''
  process.stdin.on('data', (chunk) => {
    log(`stdin chunk ${chunk.length}`)
    buffer += chunk
    let newline = buffer.indexOf('\n')
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (line) handleHostLine(line)
      newline = buffer.indexOf('\n')
    }
  })
  process.stdin.on('end', () => { log('stdin end'); shutdown() })
  process.stdin.on('error', (error) => { log(`stdin error: ${error.message}`); shutdown() })
  process.stdin.resume()
}

function startTransport() {
  if (ipcPath) startIpcServer()
  else startStdinFallback()
}

function shutdown() {
  if (quitting) return
  quitting = true
  log('shutdown')
  if (dragTimer) clearInterval(dragTimer)
  dragTimer = null
  if (win && !win.isDestroyed()) win.destroy()
  win = null
  if (ipcSocket) {
    try { ipcSocket.destroy() } catch (_error) { /* already gone */ }
    ipcSocket = null
  }
  if (ipcServer) {
    try { ipcServer.close() } catch (_error) { /* already closed */ }
    ipcServer = null
  }
  app.quit()
  setTimeout(() => process.exit(0), 250).unref()
}

process.stdout.on('error', () => shutdown())

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  createWindow()
  startTransport()
  setInterval(refreshClickThrough, POLL_MS)
  try {
    process.stdout.write(`${JSON.stringify({ type: 'booted', pid: process.pid })}\n`)
  } catch (_error) {
    // stdout is only diagnostic in named-pipe mode.
  }
}).catch((error) => {
  log(`startup failed: ${error && error.stack ? error.stack : error}`)
  process.exit(1)
})

app.on('window-all-closed', () => shutdown())
app.on('before-quit', () => {
  log('before-quit')
  quitting = true
  if (dragTimer) clearInterval(dragTimer)
  dragTimer = null
})
