/* What the desktop shell knows of a page that holds unsaved work
   (desktop/src-tauri/src/page_hold.rs). The page says it with `page_hold` once
   it listens for `page-leave`; quitting or closing the window then comes back
   as that event, and `page_leave` does it when the person leaves after all.
   Outside the shell, and in shells older than this (no __DIAZO_PAGE_HOLD__),
   nothing is listened for or sent. */

export const PAGE_LEAVE_EVENT = 'page-leave'

type HoldBridge = {
  __DIAZO_PAGE_HOLD__?: boolean
  __TAURI__?: {
    core?: { invoke?: (command: string, args: object) => Promise<unknown> }
    event?: { listen?: (name: string, handler: (event: { payload: unknown }) => void) => Promise<unknown> }
  }
}

const bridge = globalThis as HoldBridge

let held = false
/* one message at a time, so the shell hears them in order; it starts once the
   page listens, and a shell is never held by a page that cannot be asked */
let told: Promise<unknown> | undefined

function tell() {
  told = told?.then(() => bridge.__TAURI__?.core?.invoke?.('page_hold', { held })).catch(console.error)
}

/** Whether the page holds something, for the shell. */
export function tellShellHeld(now: boolean) {
  held = now
  tell()
}

/** Ask with `leavePage` before the shell quits, closes the window or restarts
 *  into an update from its own dialog. */
export function askBeforeShellLeaves(leavePage: (go: () => Promise<unknown>) => void) {
  const { core, event } = (bridge.__DIAZO_PAGE_HOLD__ === true && bridge.__TAURI__) || {}
  if (!core?.invoke || !event?.listen) return
  const { invoke } = core
  event
    .listen(PAGE_LEAVE_EVENT, ({ payload: way }) => {
      /* the shell waits a few seconds for this, then takes the page for frozen */
      tell()
      leavePage(() => {
        const left = invoke('page_leave', { way })
        left.catch(console.error)
        return left
      })
    })
    .then(() => {
      told = Promise.resolve()
      if (held) tell()
    })
    .catch(console.error)
}
