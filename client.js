/**
 * Browser half of the pet bundle: receive the session chosen in the floating
 * pet and hand it to the Workspace UI's own navigation method.
 */
window.__ModuleLoader__.load({
  id: '@local/pink-whale-pet',
  factory() {
    const OPEN_SESSION_ROUTE = 'api/pink-whale-pet.open-session'

    return {
      inject: ['uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => {
          const lifetime = new AbortController()
          let lastRequestId = ''
          let lastResult = { ok: true, error: '' }

          const sleep = (ms) => new Promise((resolve) => {
            if (lifetime.signal.aborted) {
              resolve()
              return
            }
            const finish = () => {
              clearTimeout(timer)
              lifetime.signal.removeEventListener('abort', finish)
              resolve()
            }
            const timer = setTimeout(finish, ms)
            lifetime.signal.addEventListener('abort', finish, { once: true })
          })

          const acknowledge = async (target, result) => {
            try {
              await fetch(OPEN_SESSION_ROUTE, {
                method: 'POST',
                cache: 'no-store',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  requestId: target.requestId,
                  ok: result.ok,
                  error: result.error,
                }),
              })
            } catch (_error) {
              // The Host keeps the target briefly, so the next poll can retry.
            }
          }

          const follow = async () => {
            while (!lifetime.signal.aborted) {
              let target
              try {
                const response = await fetch(OPEN_SESSION_ROUTE, {
                  cache: 'no-store',
                  signal: lifetime.signal,
                })
                if (!response.ok) throw new Error(`HTTP ${response.status}`)
                target = await response.json()
              } catch (_error) {
                if (lifetime.signal.aborted) return
                await sleep(1_000)
                continue
              }
              if (
                !target
                || typeof target.requestId !== 'string'
                || !target.requestId
                || typeof target.sessionId !== 'string'
                || !target.sessionId
              ) {
                continue
              }
              const repeated = target.requestId === lastRequestId
              if (!repeated) {
                lastRequestId = target.requestId
                try {
                  ctx.uiWorkspace.openSession(target.sessionId)
                  lastResult = { ok: true, error: '' }
                } catch (error) {
                  lastResult = {
                    ok: false,
                    error: error instanceof Error ? error.message : String(error),
                  }
                  console.error(
                    '[pink-whale-pet] could not open session',
                    target.sessionId,
                    lastResult.error,
                  )
                }
              }
              await acknowledge(target, lastResult)
              // If the acknowledgement was lost, wait briefly before retrying it
              // instead of spinning on an immediately repeated pending target.
              if (repeated) await sleep(150)
            }
          }

          void follow()
          return () => lifetime.abort()
        }, 'pink-whale-pet: session navigation')
      },
    }
  },
})
