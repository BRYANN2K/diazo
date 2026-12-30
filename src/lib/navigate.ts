import { tellShellHeld } from './desktopHold'

/** What leaves the page. A promise that fails says that the page is still there. */
type Leave = () => unknown

/** Asked before one leaves a canvas. True when it holds the move, and calls `go`
 *  later if the person still wants it. */
export type LeaveGuard = (go: () => void) => boolean

let guard: LeaveGuard | null = null
/* the last place the app was, to stand there again while the guard asks */
let here = location.href

export function setLeaveGuard(next: LeaveGuard | null) {
  guard = next
}

/** Set while a page holds work that is not saved: every way out of it asks, where
 *  the guard of a canvas lets one go from page to page of that canvas. */
let hold: { ask: (go: Leave) => void; onPop: (event: PopStateEvent) => void } | null = null

const canvasOf = (href: string) => new URL(href, location.origin).pathname.match(/^\/c\/([^/]+)/)?.[1]

function go(path: string) {
  history.pushState(null, '', path)
  here = location.href
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/** the SPA's one way to move: push the path and let App's popstate listener re-render */
export function navigate(path: string) {
  leavePage(() => {
    if (canvasOf(path) !== canvasOf(location.href) && guard?.(() => go(path))) return
    go(path)
  })
}

/** Do something that takes the person away from the page: at once, or, when
 *  the page holds unsaved work, once they have said so. */
export function leavePage(leave: Leave) {
  if (hold) hold.ask(leave)
  else leave()
}

/** The part of the Navigation API used here. Browsers older than 2026 may not
 *  have it, and TypeScript 5 does not type it. */
interface Traversals {
  currentEntry: { key: string } | null
  traverseTo(key: string): Record<'committed' | 'finished', Promise<unknown>>
}

/**
 * Hold the page: until the returned function is called, every way out asks
 * first. `ask` gets what the person was doing, to call if they leave after all.
 * A reload and a closed tab get the browser's own question; the desktop app
 * asks the page before it quits or closes its window.
 */
export function holdPage(ask: (go: Leave) => void): () => void {
  const traversals = (window as { navigation?: Traversals }).navigation
  const place = () => traversals?.currentEntry?.key ?? location.href
  const home = place()

  let over = false
  function take() {
    hold = held
    window.addEventListener('beforeunload', onUnload)
    tellShellHeld(true)
  }
  function release() {
    if (hold !== held) return
    hold = null
    window.removeEventListener('beforeunload', onUnload)
    tellShellHeld(false)
  }
  function askToLeave(leave: Leave) {
    ask(() => {
      release()
      /* an update that could not be installed: the page is still there, and so is the work */
      Promise.resolve(leave()).catch(() => {
        if (!over) take()
      })
    })
  }
  function traverse(to: string, delta: number) {
    if (!traversals) return history.go(delta)
    const { committed, finished } = traversals.traverseTo(to)
    /* another press of the button can overtake this one: its own popstate follows */
    for (const step of [committed, finished]) step.catch(() => {})
  }
  /* The browser has already moved when it says so. Go back to the page's own
     entry before App hears of it, which leaves the history as it was. Without
     the Navigation API nothing tells back from forward: it is taken for back. */
  function onPop(event: PopStateEvent) {
    event.stopImmediatePropagation()
    const there = place()
    if (there === home) return
    traverse(home, 1)
    askToLeave(() => traverse(there, -1))
  }
  function onUnload(event: BeforeUnloadEvent) {
    event.preventDefault()
  }

  const held = { ask: askToLeave, onPop }
  take()
  return () => {
    over = true
    release()
  }
}

function onPopState(e: PopStateEvent) {
  if (hold) return hold.onPop(e)
  const target = location.href
  if (canvasOf(target) === canvasOf(here) || !guard?.(() => go(target))) {
    here = target
    return
  }
  e.stopImmediatePropagation()
  history.pushState(null, '', here)
}

/* Back and Forward have moved already when they are heard: the first to hear them
   goes back where it was, and nobody else knows. Pages listen on the same window,
   so this one is the first by being here before them. */
window.addEventListener('popstate', onPopState, true)
