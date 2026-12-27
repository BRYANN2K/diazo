import { tellShellHeld } from './desktopHold'

/** What leaves the page. A promise that fails says that the page is still there. */
type Leave = () => unknown

/** Set while a page holds work that is not saved. */
let guard: { ask: (go: Leave) => void; onPop: (event: PopStateEvent) => void } | null = null

/* The guard has to hear of the back button before App, which listens too. Chrome
   calls the listeners of `popstate` in the order they came, a capturing one
   included, so this one is there from the start. */
if (typeof window !== 'undefined') window.addEventListener('popstate', (event) => guard?.onPop(event))

/** the SPA's one way to move: push the path and let App's popstate listener re-render */
export function navigate(path: string) {
  leavePage(() => {
    history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
}

/** Do something that takes the person away from the page: at once, or, when
 *  the page holds unsaved work, once they have said so. */
export function leavePage(go: Leave) {
  if (guard) guard.ask(go)
  else go()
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
    guard = held
    window.addEventListener('beforeunload', onUnload)
    tellShellHeld(true)
  }
  function release() {
    if (guard !== held) return
    guard = null
    window.removeEventListener('beforeunload', onUnload)
    tellShellHeld(false)
  }
  function hold(go: Leave) {
    ask(() => {
      release()
      /* an update that could not be installed: the page is still there, and so is the work */
      Promise.resolve(go()).catch(() => {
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
    hold(() => traverse(there, -1))
  }
  function onUnload(event: BeforeUnloadEvent) {
    event.preventDefault()
  }

  const held = { ask: hold, onPop }
  take()
  return () => {
    over = true
    release()
  }
}
