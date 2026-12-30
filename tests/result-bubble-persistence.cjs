'use strict'

// Regression check for persistent result bubbles.
// Needs Node 22+ (built-in WebSocket) and an installed Chrome/Chromium.
//   node tests/result-bubble-persistence.cjs

const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)
const chrome = chromeCandidates.find((candidate) => fs.existsSync(candidate))
if (!chrome) {
  console.error('No Chrome/Chromium executable found. Set CHROME_PATH.')
  process.exit(2)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
}

async function pollJson(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return await response.json()
    } catch (error) {
      lastError = error
    }
    await sleep(100)
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError ? lastError.message : 'no response'}`)
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url)
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true })
      this.ws.addEventListener('error', () => reject(new Error('CDP WebSocket failed')), { once: true })
    })
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id) {
        const waiter = this.pending.get(message.id)
        if (!waiter) return
        this.pending.delete(message.id)
        if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`))
        else waiter.resolve(message.result)
        return
      }
      for (const listener of this.listeners.get(message.method) || []) listener(message.params)
    })
  }

  async send(method, params = {}) {
    await this.ready
    return await new Promise((resolve, reject) => {
      const id = this.nextId++
      this.pending.set(id, { resolve, reject, method })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  once(method) {
    return new Promise((resolve) => {
      const listener = (params) => {
        this.off(method, listener)
        resolve(params)
      }
      this.on(method, listener)
    })
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) || []
    listeners.push(listener)
    this.listeners.set(method, listeners)
  }

  off(method, listener) {
    const listeners = this.listeners.get(method) || []
    this.listeners.set(method, listeners.filter((item) => item !== listener))
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    }
    return result.result.value
  }

  close() {
    this.ws.close()
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

async function main() {
  const port = await freePort()
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pink-whale-result-test-'))
  const pageUrl = pathToFileURL(path.resolve(__dirname, '..', 'web', 'index.html')).href
  const browser = spawn(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=432,270',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true })

  let cdp
  try {
    await pollJson(`http://127.0.0.1:${port}/json/version`, 10000)
    const targets = await pollJson(`http://127.0.0.1:${port}/json/list`, 10000)
    const target = targets.find((item) => item.type === 'page')
    assert(target, 'headless Chrome exposes a page target')
    cdp = new Cdp(target.webSocketDebuggerUrl)
    await cdp.ready
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Page.navigate', { url: pageUrl })
    // The load event can race with a previous about:blank target or fire
    // before the local app.js has defined its bridge. Wait for the real state.
    let bridgeReady = false
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const state = await cdp.evaluate(`({
          href: location.href,
          ready: document.readyState,
          hasBridge: typeof window.petNative === 'object'
        })`)
        if (state.href === pageUrl && state.ready === 'complete' && state.hasBridge) {
          bridgeReady = true
          break
        }
      } catch (_error) {
        // Navigation is still swapping the document.
      }
      await sleep(100)
    }
    assert(bridgeReady, 'the pet page finished loading and exposed window.petNative')

    const session = (status, patch = {}) => ({
      id: 'persistence-test',
      title: '核对结果泡泡保留',
      status,
      activity: status === 'working' ? '正在验证' : '',
      waitingKind: '',
      lastText: status === 'done' ? '任务完成了，这条结果应该一直留在桌面上。' : '',
      errorText: '',
      errorCode: '',
      updatedAt: Date.now(),
      startedAt: Date.now() - 5000,
      finishedAt: status === 'done' ? Date.now() : 0,
      live: true,
      ...patch,
    })
    const sendSnapshot = async (entry) => {
      const snapshot = {
        type: 'snapshot',
        sessions: [entry],
        project: { id: 'test', name: 'Test', cwd: '' },
        generatedAt: Date.now(),
      }
      await cdp.evaluate(`window.petNative.receive(${JSON.stringify(JSON.stringify(snapshot))})`)
      await sleep(80)
    }

    await sendSnapshot(session('working'))
    await sendSnapshot(session('done'))
    const initial = await cdp.evaluate(`(() => {
      const bubble = document.querySelector('.bubble[data-id="persistence-test"]');
      return bubble ? {
        time: bubble.querySelector('.bubble-time').textContent,
        label: bubble.querySelector('.status-label').textContent,
        body: bubble.querySelector('.bubble-body').textContent,
        resultHidden: document.querySelector('#resultZone').hidden,
        clearDisabled: document.querySelector('#dismissBubbles').disabled,
      } : null;
    })()`)
    assert(initial, 'a result bubble is rendered for the completed session')
    assert(initial.time === '点扫帚收起', `collapsed bubble shows the manual-dismiss hint (got ${initial.time})`)
    assert(initial.label === '已完成', 'result bubble shows the 已完成 label')
    assert(initial.body === '任务完成了，这条结果应该一直留在桌面上。', 'result bubble shows the reply')
    assert(initial.resultHidden === false && initial.clearDisabled === false, 'the broom is enabled')

    // Simulate the old one-minute expiry: move the clock two minutes forward
    // and give a leftover interval time to fire. The bubble must stay.
    await cdp.evaluate(`(() => {
      window.__resultTestRealNow = Date.now;
      Date.now = () => window.__resultTestRealNow() + 120000;
    })()`)
    await sleep(1300)
    const afterTwoMinutes = await cdp.evaluate(`document.querySelectorAll('.bubble[data-id="persistence-test"]').length`)
    assert(afterTwoMinutes === 1, 'the result bubble survives two simulated minutes without auto-dismiss')

    await cdp.evaluate(`document.querySelector('.bubble[data-id="persistence-test"] .bubble-body').click()`)
    await sleep(100)
    const expanded = await cdp.evaluate(`document.querySelector('.bubble[data-id="persistence-test"] .bubble-time').textContent`)
    assert(expanded === '展开中 · 点扫帚收起', `expanded bubble shows the manual-dismiss hint (got ${expanded})`)

    await cdp.evaluate(`document.querySelector('#dismissBubbles').click()`)
    await sleep(100)
    const afterManualClear = await cdp.evaluate(`({
      bubbles: document.querySelectorAll('.bubble').length,
      resultHidden: document.querySelector('#resultZone').hidden,
      clearDisabled: document.querySelector('#dismissBubbles').disabled,
    })`)
    assert(afterManualClear.bubbles === 0, 'the broom removes the result bubble')
    assert(afterManualClear.resultHidden === true, 'the result zone hides after manual clear')
    assert(afterManualClear.clearDisabled === true, 'the broom disables after manual clear')

    console.log(JSON.stringify({
      ok: true,
      initial,
      afterTwoMinutes,
      expanded,
      afterManualClear,
    }, null, 2))
  } finally {
    if (cdp) cdp.close()
    try { browser.kill() } catch (_error) { /* already exited */ }
    await sleep(300)
    try { fs.rmSync(profileDir, { recursive: true, force: true }) } catch (_error) { /* temp cleanup */ }
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error))
  process.exit(1)
})
