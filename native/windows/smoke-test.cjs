'use strict'

// Developer smoke test for the Windows helper. Run with Node:
//   node smoke-test.cjs
// It sends a synthetic snapshot and then closes stdin, which should make the
// helper exit cleanly. It does not touch DSH sessions or send any replies.

const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const net = require('node:net')

const exe = process.env.PINK_WHALE_HELPER
  || path.join(process.env.LOCALAPPDATA, 'Programs', 'PinkWhalePet', 'PinkWhalePet.exe')
const webRoot = path.resolve(__dirname, '..', '..', 'web')
const debugLog = path.join(os.tmpdir(), 'pink-whale-helper-debug.log')
try { fs.unlinkSync(debugLog) } catch (_error) { /* first run */ }

const env = {
  ...process.env,
  PINK_WHALE_WEB_ROOT: webRoot,
  PINK_WHALE_DEBUG_LOG: debugLog,
  PINK_WHALE_IPC: `\\\\.\\pipe\\dsh-pink-whale-pet-smoke-${process.pid}`,
}
delete env.ELECTRON_RUN_AS_NODE

console.log(`helper: ${exe}`)
const child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'], env })
let finished = false
let socket = null

child.stdout.on('data', (chunk) => process.stdout.write(`[stdout] ${chunk}`))
child.stderr.on('data', (chunk) => process.stderr.write(`[stderr] ${chunk}`))
child.on('error', (error) => {
  finished = true
  console.error(`spawn failed: ${error.message}`)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  finished = true
  console.log(`helper exited: code=${code} signal=${signal}`)
})

const now = Date.now()
const snapshot = {
  type: 'snapshot',
  sessions: [
    {
      id: 'smoke-1',
      title: '粉粉鱼 Windows 自检',
      status: 'idle',
      activity: '',
      waitingKind: '',
      lastText: '',
      errorText: '',
      errorCode: '',
      updatedAt: now,
      startedAt: 0,
      finishedAt: 0,
      live: true,
    },
    {
      id: 'smoke-2',
      title: '整理本周的阅读清单',
      status: 'working',
      activity: '正在整理笔记…',
      waitingKind: '',
      lastText: '',
      errorText: '',
      errorCode: '',
      updatedAt: now - 1000,
      startedAt: now - 5000,
      finishedAt: 0,
      live: true,
    },
    {
      id: 'smoke-3',
      title: '计划周末的短途旅行',
      status: 'thinking',
      activity: '',
      waitingKind: '',
      lastText: '',
      errorText: '',
      errorCode: '',
      updatedAt: now - 2000,
      startedAt: now - 3000,
      finishedAt: 0,
      live: true,
    },
  ],
  project: { id: '', name: 'Yumi Axon', cwd: '' },
  generatedAt: now,
}

setTimeout(() => {
  if (finished || !socket) return
  socket.write(`${JSON.stringify(snapshot)}\n`)
  console.log('snapshot sent')
}, 1200)

setTimeout(() => {
  if (finished || !socket) return
  console.log('closing host pipe')
  socket.end()
}, 9000)

setTimeout(() => {
  if (finished) {
    process.exit(process.exitCode || 0)
  }
  console.error('helper did not exit after stdin closed')
  child.kill()
  process.exit(1)
}, 14000)

function connectHostPipe() {
  if (finished) return
  const attempt = net.createConnection(env.PINK_WHALE_IPC)
  let connected = false
  attempt.setEncoding('utf8')
  attempt.on('connect', () => {
    connected = true
    socket = attempt
    console.log('host pipe connected')
  })
  attempt.on('data', (chunk) => process.stdout.write(`[ipc] ${chunk}`))
  attempt.on('error', () => {
    if (!connected && !finished) setTimeout(connectHostPipe, 100)
  })
  attempt.on('close', () => {
    if (socket === attempt) socket = null
  })
}

setTimeout(connectHostPipe, 80)
