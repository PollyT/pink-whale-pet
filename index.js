import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, statSync, truncateSync } from 'node:fs'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const IS_WINDOWS = process.platform === 'win32'
const HELPER_PATH = IS_WINDOWS
  ? (process.env.PINK_WHALE_HELPER
    || join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || HERE, 'AppData', 'Local'), 'Programs', 'PinkWhalePet', 'PinkWhalePet.exe'))
  : join(HERE, 'runtime', 'PinkWhalePet.app', 'Contents', 'MacOS', 'PinkWhalePet')
const WEB_ROOT = join(HERE, 'web')
const LOG_FILE = process.env.DSH_PINK_WHALE_LOG || join(tmpdir(), 'dsh-pink-whale-pet.log')
const MAX_SESSIONS_IN_SNAPSHOT = 8
const MAX_TEXT_CHARS = 800
const OPEN_SESSION_PATH = '/api/pink-whale-pet.open-session'
const OPEN_TARGET_TTL_MS = 30_000
const OPEN_TARGET_WAIT_MS = 25_000

export const name = '@local/pink-whale-pet'
export const inject = ['sessionController', 'sessionQuery', 'workspaceRegistry', 'connection']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function log(message) {
  const line = `${new Date().toISOString()} [pink-whale-pet] ${message}\n`
  try {
    try {
      if (statSync(LOG_FILE).size > 1_500_000) truncateSync(LOG_FILE, 0)
    } catch (_error) {
      // The log file may not exist yet.
    }
    appendFileSync(LOG_FILE, line, 'utf8')
  } catch (_error) {
    // Logging must never interfere with the pet or the host.
  }
}

function compactText(value, limit = MAX_TEXT_CHARS) {
  let text = String(value ?? '')
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  if (text.length > limit) text = `${text.slice(0, limit - 1)}…`
  return text
}

function contentText(message) {
  if (!message) return ''
  const content = message.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (typeof part === 'string') return part
      if (part && part.type === 'text') return String(part.text || '')
      return ''
    })
    .filter(Boolean)
    .join('\n')
}

function isSubagent(session) {
  const header = session && session.header ? session.header : session
  return (
    Boolean(header)
    && (header.origin === 'subagent'
      || header.origin === 'side'
      || Number(header.delegationDepth || 0) > 0)
  )
}

function isUserQuestionTool(name) {
  const value = String(name || '').toLowerCase()
  if (value === 'ask_user_question' || value === 'request_user_input' || value === 'exit_plan_mode') {
    return true
  }
  const tokens = value.split(/[^a-z0-9]+/u).filter(Boolean)
  if (tokens.length === 0) return false
  const asks = new Set(['ask', 'asking', 'request', 'requesting', 'require', 'requires', 'need', 'needs', 'seek', 'seeks'])
  const userWords = new Set(['user', 'human'])
  const nouns = new Set(['question', 'questions', 'input', 'answer', 'decision', 'decisions', 'confirmation', 'approval', 'permission', 'authorization', 'consent'])
  return tokens.some((token, index) => {
    const next = tokens[index + 1] || ''
    if (userWords.has(token) && nouns.has(next)) return true
    if (nouns.has(token) && next === 'from' && userWords.has(tokens[index + 2] || '')) return true
    if (!asks.has(token)) return false
    let cursor = index + 1
    while (cursor < tokens.length && (tokens[cursor] === 'for' || tokens[cursor] === 'the' || tokens[cursor] === 'a' || tokens[cursor] === 'an')) {
      cursor += 1
    }
    return userWords.has(tokens[cursor] || '') && nouns.has(tokens[cursor + 1] || '')
  })
}

function activityForTool(name) {
  const value = String(name || '').toLowerCase()
  if (/screenshot|browser|computer|desktop|cua|app_cast/.test(value)) return '正在看看屏幕…'
  if (/search|grep|find|glob|web|fetch|read|open/.test(value)) return '正在查资料…'
  if (/write|edit|patch|replace|create|move|delete|apply_patch/.test(value)) return '正在改文件…'
  if (/test|check|lint|build|verify/.test(value)) return '正在验证结果…'
  if (/shell|bash|exec|command|terminal|powershell/.test(value)) return '正在执行命令…'
  if (/todo|plan|schedule/.test(value)) return '正在整理计划…'
  return '正在使用工具…'
}

function titleFromRecord(record) {
  if (record.title) return record.title
  if (record.cwd) {
    const part = basename(String(record.cwd).replace(/[\\/]+$/u, ''))
    if (part) return part.slice(0, 48)
  }
  return '新的会话'
}

class PetHost {
  constructor(ctx) {
    this.ctx = ctx
    this.records = new Map()
    this.offsets = []
    this.helper = null
    this.helperReady = false
    this.helperBuffer = ''
    this.disposed = false
    this.started = false
    this.restartTimer = null
    this.restartDelay = 1200
    this.broadcastTimer = null
    this.titleLoading = new Set()
    this.titleTimers = new Map()
    this.loggedStart = false
    this.dismissed = false
    this.currentSessionId = ''
    this.currentProject = { id: '', name: '当前项目', cwd: '' }
    this.projectResolveSeq = 0
    this.pendingOpenTarget = null
    this.openTargetWaiters = new Set()
    this.openSessionClientSeen = false
    this.ipcPath = ''
    this.ipcSocket = null
    this.ipcBuffer = ''
    this.ipcRetryTimer = null
  }

  start() {
    if (this.started) return
    this.started = true
    this.registerOpenSessionRoute()
    if (!existsSync(HELPER_PATH)) {
      log(`helper not found at ${HELPER_PATH}`)
      return
    }
    if (!this.loggedStart) {
      this.loggedStart = true
      log(`starting; helper=${HELPER_PATH}; web=${WEB_ROOT}`)
    }
    this.registerListeners()
    this.seedSessions()
    this.spawnHelper()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer)
      this.broadcastTimer = null
    }
    for (const timer of this.titleTimers.values()) clearTimeout(timer)
    this.titleTimers.clear()
    this.pendingOpenTarget = null
    for (const wake of [...this.openTargetWaiters]) wake()
    this.openTargetWaiters.clear()
    if (this.ipcRetryTimer) {
      clearTimeout(this.ipcRetryTimer)
      this.ipcRetryTimer = null
    }
    const socket = this.ipcSocket
    this.ipcSocket = null
    if (socket) {
      try {
        socket.destroy()
      } catch (_error) {
        // The pipe may already be gone.
      }
    }
    for (const off of this.offsets) {
      try {
        if (typeof off === 'function') off()
      } catch (_error) {
        // Listener disposal is best-effort during plugin unload.
      }
    }
    this.offsets = []
    const child = this.helper
    this.helper = null
    this.helperReady = false
    if (child) {
      try {
        child.stdin.end()
      } catch (_error) {
        // stdin may already be closed.
      }
      const timer = setTimeout(() => {
        try {
          if (!child.killed) child.kill('SIGTERM')
        } catch (_error) {
          // Already gone.
        }
      }, 700)
      timer.unref?.()
    }
    log('stopped')
  }

  registerListeners() {
    try {
      this.offsets.push(this.ctx.on('session/event', (session, event) => this.onSessionEvent(session, event), { global: true }))
      this.offsets.push(this.ctx.on('session/disposed', (session) => this.onSessionDisposed(session), { global: true }))
    } catch (error) {
      log(`registerListeners failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  ensureRecord(sessionId, seed = {}) {
    let record = this.records.get(sessionId)
    if (record) {
      if (seed.cwd && !record.cwd) record.cwd = String(seed.cwd)
      if (seed.live === true) record.live = true
      return record
    }
    record = {
      id: String(sessionId),
      title: seed.title ? compactText(seed.title, 120) : '',
      cwd: seed.cwd ? String(seed.cwd) : '',
      status: 'idle',
      activity: '',
      waitingKind: '',
      lastText: '',
      lastUser: '',
      errorText: '',
      errorCode: '',
      updatedAt: Number(seed.updatedAt) || Date.now(),
      startedAt: 0,
      finishedAt: 0,
      live: seed.live === true,
      openTools: new Map(),
      waitingApprovalId: '',
      waitingCallId: '',
    }
    this.records.set(record.id, record)
    return record
  }

  setCurrentSession(sessionId) {
    if (!sessionId || this.currentSessionId === sessionId) return
    this.currentSessionId = sessionId
    void this.refreshCurrentProject(sessionId)
  }

  async refreshCurrentProject(preferredSessionId = this.currentSessionId) {
    const sequence = ++this.projectResolveSeq
    const registry = this.ctx.workspaceRegistry
    const record = preferredSessionId ? this.records.get(preferredSessionId) : null
    let workspace
    let cwd = record && record.cwd ? String(record.cwd) : ''
    if (registry && preferredSessionId && typeof registry.resolveBySession === 'function') {
      try {
        workspace = registry.resolveBySession(preferredSessionId)
      } catch (_error) {
        workspace = undefined
      }
    }
    if (!workspace && registry && cwd && typeof registry.resolveByPath === 'function') {
      try {
        workspace = await registry.resolveByPath(cwd)
      } catch (_error) {
        workspace = undefined
      }
    }
    // With no session yet, use the most recently updated workspace so the
    // "new conversation" entry still has a sensible project to join.
    if (!workspace && !cwd && registry && typeof registry.list === 'function') {
      const list = registry.list()
      if (list.length > 0) {
        const sorted = [...list].sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
        workspace = sorted[0]
      }
    }
    if (workspace && registry && workspace.defaultEnvironmentId !== undefined) {
      try {
        const mainDirectory = registry.environments.mainDirectory(workspace.defaultEnvironmentId)
        if (mainDirectory) cwd = String(mainDirectory)
      } catch (_error) {
        // Keep the session cwd when the workspace environment is unavailable.
      }
    }
    if (sequence !== this.projectResolveSeq) return
    const project = workspace
      ? { id: String(workspace.id), name: String(workspace.title || (cwd ? basename(cwd) : '当前项目')), cwd }
      : { id: '', name: cwd ? basename(cwd) : '当前项目', cwd }
    const previous = this.currentProject
    if (previous.id === project.id && previous.name === project.name && previous.cwd === project.cwd) return
    this.currentProject = project
    this.scheduleBroadcast()
  }

  async seedSessions() {
    const controller = this.ctx.sessionController
    const query = this.ctx.sessionQuery
    if (!controller || typeof controller.list !== 'function') {
      log('sessionController.list unavailable')
      return
    }
    let result
    try {
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), 8000)
      try {
        result = await controller.list({}, abort.signal)
      } finally {
        clearTimeout(timer)
      }
    } catch (error) {
      log(`seed list failed: ${error instanceof Error ? error.message : String(error)}`)
      return
    }
    const items = result && Array.isArray(result.items) ? result.items : []
    let titleLoads = 0
    const historyIds = []
    for (const item of items.slice(0, 24)) {
      if (!item || typeof item.sessionId !== 'string') continue
      if (item.blank) continue
      if (item.origin === 'subagent' || item.origin === 'side') continue
      if (Number(item.delegationDepth || 0) > 0) continue
      const record = this.ensureRecord(item.sessionId, {
        cwd: item.cwd,
        live: item.agentAvailable === true || item.live === true,
        updatedAt: item.updatedAt,
      })
      if (typeof item.updatedAt === 'number' && item.updatedAt > 0 && record.status === 'idle') {
        record.updatedAt = Math.max(record.updatedAt, item.updatedAt)
      }
      if (item.running && record.status === 'idle' && record.startedAt === 0) {
        record.status = 'working'
        record.activity = '正在继续上一轮…'
      }
      if (query && typeof query.readTitle === 'function' && titleLoads < 12) {
        titleLoads += 1
        this.loadTitle(item.sessionId)
      }
      if (historyIds.length < 8) historyIds.push(item.sessionId)
    }
    if (items.length > 0) log(`seeded ${Math.min(items.length, 24)} sessions`)
    if (!this.currentSessionId) {
      const initial = items.find((item) => item
        && typeof item.sessionId === 'string'
        && !item.blank
        && item.origin !== 'subagent'
        && item.origin !== 'side'
        && Number(item.delegationDepth || 0) === 0)
      if (initial) this.setCurrentSession(initial.sessionId)
      else void this.refreshCurrentProject('')
    }
    this.scheduleBroadcast()
    if (query && typeof query.readSurface === 'function') {
      for (const sessionId of historyIds) this.loadHistory(sessionId)
    }
  }

  async loadHistory(sessionId) {
    const query = this.ctx.sessionQuery
    if (!query || typeof query.readSurface !== 'function') return
    try {
      const surface = await query.readSurface(sessionId)
      const events = surface && Array.isArray(surface.events) ? surface.events : []
      let lastText = ''
      for (let index = events.length - 1; index >= 0; index -= 1) {
        const event = events[index]
        if (!event || event.type !== 'assistant/message') continue
        const message = event.data && event.data.message ? event.data.message : event.data
        const text = contentText(message)
        if (text.trim()) {
          lastText = compactText(text, MAX_TEXT_CHARS)
          break
        }
      }
      if (!lastText) return
      const record = this.records.get(sessionId)
      if (!record) return
      // Never overwrite a live reply with an older history surface. An active
      // session with no reply text yet may still use its last completed reply
      // as context while the next step is running.
      if (record.lastText || record.status === 'waiting' || record.status === 'error') return
      record.lastText = lastText
      this.scheduleBroadcast()
    } catch (error) {
      log(`readSurface failed for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async loadTitle(sessionId) {
    const query = this.ctx.sessionQuery
    if (!query || typeof query.readTitle !== 'function') return
    if (this.titleLoading.has(sessionId)) return
    this.titleLoading.add(sessionId)
    try {
      const snapshot = await query.readTitle(sessionId, new AbortController().signal)
      const title = snapshot && snapshot.title ? compactText(snapshot.title, 120) : ''
      if (!title) return
      const record = this.records.get(sessionId)
      if (record && record.title !== title) {
        record.title = title
        this.scheduleBroadcast()
      }
    } catch (error) {
      log(`readTitle failed for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.titleLoading.delete(sessionId)
    }
  }

  scheduleTitleRefresh(sessionId, delayMs = 900) {
    if (this.titleTimers.has(sessionId)) return
    const timer = setTimeout(() => {
      this.titleTimers.delete(sessionId)
      if (!this.disposed) this.loadTitle(sessionId)
    }, delayMs)
    timer.unref?.()
    this.titleTimers.set(sessionId, timer)
  }

  onSessionEvent(session, event) {
    try {
      if (!event || typeof event.type !== 'string') return
      if (isSubagent(session)) return
      const header = session && session.header ? session.header : session
      const sessionId = String((header && header.id) || (session && session.id) || '')
      if (!sessionId) return
      const record = this.ensureRecord(sessionId, { live: true, cwd: header && header.cwd })
      record.live = true
      if (header && header.cwd && !record.cwd) record.cwd = String(header.cwd)

      const now = Date.now()
      const data = event.data && typeof event.data === 'object' ? event.data : {}
      let changed = true

      switch (event.type) {
        case 'session/title': {
          const title = compactText(data.title, 120)
          if (title && record.title !== title) {
            record.title = title
            record.updatedAt = now
          } else {
            changed = false
          }
          break
        }
        case 'turn/start': {
          record.openTools.clear()
          record.waitingApprovalId = ''
          record.waitingCallId = ''
          record.waitingKind = ''
          record.errorText = ''
          record.errorCode = ''
          record.startedAt = now
          record.finishedAt = 0
          record.status = 'thinking'
          record.activity = ''
          record.updatedAt = now
          break
        }
        case 'step/start': {
          if (!record.waitingKind && record.openTools.size === 0) {
            record.status = 'thinking'
            record.activity = ''
          }
          record.updatedAt = now
          break
        }
        case 'tool/call': {
          const toolName = String(data.name || (data.message && data.message.name) || 'tool')
          const callId = String(data.callId || data.id || (data.message && (data.message.callId || data.message.id)) || `seq-${event.seq}`)
          record.openTools.set(callId, toolName)
          if (isUserQuestionTool(toolName)) {
            record.waitingKind = 'question'
            record.waitingCallId = callId
            record.status = 'waiting'
            record.activity = ''
          } else {
            record.waitingKind = ''
            record.waitingCallId = ''
            record.status = 'working'
            record.activity = activityForTool(toolName)
          }
          record.updatedAt = now
          break
        }
        case 'tool/result': {
          const message = data.message && typeof data.message === 'object' ? data.message : {}
          const callId = String(
            data.callId
            || (message.source && message.source.callId)
            || message.toolCallId
            || message.callId
            || '',
          )
          if (callId) record.openTools.delete(callId)
          if (record.waitingCallId && callId === record.waitingCallId) {
            record.waitingCallId = ''
            record.waitingKind = ''
            if (record.status === 'waiting' && !record.waitingApprovalId) {
              const remainingAfterQuestion = [...record.openTools.values()]
              record.status = remainingAfterQuestion.length > 0 ? 'working' : 'thinking'
              record.activity = remainingAfterQuestion.length > 0
                ? activityForTool(remainingAfterQuestion[remainingAfterQuestion.length - 1])
                : ''
            }
          }
          if (record.status !== 'waiting') {
            const remaining = [...record.openTools.values()]
            if (remaining.length > 0) {
              record.status = 'working'
              record.activity = activityForTool(remaining[remaining.length - 1])
            } else {
              record.status = 'thinking'
              record.activity = ''
            }
          }
          if (data.error || message.isError) {
            record.errorCode = String((data.error && data.error.code) || 'tool-error')
          }
          record.updatedAt = now
          break
        }
        case 'approval/asked': {
          record.waitingApprovalId = String(data.id || data.approvalId || '')
          record.waitingKind = 'approval'
          record.waitingCallId = ''
          record.status = 'waiting'
          record.activity = ''
          record.updatedAt = now
          break
        }
        case 'approval/decided': {
          const id = String(data.id || data.approvalId || '')
          if (!record.waitingApprovalId || !id || id === record.waitingApprovalId) {
            record.waitingApprovalId = ''
            if (record.status === 'waiting' && record.waitingKind === 'approval') {
              record.waitingKind = ''
              const remaining = [...record.openTools.values()]
              record.status = remaining.length > 0 ? 'working' : 'thinking'
              record.activity = remaining.length > 0 ? activityForTool(remaining[remaining.length - 1]) : ''
            }
          }
          record.updatedAt = now
          break
        }
        case 'user/message': {
          const text = contentText(data)
          const trimmed = text.trim()
          if (trimmed) record.lastUser = compactText(text, 240)
          if (trimmed && !trimmed.startsWith('<system-reminder>')) this.setCurrentSession(sessionId)
          if (record.waitingKind === 'question' || record.waitingKind === 'blocked') {
            record.waitingKind = ''
            record.waitingCallId = ''
          }
          if (record.waitingKind !== 'approval') {
            record.status = 'thinking'
            record.activity = ''
          }
          record.updatedAt = now
          break
        }
        case 'assistant/message': {
          const message = data.message && typeof data.message === 'object' ? data.message : data
          const text = contentText(message)
          if (text.trim()) {
            record.lastText = compactText(text, MAX_TEXT_CHARS)
            record.updatedAt = now
          }
          if (!record.waitingKind) {
            if (record.openTools.size > 0) record.status = 'working'
            else if (record.status !== 'done' && record.status !== 'error') {
              record.status = 'thinking'
              record.activity = ''
            }
          }
          break
        }
        case 'turn/end': {
          const reason = data.reason && typeof data.reason === 'object' ? data.reason : {}
          const kind = String(reason.kind || 'completed')
          record.openTools.clear()
          record.waitingApprovalId = ''
          record.waitingCallId = ''
          record.waitingKind = ''
          record.activity = ''
          record.updatedAt = now
          if (kind === 'completed') {
            record.status = 'done'
            record.finishedAt = now
            record.errorText = ''
            record.errorCode = ''
          } else if (kind === 'aborted' || kind === 'forked') {
            record.status = 'idle'
            record.finishedAt = now
          } else if (kind === 'blocked') {
            record.status = 'waiting'
            record.waitingKind = 'blocked'
            record.finishedAt = 0
          } else if (kind === 'max-tokens') {
            record.status = 'error'
            record.finishedAt = now
            record.errorText = '回复写到长度上限，没来得及收尾。'
            record.errorCode = 'max-tokens'
          } else if (kind === 'interrupted') {
            record.status = 'error'
            record.finishedAt = now
            record.errorText = '这一轮被中断了。'
            record.errorCode = 'interrupted'
          } else if (kind === 'error') {
            record.status = 'error'
            record.finishedAt = now
            record.errorText = compactText((reason.error && reason.error.message) || '这一轮遇到了错误。', 300)
            record.errorCode = String((reason.error && reason.error.code) || 'error')
          } else {
            record.status = 'error'
            record.finishedAt = now
            record.errorText = `这一轮没有正常结束（${kind}）。`
            record.errorCode = kind
          }
          if (!record.title) this.scheduleTitleRefresh(sessionId, 1200)
          break
        }
        default:
          changed = false
          break
      }

      if (changed) this.scheduleBroadcast()
    } catch (error) {
      log(`session event failed: ${error instanceof Error ? error.stack || error.message : String(error)}`)
    }
  }

  onSessionDisposed(session) {
    try {
      const header = session && session.header ? session.header : session
      const id = String((header && header.id) || (session && session.id) || '')
      if (!id) return
      const record = this.records.get(id)
      if (!record) return
      record.live = false
      if (record.status === 'working' || record.status === 'thinking') {
        record.status = 'idle'
        record.activity = ''
        record.waitingKind = ''
        record.openTools.clear()
      }
      this.scheduleBroadcast()
    } catch (error) {
      log(`session disposed failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  scheduleBroadcast() {
    if (this.disposed || this.broadcastTimer) return
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null
      this.broadcastSnapshot()
    }, 45)
  }

  publicRecord(record) {
    return {
      id: record.id,
      title: titleFromRecord(record),
      status: record.status,
      activity: record.activity,
      waitingKind: record.waitingKind,
      lastText: record.lastText,
      errorText: record.errorText,
      errorCode: record.errorCode,
      updatedAt: record.updatedAt,
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
      live: record.live,
    }
  }

  broadcastSnapshot() {
    if (this.disposed) return
    if (!this.helperReady || !this.helper) return
    const priority = { waiting: 70, error: 60, working: 50, thinking: 40, done: 30, idle: 10 }
    const sessions = [...this.records.values()]
      .sort((a, b) => {
        const byPriority = (priority[b.status] || 0) - (priority[a.status] || 0)
        if (byPriority !== 0) return byPriority
        const byTime = (b.updatedAt || 0) - (a.updatedAt || 0)
        if (byTime !== 0) return byTime
        return a.id.localeCompare(b.id)
      })
      .slice(0, MAX_SESSIONS_IN_SNAPSHOT)
      .map((record) => this.publicRecord(record))
    this.sendToHelper({ type: 'snapshot', sessions, project: this.currentProject, generatedAt: Date.now() })
  }

  spawnHelper() {
    if (this.disposed || this.dismissed) return
    if (!existsSync(HELPER_PATH)) {
      log('cannot spawn helper; binary is missing')
      return
    }
    if (this.ipcRetryTimer) {
      clearTimeout(this.ipcRetryTimer)
      this.ipcRetryTimer = null
    }
    if (this.ipcSocket) {
      try {
        this.ipcSocket.destroy()
      } catch (_error) {
        // The previous pipe may already be gone.
      }
      this.ipcSocket = null
    }
    this.ipcPath = IS_WINDOWS
      ? `\\\\.\\pipe\\dsh-pink-whale-pet-${process.pid}-${randomUUID()}`
      : ''
    let child
    try {
      const helperEnv = {
        ...process.env,
        DSH_PINK_WHALE_PLUGIN_DIR: HERE,
        PINK_WHALE_WEB_ROOT: WEB_ROOT,
        ...(IS_WINDOWS ? { PINK_WHALE_IPC: this.ipcPath } : {}),
      }
      // DSH's own Electron processes run as Node. The Windows pet is a real
      // Electron window, so it must not inherit that mode switch.
      delete helperEnv.ELECTRON_RUN_AS_NODE
      child = spawn(HELPER_PATH, ['--web-root', WEB_ROOT], {
        cwd: HERE,
        env: helperEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (error) {
      log(`spawn threw: ${error instanceof Error ? error.message : String(error)}`)
      this.scheduleRestart()
      return
    }
    this.helper = child
    this.helperReady = false
    this.helperBuffer = ''
    log(`helper spawned pid=${child.pid}`)
    if (IS_WINDOWS) this.connectHelperIpc(this.ipcPath, child)

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      this.helperBuffer += chunk
      let newline = this.helperBuffer.indexOf('\n')
      while (newline >= 0) {
        const line = this.helperBuffer.slice(0, newline).trim()
        this.helperBuffer = this.helperBuffer.slice(newline + 1)
        if (line) this.onHelperLine(line)
        newline = this.helperBuffer.indexOf('\n')
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      const text = String(chunk).trim()
      if (text) log(`helper: ${text.slice(0, 1600)}`)
    })
    child.on('error', (error) => {
      log(`helper process error: ${error instanceof Error ? error.message : String(error)}`)
    })
    child.on('exit', (code, signal) => {
      log(`helper exited code=${code} signal=${signal}`)
      if (this.helper === child) {
        this.helper = null
        this.helperReady = false
        if (this.ipcRetryTimer) {
          clearTimeout(this.ipcRetryTimer)
          this.ipcRetryTimer = null
        }
        if (this.ipcSocket) {
          try {
            this.ipcSocket.destroy()
          } catch (_error) {
            // The pipe may already be gone.
          }
          this.ipcSocket = null
        }
      }
      if (!this.disposed && !this.dismissed) this.scheduleRestart()
    })
  }

  connectHelperIpc(pipePath, child) {
    const attempt = () => {
      this.ipcRetryTimer = null
      if (this.disposed || this.dismissed || this.helper !== child) return
      let connected = false
      const socket = createConnection(pipePath)
      this.ipcSocket = socket
      this.ipcBuffer = ''
      socket.setEncoding('utf8')
      socket.on('connect', () => {
        connected = true
        if (this.ipcSocket !== socket) return
        log('helper ipc connected')
      })
      socket.on('data', (chunk) => {
        if (this.ipcSocket !== socket) return
        this.ipcBuffer += chunk
        let newline = this.ipcBuffer.indexOf('\n')
        while (newline >= 0) {
          const line = this.ipcBuffer.slice(0, newline).trim()
          this.ipcBuffer = this.ipcBuffer.slice(newline + 1)
          if (line) this.onHelperLine(line)
          newline = this.ipcBuffer.indexOf('\n')
        }
      })
      socket.on('error', (error) => {
        if (this.ipcSocket !== socket) return
        this.ipcSocket = null
        if (!connected && !this.disposed && !this.dismissed && this.helper === child) {
          this.ipcRetryTimer = setTimeout(attempt, 100)
        } else {
          log(`helper ipc error: ${error instanceof Error ? error.message : String(error)}`)
        }
      })
      socket.on('close', () => {
        if (this.ipcSocket === socket) {
          this.ipcSocket = null
          if (this.helper === child) this.helperReady = false
        }
      })
    }
    attempt()
  }

  scheduleRestart() {
    if (this.disposed || this.dismissed || this.restartTimer) return
    const delay = this.restartDelay
    this.restartDelay = Math.min(this.restartDelay * 1.6, 15000)
    log(`helper restart scheduled in ${Math.round(delay)}ms`)
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null
      if (!this.disposed && !this.dismissed) this.spawnHelper()
    }, delay)
  }

  onHelperLine(line) {
    let message
    try {
      message = JSON.parse(line)
    } catch (_error) {
      log(`helper sent invalid JSON: ${line.slice(0, 200)}`)
      return
    }
    if (!message || typeof message !== 'object') return
    switch (message.type) {
      case 'booted':
        break
      case 'ready':
        this.helperReady = true
        this.restartDelay = 1200
        log('helper ready')
        this.sendSnapshotNow()
        break
      case 'request-snapshot':
        this.sendSnapshotNow()
        break
      case 'reply':
        this.handleReply(message)
        break
      case 'create-session':
        this.handleCreateSession(message)
        break
      case 'open-dsh':
        this.openDsh(message.sessionId || '')
        break
      case 'quit-pet':
        this.closeByUser()
        break
      case 'typing':
      case 'regions':
      case 'ping':
      case 'seen':
      case 'toggle-bubbles':
        break
      default:
        break
    }
  }

  sendSnapshotNow() {
    if (!this.helperReady || !this.helper) return
    const priority = { waiting: 70, error: 60, working: 50, thinking: 40, done: 30, idle: 10 }
    const sessions = [...this.records.values()]
      .sort((a, b) => {
        const byPriority = (priority[b.status] || 0) - (priority[a.status] || 0)
        if (byPriority !== 0) return byPriority
        const byTime = (b.updatedAt || 0) - (a.updatedAt || 0)
        if (byTime !== 0) return byTime
        return a.id.localeCompare(b.id)
      })
      .slice(0, MAX_SESSIONS_IN_SNAPSHOT)
      .map((record) => this.publicRecord(record))
    this.sendToHelper({ type: 'snapshot', sessions, project: this.currentProject, generatedAt: Date.now() })
  }

  sendToHelper(message) {
    if (!this.helper) return
    if (IS_WINDOWS) {
      const socket = this.ipcSocket
      if (!socket || socket.destroyed || !socket.writable) return
      try {
        socket.write(`${JSON.stringify(message)}\n`)
      } catch (error) {
        log(`sendToHelper failed: ${error instanceof Error ? error.message : String(error)}`)
      }
      return
    }
    if (!this.helper.stdin || !this.helper.stdin.writable) return
    try {
      this.helper.stdin.write(`${JSON.stringify(message)}\n`)
    } catch (error) {
      log(`sendToHelper failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  sendToast(message, tone) {
    this.sendToHelper({ type: 'toast', message, tone: tone || 'info' })
  }

  async handleCreateSession(message) {
    const requestId = String(message.requestId || '')
    const text = compactText(message.text, 4000)
    const respond = (payload) => this.sendToHelper({ type: 'create-session-result', requestId, ...payload })
    if (!requestId || !text) {
      respond({ ok: false, error: '第一句话不能为空。' })
      return
    }
    const controller = this.ctx.sessionController
    const registry = this.ctx.workspaceRegistry
    if (!controller || typeof controller.create !== 'function' || typeof controller.prompt !== 'function') {
      respond({ ok: false, error: 'DSH 没有提供创建会话的接口。' })
      return
    }

    try {
      const requestedWorkspaceId = String(message.workspaceId || '')
      let workspace
      let cwd = String(message.cwd || '')
      if (requestedWorkspaceId) {
        workspace = registry && typeof registry.get === 'function' ? registry.get(requestedWorkspaceId) : undefined
        if (!workspace) throw new Error('当前项目已不可用，请重新点「新对话」。')
      } else if (this.currentProject.id) {
        workspace = registry && typeof registry.get === 'function' ? registry.get(this.currentProject.id) : undefined
      }
      if (workspace) {
        try {
          cwd = String(registry.environments.mainDirectory(workspace.defaultEnvironmentId) || cwd)
        } catch (_error) {
          // Keep the supplied/current cwd if the environment cannot be read.
        }
      } else if (!cwd) {
        cwd = this.currentProject.cwd || ''
      }
      let createRequest
      if (workspace) createRequest = { workspaceId: workspace.id }
      else if (cwd) createRequest = { cwd }
      else throw new Error('没有找到当前项目，请先在 DSH 里打开一个工作区。')

      const project = workspace
        ? { id: String(workspace.id), name: String(workspace.title || (cwd ? basename(cwd) : '当前项目')), cwd }
        : { id: '', name: cwd ? basename(cwd) : '当前项目', cwd }
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), 25000)
      try {
        const created = await controller.create(createRequest)
        const sessionId = String((created && created.sessionId) || '')
        if (!sessionId) throw new Error('DSH 没有返回新会话。')

        const record = this.ensureRecord(sessionId, { live: true, cwd })
        record.cwd = cwd || record.cwd
        record.status = 'thinking'
        record.activity = ''
        record.errorText = ''
        record.errorCode = ''
        record.finishedAt = 0
        record.startedAt = Date.now()
        record.updatedAt = Date.now()
        this.currentSessionId = sessionId
        this.currentProject = project

        try {
          await controller.prompt(
            {
              requestId: randomUUID(),
              sessionId,
              mode: 'queue',
              content: [{ type: 'text', text }],
            },
            abort.signal,
          )
        } catch (promptError) {
          const detail = promptError instanceof Error ? promptError.message : String(promptError)
          record.status = 'idle'
          record.startedAt = 0
          record.updatedAt = Date.now()
          this.scheduleBroadcast()
          log(`new session prompt failed for ${sessionId}: ${detail}`)
          respond({ ok: false, sessionId, error: '新对话已创建，但第一句话没发出去：' + (detail || '未知错误') })
          return
        }

        this.scheduleBroadcast()
        respond({ ok: true, sessionId, project })
        log(`new session started in ${project.name}`)
      } finally {
        clearTimeout(timer)
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      log(`new session failed: ${detail}`)
      respond({ ok: false, error: detail || '创建新对话失败。' })
    }
  }

  closeByUser() {
    if (this.disposed || this.dismissed) return
    this.dismissed = true
    log('closed by user; re-enable the plugin or restart DSH to bring the pet back')
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    const child = this.helper
    if (!child) return
    try {
      if (IS_WINDOWS) {
        this.ipcSocket?.end()
      } else {
        child.stdin.end()
      }
    } catch (_error) {
      // The helper channel may already be closed.
    }
    const timer = setTimeout(() => {
      try {
        if (!child.killed) child.kill('SIGTERM')
      } catch (_error) {
        // Already gone.
      }
    }, 500)
    timer.unref?.()
  }

  async handleReply(message) {
    const requestId = String(message.requestId || '')
    const sessionId = String(message.sessionId || '')
    const text = compactText(message.text, 4000)
    if (!requestId || !sessionId || !text) {
      this.sendToHelper({ type: 'reply-result', requestId, sessionId, ok: false, error: '回复内容为空。' })
      return
    }
    const record = this.records.get(sessionId)
    if (record && record.status === 'waiting') {
      this.sendToHelper({ type: 'reply-result', requestId, sessionId, ok: false, error: '这个会话正在等你确认，需要先在 DSH 里处理。' })
      return
    }
    const controller = this.ctx.sessionController
    if (!controller || typeof controller.prompt !== 'function') {
      this.sendToHelper({ type: 'reply-result', requestId, sessionId, ok: false, error: 'DSH 没有提供会话发送接口。' })
      return
    }
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 20000)
    try {
      await controller.prompt(
        {
          requestId: randomUUID(),
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text }],
        },
        abort.signal,
      )
      const recordNow = this.ensureRecord(sessionId, { live: true })
      recordNow.status = 'thinking'
      recordNow.activity = ''
      recordNow.lastUser = compactText(text, 240)
      recordNow.errorText = ''
      recordNow.errorCode = ''
      recordNow.finishedAt = 0
      recordNow.updatedAt = Date.now()
      this.setCurrentSession(sessionId)
      this.scheduleBroadcast()
      this.sendToHelper({ type: 'reply-result', requestId, sessionId, ok: true, text })
      log(`reply accepted for ${sessionId}`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      log(`reply failed for ${sessionId}: ${detail}`)
      this.sendToHelper({
        type: 'reply-result',
        requestId,
        sessionId,
        ok: false,
        error: detail || '没有发送成功，请稍后再试。',
      })
    } finally {
      clearTimeout(timer)
    }
  }

  registerOpenSessionRoute() {
    const registry = this.ctx.connection && this.ctx.connection.fetch
    if (!registry || typeof registry.register !== 'function') {
      log('connection fetch registry unavailable; session targeting disabled')
      return
    }
    try {
      const off = registry.register({
        path: OPEN_SESSION_PATH,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        fetch: (request) => this.handleOpenSessionRequest(request),
      })
      this.offsets.push(off)
    } catch (error) {
      log(`register open-session route failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  rememberOpenTarget(sessionId) {
    this.pendingOpenTarget = {
      requestId: randomUUID(),
      sessionId,
      requestedAt: Date.now(),
    }
    for (const wake of [...this.openTargetWaiters]) wake()
  }

  currentOpenTarget() {
    const target = this.pendingOpenTarget
    if (!target) return null
    if (Date.now() - target.requestedAt > OPEN_TARGET_TTL_MS) {
      this.pendingOpenTarget = null
      return null
    }
    return target
  }

  openTargetResponse(target) {
    return Response.json(
      { requestId: target.requestId, sessionId: target.sessionId },
      { headers: { 'cache-control': 'no-store' } },
    )
  }

  async handleOpenSessionRequest(request) {
    if (!this.openSessionClientSeen && (request.method === 'GET' || request.method === 'POST')) {
      this.openSessionClientSeen = true
      log('DSH client is listening for session navigation')
    }
    if (request.method === 'POST') {
      let body
      try {
        body = await request.json()
      } catch (_error) {
        return new Response('invalid request body', { status: 400 })
      }
      const target = this.pendingOpenTarget
      const requestId = body && typeof body.requestId === 'string' ? body.requestId : ''
      if (!target || requestId !== target.requestId) {
        return Response.json({ acknowledged: false }, { headers: { 'cache-control': 'no-store' } })
      }
      this.pendingOpenTarget = null
      if (body.ok === false) {
        const detail = typeof body.error === 'string' ? body.error.slice(0, 300) : 'unknown error'
        log(`DSH client could not open session ${target.sessionId}: ${detail}`)
      } else {
        log(`DSH client opened session ${target.sessionId}`)
      }
      return Response.json({ acknowledged: true }, { headers: { 'cache-control': 'no-store' } })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('method not allowed', { status: 405 })
    }
    const deadline = Date.now() + OPEN_TARGET_WAIT_MS
    while (!this.disposed && !request.signal.aborted) {
      const target = this.currentOpenTarget()
      if (target) {
        const response = this.openTargetResponse(target)
        return request.method === 'HEAD' ? new Response(null, { status: 200, headers: response.headers }) : response
      }
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      await new Promise((resolve) => {
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          this.openTargetWaiters.delete(wake)
          request.signal.removeEventListener('abort', finish)
          resolve()
        }
        const wake = () => finish()
        const timer = setTimeout(finish, remaining)
        this.openTargetWaiters.add(wake)
        request.signal.addEventListener('abort', finish, { once: true })
      })
    }
    const response = Response.json(
      { requestId: '', sessionId: '' },
      { headers: { 'cache-control': 'no-store' } },
    )
    return request.method === 'HEAD' ? new Response(null, { status: 200, headers: response.headers }) : response
  }

  openDsh(sessionId) {
    const targetSessionId = typeof sessionId === 'string' ? sessionId.trim() : ''
    if (targetSessionId) this.rememberOpenTarget(targetSessionId)
    if (IS_WINDOWS) {
      const script = [
        "$ErrorActionPreference='SilentlyContinue';",
        "$ws=New-Object -ComObject WScript.Shell;",
        "$p=Get-Process -Name 'DeepSeek Harness' | Where-Object { $_.MainWindowHandle -ne 0 } | Sort-Object StartTime -Descending | Select-Object -First 1;",
        'if ($p) { [void]$ws.AppActivate($p.Id) }',
      ].join(' ')
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
        { windowsHide: true, timeout: 8000 },
        (error) => {
          if (error) {
            log(`open DSH on Windows failed: ${error.message}`)
            this.sendToast('没能切回 DSH，请手动打开应用。', 'error')
          } else {
            log(targetSessionId ? `opened DSH for session ${targetSessionId}` : 'opened DSH')
          }
        },
      )
      return
    }
    const fallback = () => {
      execFile('/usr/bin/open', ['-b', 'com.deepseek.dsh'], (fallbackError) => {
        if (fallbackError) {
          log(`open DSH fallback failed: ${fallbackError.message}`)
          this.sendToast('没能切回 DSH，请手动打开应用。', 'error')
        }
      })
    }
    execFile('/usr/bin/open', ['dsh://open'], (error) => {
      if (error) {
        log(`open dsh://open failed: ${error.message}`)
        fallback()
      } else {
        log(targetSessionId ? `opened DSH for session ${targetSessionId}` : 'opened DSH')
      }
    })
  }
}

export function apply(ctx) {
  if (process.platform !== 'darwin' && process.platform !== 'win32') {
    log(`skipping: this build supports macOS and Windows, got ${process.platform}`)
    return
  }
  const host = new PetHost(ctx)
  ctx.effect(() => {
    try {
      host.start()
    } catch (error) {
      log(`start failed: ${error instanceof Error ? error.stack || error.message : String(error)}`)
    }
    return () => host.dispose()
  })
}

// Exported for local smoke tests; the loader only needs `apply`.
export { PetHost }
