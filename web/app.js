(() => {
  'use strict';

  const STATUS = {
    idle: {
      label: '空闲',
      defaultBody: '在这里，等你开口。',
      hint: '点一下泡泡直接回复',
    },
    thinking: {
      label: '思考中',
      defaultBody: '正在整理思路…',
      hint: '点一下泡泡直接回复',
    },
    working: {
      label: '工作中',
      defaultBody: '正在处理这一步…',
      hint: '可以直接留言，排队发送',
    },
    waiting: {
      label: '等你确认',
      defaultBody: '需要你确认一下，去 DSH 看看。',
      hint: '点开去确认',
    },
    done: {
      label: '已完成',
      defaultBody: '这一轮完成啦，点一下泡泡继续聊。',
      hint: '点一下泡泡直接回复',
    },
    error: {
      label: '失败了',
      defaultBody: '这一轮没有顺利完成。',
      hint: '点一下泡泡直接回复',
    },
  };

  const PET_STATES = {
    idle: { clip: 'idle', text: '陪着你呀' },
    thinking: { clip: 'thinking', text: '让我想一想…' },
    working: { clip: 'working', text: '正在忙呀' },
    waiting: { clip: 'waiting', text: '等你确认一下' },
    success: { clip: 'success', text: '做好啦！' },
    error: { clip: 'error', text: '呜…出错了' },
  };

  const PET_CLASSES = ['anim-bloop', 'anim-wobble', 'anim-sway', 'anim-bob', 'anim-tilt'];
  const FLASH_CLASSES = ['flash-done', 'flash-error', 'flash-waiting', 'just-sent'];
  const RESULT_STATUSES = new Set(['done', 'error', 'waiting']);
  const REPLY_TIMEOUT_MS = 25000;
  const MAX_SESSION_TITLES = 3;
  const FRESH_RESULT_MS = 15000;
  const MAX_RESULT_ZONE_HEIGHT = 300;

  const OPEN_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 11.8 11.8 4.2M6.2 4.2h5.6v5.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const $ = (selector) => document.querySelector(selector);
  const app = $('#app');
  const resultZone = $('#resultZone');
  const bubblesInner = $('#bubblesInner');
  const core = $('#core');
  const sessionList = $('#sessionList');
  const sessionRows = $('#sessionRows');
  const petImage = $('#petImage');
  const petFx = $('#petFx');
  const petStatus = $('#petStatus');
  const petStatusText = $('#petStatusText');
  const petHit = $('#petHit');
  const toastEl = $('#toast');
  const openDshTop = $('#openDshTop');
  const dismissBubblesBtn = $('#dismissBubbles');
  const newChatBtn = $('#newChatBtn');
  const closePetBtn = $('#closePet');

  const state = {
    sessions: [],
    snapshotReceived: false,
    expandedId: null,
    drafts: new Map(),
    sending: new Map(),
    replyTimers: new Map(),
    errors: new Map(),
    resultBubbles: new Map(),
    project: { id: '', name: '', cwd: '' },
    compose: null,
    composeTimer: null,
    override: null,
    overrideTimer: null,
    currentPetState: null,
    toastTimer: null,
    regionsScheduled: false,
    reducedMotion: false,
    lastSnapshotAt: 0,
    lastRequestedHeight: 0,
    windowSizeScheduled: false,
  };

  try {
    state.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_error) {
    state.reducedMotion = false;
  }

  // ---------- native bridge ----------

  function post(message) {
    try {
      const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pet;
      if (handler) {
        handler.postMessage(message);
      } else if (window.pinkWhaleHost && typeof window.pinkWhaleHost.postMessage === 'function') {
        window.pinkWhaleHost.postMessage(message);
      } else if (window.chrome && window.chrome.webview) {
        window.chrome.webview.postMessage(JSON.stringify(message));
      }
    } catch (_error) {
      // Running in a plain browser has no native bridge; the in-page UI still degrades cleanly.
    }
  }

  function log(message) {
    post({ type: 'log', message: String(message) });
  }

  window.petNative = {
    receive(payload) {
      let message;
      try {
        message = typeof payload === 'string' ? JSON.parse(payload) : payload;
      } catch (error) {
        log('bad host payload: ' + (error && error.message));
        return;
      }
      if (!message || typeof message !== 'object') return;
      try {
        handleHostMessage(message);
      } catch (error) {
        log('handleHostMessage error: ' + (error && error.stack ? error.stack : error));
      }
    },
  };

  try {
    if (window.pinkWhaleHost && typeof window.pinkWhaleHost.onMessage === 'function') {
      window.pinkWhaleHost.onMessage((payload) => {
        window.petNative.receive(payload);
      });
    } else if (window.chrome && window.chrome.webview) {
      window.chrome.webview.addEventListener('message', (event) => {
        window.petNative.receive(event.data);
      });
    }
  } catch (_error) {
    // No WebView2 host (for example the macOS WKWebView build).
  }

  function handleHostMessage(message) {
    switch (message.type) {
      case 'snapshot':
        applySnapshot(message);
        break;
      case 'reply-result':
        handleReplyResult(message);
        break;
      case 'create-session-result':
        handleCreateSessionResult(message);
        break;
      case 'toast':
        showToast(String(message.message || ''), message.tone === 'error');
        break;
      case 'config':
        if (typeof message.reducedMotion === 'boolean') state.reducedMotion = message.reducedMotion;
        break;
      case 'drag-ended':
        // The native tracker saw the mouse button released, even if WebKit
        // stopped delivering pointer events after crossing a display.
        clearPetDrag();
        break;
      default:
        break;
    }
  }

  // ---------- data ----------

  function normalizeSession(raw) {
    const status = raw && typeof raw.status === 'string' && STATUS[raw.status] ? raw.status : 'idle';
    return {
      id: String((raw && raw.id) || ''),
      title: String((raw && raw.title) || '新的会话'),
      status,
      activity: String((raw && raw.activity) || ''),
      waitingKind: raw && raw.waitingKind ? String(raw.waitingKind) : '',
      lastText: String((raw && raw.lastText) || ''),
      errorText: String((raw && raw.errorText) || ''),
      errorCode: String((raw && raw.errorCode) || ''),
      updatedAt: Number(raw && raw.updatedAt) || 0,
      startedAt: Number(raw && raw.startedAt) || 0,
      finishedAt: Number(raw && raw.finishedAt) || 0,
    };
  }

  function findSession(sessionId) {
    return state.sessions.find((session) => session.id === sessionId) || null;
  }

  function setResultBubble(sessionId, now) {
    state.resultBubbles.set(sessionId, { shownAt: now });
  }

  function activeBubbleEntries() {
    return [...state.resultBubbles.entries()]
      .sort((left, right) => left[1].shownAt - right[1].shownAt || left[0].localeCompare(right[0]))
      .map(([id, info]) => ({ session: findSession(id), info }))
      .filter((entry) => Boolean(entry.session));
  }

  function applySnapshot(message) {
    const first = !state.snapshotReceived;
    if (message.project && typeof message.project === 'object') {
      state.project = {
        id: String(message.project.id || ''),
        name: String(message.project.name || ''),
        cwd: String(message.project.cwd || ''),
      };
    }
    const prevMap = new Map(state.sessions.map((session) => [session.id, session]));
    const next = Array.isArray(message.sessions)
      ? message.sessions.map(normalizeSession).filter((session) => session.id)
      : [];
    const nextIds = new Set(next.map((session) => session.id));
    const now = Date.now();
    const flash = { done: [], error: [], waiting: [] };
    let overrideKind = '';

    for (const session of next) {
      const prev = prevMap.get(session.id);
      let freshResult = false;
      let resultKind = null;

      if (prev) {
        const finishedAgain = (session.status === 'done' || session.status === 'error')
          && session.finishedAt
          && session.finishedAt !== prev.finishedAt;
        if (session.status !== prev.status || finishedAgain) {
          if (session.status === 'done' && (prev.status !== 'done' || finishedAgain)) {
            freshResult = true;
            resultKind = 'done';
          } else if (session.status === 'error' && (prev.status !== 'error' || finishedAgain)) {
            freshResult = true;
            resultKind = 'error';
          } else if (session.status === 'waiting' && prev.status !== 'waiting') {
            freshResult = true;
            resultKind = 'waiting';
          }
        }
      } else if (!first && RESULT_STATUSES.has(session.status)) {
        const stamp = session.status === 'waiting' ? session.updatedAt : session.finishedAt;
        if (stamp && now - stamp < FRESH_RESULT_MS) {
          freshResult = true;
          resultKind = session.status;
        }
      }

      if (!freshResult) continue;
      setResultBubble(session.id, now);
      flash[resultKind].push(session.id);
      if (resultKind === 'error') overrideKind = 'error';
      else if (resultKind === 'done' && overrideKind !== 'error') overrideKind = 'success';
    }

    // A session leaving the snapshot should not leave a floating stale result.
    for (const id of [...state.resultBubbles.keys()]) {
      if (!nextIds.has(id)) state.resultBubbles.delete(id);
    }
    if (first) state.resultBubbles.clear();

    state.sessions = next;
    state.snapshotReceived = true;
    state.lastSnapshotAt = now;

    if (state.expandedId && !state.resultBubbles.has(state.expandedId)) {
      state.expandedId = null;
      postTyping(false);
    }

    if (next.some((session) => session.status === 'waiting')) clearOverride();
    else if (overrideKind) setOverride(overrideKind);

    renderSessionTitles();
    renderBubbles();
    updatePet(Boolean(overrideKind));

    requestAnimationFrame(() => {
      for (const id of flash.done) flashBubble(id, 'done');
      for (const id of flash.error) flashBubble(id, 'error');
      for (const id of flash.waiting) flashBubble(id, 'waiting');
      scheduleRegions();
    });
  }

  // ---------- pet state machine ----------

  function clearOverride() {
    state.override = null;
    if (state.overrideTimer) {
      clearTimeout(state.overrideTimer);
      state.overrideTimer = null;
    }
  }

  function setOverride(kind) {
    const duration = kind === 'error' ? 6000 : 5000;
    state.override = { state: kind, until: Date.now() + duration };
    if (state.overrideTimer) clearTimeout(state.overrideTimer);
    state.overrideTimer = setTimeout(() => {
      state.override = null;
      state.overrideTimer = null;
      updatePet(false);
    }, duration);
  }

  function computePetState() {
    const sessions = state.sessions;
    if (sessions.some((session) => session.status === 'waiting')) return 'waiting';
    if (state.override && state.override.until > Date.now()) return state.override.state;
    if (sessions.some((session) => session.status === 'working')) return 'working';
    if (sessions.some((session) => session.status === 'thinking')) return 'thinking';
    return 'idle';
  }

  function updatePet(force) {
    const petState = computePetState();
    const changed = petState !== state.currentPetState;
    state.currentPetState = petState;
    if (!changed && !force) return;

    const visual = PET_STATES[petState] || PET_STATES.idle;
    const extension = state.reducedMotion ? '-still.png' : '.webp';
    const nextSource = 'assets/pet/' + visual.clip + extension;
    if (petImage.getAttribute('src') !== nextSource || force) {
      petImage.setAttribute('src', nextSource);
    }
    petImage.dataset.state = petState;
    petImage.alt = '粉发大肥鱼美少女 · ' + visual.text;
    petImage.classList.toggle('is-dimmed', petState === 'error');
    petStatus.dataset.state = petState;
    petStatusText.textContent = visual.text;

    for (const cls of PET_CLASSES) petImage.classList.remove(cls);
    void petImage.offsetWidth;
    if (!state.reducedMotion) {
      if (petState === 'success') petImage.classList.add('anim-bloop');
      else if (petState === 'error') petImage.classList.add('anim-wobble');
      else if (petState === 'waiting') petImage.classList.add('anim-sway');
      else if (petState === 'working') petImage.classList.add('anim-bob');
      else if (petState === 'thinking') petImage.classList.add('anim-tilt');
    }

    if (changed || force) {
      if (petState === 'success' || petState === 'error' || petState === 'waiting' || petState === 'working' || petState === 'thinking') {
        spawnPetFx(petState);
      }
    }
  }

  function spawnPetFx(kind) {
    if (state.reducedMotion) return;
    const pieces = [];
    const rand = (min, max) => min + Math.random() * (max - min);
    const push = (text, x, y, dx, dy, size, color, dur, delay, rot, spin) => {
      pieces.push({ text, x, y, dx, dy, size, color, dur, delay, rot, spin });
    };

    if (kind === 'success') {
      for (let i = 0; i < 8; i += 1) {
        const hearts = ['♥', '♥', '✦', '♡'];
        push(
          hearts[i % hearts.length],
          rand(111, 316),
          rand(78, 150),
          rand(-34, 34),
          rand(-130, -68),
          rand(13, 23),
          i % 3 === 0 ? '#f29bc2' : '#e96ba3',
          rand(1400, 2100),
          rand(0, 260),
          rand(-18, 18),
          rand(-26, 24),
        );
      }
    } else if (kind === 'error') {
      for (let i = 0; i < 6; i += 1) {
        push(
          i % 2 === 0 ? '!' : '×',
          rand(124, 302),
          rand(61, 106),
          rand(-18, 18),
          rand(-45, -22),
          rand(14, 20),
          i % 2 === 0 ? '#d95a70' : '#e28395',
          rand(850, 1300),
          rand(0, 150),
          rand(-14, 14),
          rand(-20, 20),
        );
      }
    } else if (kind === 'waiting') {
      for (let i = 0; i < 4; i += 1) {
        push(
          '?',
          rand(184, 306),
          rand(58, 101),
          rand(-18, 18),
          rand(-58, -30),
          rand(15, 22),
          '#dfa041',
          rand(1500, 2100),
          i * 170,
          rand(-10, 10),
          rand(-14, 14),
        );
      }
    } else if (kind === 'working') {
      for (let i = 0; i < 5; i += 1) {
        push(
          i % 2 === 0 ? '✦' : '·',
          rand(142, 302),
          rand(61, 120),
          rand(-22, 22),
          rand(-70, -44),
          rand(13, 21),
          i % 2 === 0 ? '#ee7faf' : '#f2a5c7',
          rand(1200, 1700),
          i * 110,
          rand(-12, 12),
          rand(-18, 18),
        );
      }
    }

    for (const piece of pieces) {
      const node = document.createElement('span');
      node.className = 'fx';
      node.textContent = piece.text;
      node.style.setProperty('--x', piece.x + 'px');
      node.style.setProperty('--y', piece.y + 'px');
      node.style.setProperty('--dx', piece.dx + 'px');
      node.style.setProperty('--dy', piece.dy + 'px');
      node.style.setProperty('--size', piece.size + 'px');
      node.style.setProperty('--color', piece.color);
      node.style.setProperty('--dur', piece.dur + 'ms');
      node.style.setProperty('--delay', piece.delay + 'ms');
      node.style.setProperty('--rot', piece.rot + 'deg');
      node.style.setProperty('--spin', piece.spin + 'deg');
      petFx.appendChild(node);
      setTimeout(() => node.remove(), piece.dur + piece.delay + 160);
    }
  }

  // ---------- session titles on the left ----------

  function renderSessionTitles() {
    const sessions = state.sessions.slice(0, MAX_SESSION_TITLES);
    sessionList.hidden = sessions.length === 0;
    const existing = new Map([...sessionRows.querySelectorAll('.thought-bubble')].map((row) => [row.dataset.id, row]));
    const desired = [];

    for (const session of sessions) {
      let row = existing.get(session.id);
      if (!row) {
        row = document.createElement('button');
        row.type = 'button';
        row.className = 'thought-bubble';
        row.dataset.id = session.id;
        row.dataset.hit = 'true';
        row.innerHTML = '<span class="bubble-ornament bubble-ornament-a" aria-hidden="true"></span>'
          + '<span class="bubble-ornament bubble-ornament-b" aria-hidden="true"></span>'
          + '<span class="status-dot"></span><span class="session-title-text"></span>';
        sessionRows.appendChild(row);
      }
      const meta = STATUS[session.status] || STATUS.idle;
      const hasBubble = state.resultBubbles.has(session.id);
      row.dataset.status = session.status;
      row.classList.toggle('has-bubble', hasBubble);
      row.querySelector('.session-title-text').textContent = session.title || '新的会话';
      const activity = session.status === 'working' || session.status === 'thinking'
        ? (session.activity ? ' · ' + session.activity : '')
        : '';
      row.title = meta.label + activity + ' · ' + (session.title || '新的会话') + (hasBubble ? '（点开结果泡泡）' : '（回到 DSH）');
      desired.push(row);
    }

    for (const row of [...sessionRows.children]) {
      if (!desired.includes(row)) row.remove();
    }
    desired.forEach((row, index) => {
      if (sessionRows.children[index] !== row) sessionRows.insertBefore(row, sessionRows.children[index] || null);
    });
    scheduleRegions();
  }

  function openTitle(sessionId) {
    if (!sessionId) return;
    if (state.resultBubbles.has(sessionId)) {
      if (state.expandedId !== sessionId) toggleExpanded(sessionId);
      else {
        const bubble = findBubble(sessionId);
        if (bubble) {
          const textarea = bubble.querySelector('.composer-input');
          if (textarea) textarea.focus({ preventScroll: true });
          bubble.scrollIntoView({ block: 'nearest', behavior: state.reducedMotion ? 'auto' : 'smooth' });
        }
      }
    } else {
      openDsh(sessionId);
    }
  }

  // ---------- result bubbles, above the core dock ----------

  function createBubbleElement(session) {
    const el = document.createElement('article');
    el.className = 'bubble no-tail';
    el.dataset.id = session.id;
    el.dataset.hit = 'true';
    el.innerHTML = [
      '<div class="bubble-head">',
      '  <span class="status-dot"></span>',
      '  <span class="bubble-title"></span>',
      '  <span class="status-label"></span>',
      '  <button class="open-btn" type="button" data-action="open" title="回到 DSH 完整界面" aria-label="回到 DSH 完整界面">' + OPEN_ICON + '</button>',
      '</div>',
      '<div class="activity is-hidden"><span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="activity-text"></span></div>',
      '<div class="bubble-body" role="button" tabindex="0"></div>',
      '<div class="bubble-meta"><span class="bubble-hint"></span><span class="bubble-time"></span></div>',
      '<div class="bubble-extra" data-mode=""></div>',
    ].join('');
    return el;
  }

  function waitingCopy(kind) {
    if (kind === 'approval') return '有一个操作需要你确认，去 DSH 里允许或拒绝。';
    if (kind === 'question') return '她在等你回答一个问题，去 DSH 里回她。';
    if (kind === 'blocked') return '这一轮停下来了，去 DSH 看看怎么继续。';
    return '需要你确认一下，去 DSH 里处理。';
  }

  function waitingTemplate(kind) {
    return '<div class="waiting-panel"><span>' + waitingCopy(kind) + '</span><button class="go-btn" type="button" data-action="go">去处理</button></div>';
  }

  function composerTemplate() {
    return [
      '<div class="composer-wrap">',
      '  <form class="composer" autocomplete="off">',
      '    <textarea class="composer-input" rows="1" maxlength="4000" placeholder="直接回复…" spellcheck="false" aria-label="回复这个会话"></textarea>',
      '    <button class="send-btn" type="submit">发送</button>',
      '  </form>',
      '  <div class="composer-error"></div>',
      '</div>',
    ].join('');
  }

  function bubbleBodyText(session) {
    const meta = STATUS[session.status] || STATUS.idle;
    // On failure, lead with the reason rather than an older assistant reply.
    let text = session.status === 'error'
      ? (session.errorText || session.lastText)
      : session.lastText;
    if (!text) {
      if (session.status === 'waiting') text = session.waitingKind ? waitingCopy(session.waitingKind) : meta.defaultBody;
      else text = meta.defaultBody;
    }
    return text.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function autoGrow(textarea) {
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight || 36, 88) + 'px';
  }

  function updateBubble(el, session) {
    const meta = STATUS[session.status] || STATUS.idle;
    const expanded = state.expandedId === session.id;
    el.dataset.status = session.status;
    el.classList.toggle('is-expanded', expanded);

    el.querySelector('.bubble-title').textContent = session.title || '新的会话';
    el.querySelector('.status-label').textContent = meta.label;

    const activityEl = el.querySelector('.activity');
    const activityTextEl = el.querySelector('.activity-text');
    const activityText = session.status === 'working'
      ? (session.activity || '正在处理…')
      : session.status === 'thinking'
        ? (session.activity || '正在组织思路…')
        : '';
    if (activityText) {
      activityEl.classList.remove('is-hidden');
      activityTextEl.textContent = activityText;
    } else {
      activityEl.classList.add('is-hidden');
      activityTextEl.textContent = '';
    }

    const bodyEl = el.querySelector('.bubble-body');
    const bodyText = bubbleBodyText(session);
    bodyEl.textContent = bodyText;
    const empty = !session.lastText && session.status !== 'error';
    bodyEl.classList.toggle('is-empty', empty);
    bodyEl.classList.toggle('error-text', session.status === 'error');

    const hintEl = el.querySelector('.bubble-hint');
    const timeEl = el.querySelector('.bubble-time');
    if (expanded) {
      hintEl.textContent = session.status === 'waiting' ? '去 DSH 处理这一步' : 'Enter 发送 · Shift+Enter 换行';
      timeEl.textContent = '展开中 · 点扫帚收起';
    } else {
      hintEl.textContent = meta.hint;
      timeEl.textContent = '点扫帚收起';
    }

    const extra = el.querySelector('.bubble-extra');
    const mode = session.status === 'waiting' ? 'waiting' : 'composer';
    if (extra.dataset.mode !== mode) {
      extra.dataset.mode = mode;
      extra.innerHTML = mode === 'waiting' ? waitingTemplate(session.waitingKind) : composerTemplate();
      if (mode === 'composer') {
        const textarea = extra.querySelector('.composer-input');
        textarea.value = state.drafts.get(session.id) || '';
        autoGrow(textarea);
      }
    } else if (mode === 'waiting') {
      const copy = extra.querySelector('.waiting-panel > span');
      if (copy) copy.textContent = waitingCopy(session.waitingKind);
    }

    const sending = state.sending.has(session.id);
    el.classList.toggle('is-sending', sending);
    const textarea = extra.querySelector('.composer-input');
    if (textarea) {
      textarea.readOnly = sending;
      textarea.placeholder = session.status === 'working' || session.status === 'thinking'
        ? '她在忙，留言会排队发送…'
        : '直接回复…';
    }
    const sendButton = extra.querySelector('.send-btn');
    if (sendButton) {
      sendButton.disabled = sending;
      sendButton.textContent = sending ? '发送中' : '发送';
    }
    const errorEl = extra.querySelector('.composer-error');
    if (errorEl) errorEl.textContent = state.errors.get(session.id) || '';
  }

  // ---------- compose a new conversation in the current project ----------

  function projectDisplayName(project) {
    const name = project && project.name ? String(project.name).trim() : '';
    return name || '当前项目';
  }

  function composeBubbleElement() {
    let el = bubblesInner.querySelector('.compose-bubble');
    if (el) return el;
    el = document.createElement('article');
    el.className = 'bubble compose-bubble';
    el.dataset.hit = 'true';
    el.innerHTML = [
      '<div class="bubble-head">',
      '  <span class="status-dot"></span>',
      '  <span class="bubble-title">新对话</span>',
      '  <span class="status-label">当前项目</span>',
      '  <button class="open-btn" type="button" data-action="cancel-compose" title="取消新对话" aria-label="取消新对话">×</button>',
      '</div>',
      '<div class="compose-copy"></div>',
      '<div class="composer-wrap">',
      '  <form class="composer" autocomplete="off">',
      '    <textarea class="composer-input compose-input" rows="1" maxlength="4000" placeholder="输入第一句话…" spellcheck="false" aria-label="新对话的第一句话"></textarea>',
      '    <button class="send-btn compose-send" type="submit">发送</button>',
      '  </form>',
      '  <div class="composer-error"></div>',
      '</div>',
    ].join('');
    return el;
  }

  function updateComposeBubble(el) {
    if (!state.compose) return;
    const compose = state.compose;
    const name = projectDisplayName(compose.project);
    el.querySelector('.compose-copy').textContent = '在「' + name + '」里新开一个对话。第一句发出去后，会话会出现在左侧标题里。';
    const input = el.querySelector('.compose-input');
    if (input) {
      if (document.activeElement !== input && input.value !== compose.draft) input.value = compose.draft;
      input.readOnly = compose.sending;
      input.placeholder = '在「' + name + '」里说第一句话…';
    }
    const send = el.querySelector('.compose-send');
    if (send) {
      send.disabled = compose.sending;
      send.textContent = compose.sending ? '发送中' : '发送';
    }
    const cancel = el.querySelector('[data-action="cancel-compose"]');
    if (cancel) cancel.disabled = compose.sending;
    const errorEl = el.querySelector('.composer-error');
    if (errorEl) errorEl.textContent = compose.error || '';
  }

  function revealCompose() {
    const el = bubblesInner.querySelector('.compose-bubble');
    if (!el) return;
    const input = el.querySelector('.compose-input');
    if (input) {
      autoGrow(input);
      input.focus({ preventScroll: true });
    }
    el.scrollIntoView({ block: 'nearest', behavior: state.reducedMotion ? 'auto' : 'smooth' });
  }

  function startCompose() {
    if (state.compose) {
      renderBubbles();
      requestAnimationFrame(revealCompose);
      return;
    }
    state.compose = {
      requestId: makeRequestId(),
      project: { ...state.project },
      draft: '',
      sending: false,
      error: '',
    };
    renderBubbles();
    requestAnimationFrame(revealCompose);
  }

  function cancelCompose() {
    if (!state.compose || state.compose.sending) return;
    if (state.composeTimer) {
      clearTimeout(state.composeTimer);
      state.composeTimer = null;
    }
    const active = document.activeElement;
    if (active && active.classList && active.classList.contains('compose-input')) active.blur();
    postTyping(false);
    state.compose = null;
    renderBubbles();
  }

  function sendCompose(rawText) {
    const text = String(rawText || '').trim();
    if (!state.compose || state.compose.sending || !text) return;
    state.compose.draft = text;
    state.compose.error = '';
    state.compose.sending = true;
    renderBubbles();

    const requestId = state.compose.requestId;
    const project = state.compose.project || {};
    post({
      type: 'create-session',
      requestId,
      text,
      workspaceId: project.id || '',
      cwd: project.cwd || '',
    });

    if (state.composeTimer) clearTimeout(state.composeTimer);
    state.composeTimer = setTimeout(() => {
      state.composeTimer = null;
      if (state.compose && state.compose.requestId === requestId && state.compose.sending) {
        state.compose.sending = false;
        state.compose.error = '创建超时了，请检查 DSH 是否还在运行。';
        renderBubbles();
      }
    }, 30000);
  }

  function handleCreateSessionResult(message) {
    const requestId = String(message.requestId || '');
    const sessionId = String(message.sessionId || '');
    if (state.compose && state.compose.requestId === requestId) {
      if (state.composeTimer) {
        clearTimeout(state.composeTimer);
        state.composeTimer = null;
      }
      state.compose.sending = false;
      if (sessionId) {
        state.compose = null;
        postTyping(false);
        renderBubbles();
        post({ type: 'request-snapshot' });
        showToast(message.ok ? '新对话已创建，等结果吧～' : String(message.error || '新对话已创建，但第一句话没发出去。'), !message.ok);
      } else {
        state.compose.error = String(message.error || '没有创建成功，请稍后再试。');
        renderBubbles();
        requestAnimationFrame(() => {
          const el = bubblesInner.querySelector('.compose-bubble');
          if (el) {
            const input = el.querySelector('.compose-input');
            if (input) input.focus({ preventScroll: true });
          }
        });
        showToast('没有创建新对话：' + state.compose.error, true);
      }
    } else if (sessionId) {
      // A late response after timeout/cancel: refresh titles without touching newer UI state.
      post({ type: 'request-snapshot' });
      if (message.ok) showToast('新对话已创建，等结果吧～');
    }
  }

  function renderBubbles() {
    const entries = activeBubbleEntries();
    const activeIds = new Set(entries.map((entry) => entry.session.id));
    if (state.expandedId && !activeIds.has(state.expandedId)) {
      state.expandedId = null;
    }

    const existing = new Map([...bubblesInner.querySelectorAll('.bubble[data-id]')].map((el) => [el.dataset.id, el]));
    const desired = [];
    for (const { session } of entries) {
      let el = existing.get(session.id);
      if (!el) el = createBubbleElement(session);
      updateBubble(el, session);
      desired.push(el);
    }
    if (state.compose) {
      const composeEl = composeBubbleElement();
      updateComposeBubble(composeEl);
      desired.push(composeEl);
    }
    for (const child of [...bubblesInner.children]) {
      if (!desired.includes(child)) child.remove();
    }
    desired.forEach((node, index) => {
      if (bubblesInner.children[index] !== node) bubblesInner.insertBefore(node, bubblesInner.children[index] || null);
    });
    desired.forEach((node, index) => {
      node.classList.toggle('no-tail', index !== desired.length - 1);
    });

    const has = desired.length > 0;
    resultZone.hidden = !has;
    resultZone.classList.toggle('has-results', has);
    dismissBubblesBtn.disabled = !(entries.length > 0 || (state.compose && !state.compose.sending));
    scheduleWindowSize();
    scheduleRegions();
  }

  function flashBubble(sessionId, kind) {
    const el = findBubble(sessionId);
    if (!el) return;
    for (const cls of FLASH_CLASSES) el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(kind === 'done' ? 'flash-done' : kind === 'error' ? 'flash-error' : 'flash-waiting');
    setTimeout(() => el.classList.remove('flash-done', 'flash-error', 'flash-waiting'), 1000);
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(value);
    return String(value).replace(/["\\]/g, '\\$&');
  }

  function findBubble(sessionId) {
    return [...bubblesInner.querySelectorAll('.bubble')].find((el) => el.dataset.id === sessionId) || null;
  }

  function toggleExpanded(sessionId) {
    if (!sessionId || !state.resultBubbles.has(sessionId)) return;
    const next = state.expandedId === sessionId ? null : sessionId;
    state.expandedId = next;

    if (!next) {
      const active = document.activeElement;
      if (active && active.classList && active.classList.contains('composer-input')) active.blur();
      postTyping(false);
    }

    renderBubbles();
    requestAnimationFrame(() => {
      const el = findBubble(sessionId);
      if (!el) return;
      if (next) {
        const textarea = el.querySelector('.composer-input');
        if (textarea) {
          autoGrow(textarea);
          textarea.focus({ preventScroll: true });
          const length = textarea.value.length;
          textarea.setSelectionRange(length, length);
        }
        el.scrollIntoView({ block: 'nearest', behavior: state.reducedMotion ? 'auto' : 'smooth' });
      }
      scheduleWindowSize();
      scheduleRegions();
    });
  }

  function dismissAllBubbles() {
    if (state.compose && state.compose.sending) return;
    if (state.resultBubbles.size === 0 && !state.compose) return;
    const active = document.activeElement;
    if (active && active.classList && (active.classList.contains('composer-input') || active.classList.contains('compose-input'))) {
      active.blur();
    }
    if (state.expandedId || state.compose) postTyping(false);
    state.expandedId = null;
    state.resultBubbles.clear();
    if (state.composeTimer) {
      clearTimeout(state.composeTimer);
      state.composeTimer = null;
    }
    state.compose = null;
    renderBubbles();
    renderSessionTitles();
  }

  // ---------- replies ----------

  function makeRequestId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'pet-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  function sendReply(sessionId, rawText) {
    const text = String(rawText || '').trim();
    if (!sessionId || !text || state.sending.has(sessionId)) return;
    const session = findSession(sessionId);
    if (!session || session.status === 'waiting') return;

    const requestId = makeRequestId();
    state.sending.set(sessionId, requestId);
    state.errors.delete(sessionId);
    state.drafts.set(sessionId, text);
    renderBubbles();

    const timer = setTimeout(() => {
      if (state.sending.get(sessionId) === requestId) {
        state.sending.delete(sessionId);
        state.errors.set(sessionId, '发送超时了，检查一下 DSH 是否还在运行。');
        state.replyTimers.delete(requestId);
        renderBubbles();
        showToast('发送超时了', true);
      }
    }, REPLY_TIMEOUT_MS);
    state.replyTimers.set(requestId, timer);
    post({ type: 'reply', requestId, sessionId, text });
  }

  function handleReplyResult(message) {
    const sessionId = String(message.sessionId || '');
    const requestId = String(message.requestId || '');
    if (!sessionId || state.sending.get(sessionId) !== requestId) return;
    const timer = state.replyTimers.get(requestId);
    if (timer) clearTimeout(timer);
    state.replyTimers.delete(requestId);
    state.sending.delete(sessionId);

    if (message.ok) {
      state.drafts.delete(sessionId);
      state.errors.delete(sessionId);
      state.resultBubbles.delete(sessionId);
      if (state.expandedId === sessionId) {
        state.expandedId = null;
        postTyping(false);
      }
      const now = Date.now();
      state.sessions = state.sessions.map((session) => {
        if (session.id !== sessionId) return session;
        return {
          ...session,
          status: 'thinking',
          activity: '',
          updatedAt: now,
          finishedAt: 0,
        };
      });
      clearOverride();
      renderSessionTitles();
      renderBubbles();
      updatePet(false);
      showToast('已经送到 DSH 啦，等她回复～');
    } else {
      const errorText = String(message.error || '没有发送成功，请稍后再试。');
      state.errors.set(sessionId, errorText);
      renderBubbles();
      const el = findBubble(sessionId);
      if (el) {
        const textarea = el.querySelector('.composer-input');
        if (textarea && state.expandedId === sessionId) textarea.focus({ preventScroll: true });
        el.classList.remove('flash-error');
        void el.offsetWidth;
        el.classList.add('flash-error');
        setTimeout(() => el.classList.remove('flash-error'), 800);
      }
      showToast('没有发出去：' + errorText, true);
      scheduleRegions();
    }
  }

  function postTyping(value) {
    post({ type: 'typing', value: Boolean(value) });
  }

  // ---------- open DSH / toast ----------

  function openDsh(sessionId) {
    post({ type: 'open-dsh', sessionId: sessionId || null });
  }

  function showToast(message, isError) {
    if (!message) return;
    toastEl.textContent = message;
    toastEl.classList.toggle('is-error', Boolean(isError));
    toastEl.classList.add('is-visible');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
      state.toastTimer = null;
    }, 3000);
  }

  // ---------- window sizing for transient bubbles ----------

  function measureContentHeight() {
    const has = bubblesInner.children.length > 0;
    if (!has) return Math.ceil(core.offsetHeight);
    const style = window.getComputedStyle(resultZone);
    const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    // Keep the helper compact even if several sessions finish together;
    // anything beyond this height stays scrollable inside the result zone.
    const content = bubblesInner.getBoundingClientRect().height;
    if (content <= 0) return Math.ceil(core.offsetHeight);
    return Math.ceil(core.offsetHeight + Math.min(content, MAX_RESULT_ZONE_HEIGHT) + padding + 6);
  }

  function scheduleWindowSize() {
    if (state.windowSizeScheduled) return;
    state.windowSizeScheduled = true;
    requestAnimationFrame(() => {
      state.windowSizeScheduled = false;
      const desired = measureContentHeight();
      if (desired !== state.lastRequestedHeight) {
        state.lastRequestedHeight = desired;
        post({ type: 'resize', height: desired });
      }
      scheduleRegions();
    });
  }

  // ---------- regions for native click-through ----------

  function scheduleRegions() {
    if (state.regionsScheduled) return;
    state.regionsScheduled = true;
    requestAnimationFrame(() => {
      state.regionsScheduled = false;
      sendRegions();
    });
  }

  function sendRegions() {
    const rects = [];
    for (const el of document.querySelectorAll('[data-hit="true"]')) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 1 && rect.height > 1) {
        rects.push({ x: rect.left, y: rect.top, w: rect.width, h: rect.height });
      }
    }
    const petRect = petHit.getBoundingClientRect();
    post({
      type: 'regions',
      rects,
      pet: { x: petRect.left, y: petRect.top, w: petRect.width, h: petRect.height },
    });
  }

  // ---------- window drag (pointer capture in the page, window move in native) ----------

  const petDrag = { pointerId: null };

  function clearPetDrag() {
    const pointerId = petDrag.pointerId;
    petDrag.pointerId = null;
    document.body.classList.remove('pet-dragging');
    if (pointerId !== null) {
      try {
        if (petHit.hasPointerCapture(pointerId)) petHit.releasePointerCapture(pointerId);
      } catch (_error) {
        // Capture may already be gone after crossing a display boundary.
      }
    }
  }

  function endPetDrag() {
    if (petDrag.pointerId === null) return;
    clearPetDrag();
    post({ type: 'drag-end' });
  }

  function bindPetDrag() {
    petHit.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (petDrag.pointerId !== null) return;
      petDrag.pointerId = event.pointerId;
      document.body.classList.add('pet-dragging');
      try {
        petHit.setPointerCapture(event.pointerId);
      } catch (_error) {
        // Window-level fallbacks below still close the drag cleanly.
      }
      post({ type: 'drag-start' });
      event.preventDefault();
    });

    petHit.addEventListener('pointermove', (event) => {
      if (petDrag.pointerId !== event.pointerId) return;
      event.preventDefault();
    });

    const finish = (event) => {
      if (petDrag.pointerId !== event.pointerId) return;
      endPetDrag();
    };
    petHit.addEventListener('pointerup', finish);
    petHit.addEventListener('pointercancel', finish);
  }

  // ---------- events ----------

  function bindEvents() {
    bindPetDrag();

    bubblesInner.addEventListener('click', (event) => {
      const actionEl = event.target.closest('[data-action]');
      if (actionEl) {
        const action = actionEl.dataset.action;
        const bubble = actionEl.closest('.bubble');
        const sessionId = bubble && bubble.dataset.id;
        if (action === 'open' || action === 'go') {
          event.preventDefault();
          event.stopPropagation();
          openDsh(sessionId || null);
          return;
        }
        if (action === 'cancel-compose') {
          event.preventDefault();
          event.stopPropagation();
          cancelCompose();
          return;
        }
      }
      const body = event.target.closest('.bubble-body');
      if (body) {
        const bubble = body.closest('.bubble');
        if (bubble && bubble.dataset.id) toggleExpanded(bubble.dataset.id);
      }
    });

    bubblesInner.addEventListener('submit', (event) => {
      const form = event.target.closest('.composer');
      if (!form) return;
      event.preventDefault();
      if (form.closest('.compose-bubble')) {
        const input = form.querySelector('.compose-input');
        if (!input) return;
        const text = input.value.trim();
        if (!text) {
          input.focus();
          return;
        }
        sendCompose(text);
        return;
      }
      const bubble = form.closest('.bubble');
      if (!bubble || !bubble.dataset.id) return;
      const textarea = form.querySelector('.composer-input');
      if (!textarea) return;
      const text = textarea.value.trim();
      if (!text) {
        textarea.focus();
        return;
      }
      sendReply(bubble.dataset.id, text);
    });

    bubblesInner.addEventListener('keydown', (event) => {
      const textarea = event.target.closest('.composer-input');
      if (textarea) {
        if (event.key === 'Escape') {
          event.preventDefault();
          if (textarea.closest('.compose-bubble')) {
            cancelCompose();
            return;
          }
          const bubble = textarea.closest('.bubble');
          if (bubble && bubble.dataset.id) toggleExpanded(bubble.dataset.id);
          return;
        }
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          const form = textarea.closest('.composer');
          if (form) form.requestSubmit();
        }
        return;
      }
      const body = event.target.closest('.bubble-body');
      if (body && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        const bubble = body.closest('.bubble');
        if (bubble && bubble.dataset.id) toggleExpanded(bubble.dataset.id);
      }
    });

    bubblesInner.addEventListener('input', (event) => {
      const textarea = event.target.closest('.composer-input');
      if (!textarea) return;
      if (textarea.closest('.compose-bubble')) {
        if (state.compose) {
          state.compose.draft = textarea.value;
          if (state.compose.error) {
            state.compose.error = '';
            const errorEl = textarea.closest('.compose-bubble').querySelector('.composer-error');
            if (errorEl) errorEl.textContent = '';
          }
        }
        autoGrow(textarea);
        scheduleWindowSize();
        scheduleRegions();
        return;
      }
      const bubble = textarea.closest('.bubble');
      if (!bubble || !bubble.dataset.id) return;
      state.drafts.set(bubble.dataset.id, textarea.value);
      if (state.errors.has(bubble.dataset.id)) {
        state.errors.delete(bubble.dataset.id);
        const errorEl = bubble.querySelector('.composer-error');
        if (errorEl) errorEl.textContent = '';
      }
      autoGrow(textarea);
      scheduleWindowSize();
      scheduleRegions();
    });

    bubblesInner.addEventListener('focusin', (event) => {
      if (event.target.closest('.composer-input')) postTyping(true);
    });

    bubblesInner.addEventListener('focusout', (event) => {
      if (event.target.closest('.composer-input')) postTyping(false);
    });

    sessionRows.addEventListener('click', (event) => {
      const row = event.target.closest('.thought-bubble');
      if (row && row.dataset.id) openTitle(row.dataset.id);
    });

    openDshTop.addEventListener('click', () => openDsh(null));
    newChatBtn.addEventListener('click', startCompose);
    dismissBubblesBtn.addEventListener('click', dismissAllBubbles);
    closePetBtn.addEventListener('click', () => {
      closePetBtn.disabled = true;
      post({ type: 'quit-pet' });
    });

    window.addEventListener('resize', scheduleRegions);

    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => {
        scheduleWindowSize();
        scheduleRegions();
      });
      observer.observe(bubblesInner);
    }

    try {
      const media = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', (event) => {
          state.reducedMotion = event.matches;
          state.currentPetState = null;
          updatePet(true);
        });
      }
    } catch (_error) {
      // Older engines without MediaQueryList events keep the startup preference.
    }
  }

  function preloadClips() {
    for (const stateKey of Object.keys(PET_STATES)) {
      const clip = PET_STATES[stateKey].clip;
      const image = new Image();
      image.src = 'assets/pet/' + clip + '.webp';
      if (state.reducedMotion) {
        const still = new Image();
        still.src = 'assets/pet/' + clip + '-still.png';
      }
    }
  }

  function init() {
    bindEvents();
    preloadClips();
    renderSessionTitles();
    renderBubbles();
    updatePet(true);
    post({ type: 'ready' });
    scheduleWindowSize();
    scheduleRegions();
    // Ask once more in case the native side attached its ready listener while the page was booting.
    setTimeout(() => post({ type: 'request-snapshot' }), 220);
  }

  window.addEventListener('error', (event) => {
    log('window error: ' + (event.message || event.error));
  });
  window.addEventListener('unhandledrejection', (event) => {
    log('unhandled rejection: ' + (event.reason && event.reason.stack ? event.reason.stack : event.reason));
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
