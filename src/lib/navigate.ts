/** Asked before one leaves a canvas. True when it holds the move, and calls `go`
 *  later if the person still wants it. */
export type LeaveGuard = (go: () => void) => boolean

let guard: LeaveGuard | null = null
/* the last place the app was, to stand there again while the guard asks */
let here = location.href

export function setLeaveGuard(next: LeaveGuard | null) {
  guard = next
}

const canvasOf = (href: string) => new URL(href, location.origin).pathname.match(/^\/c\/([^/]+)/)?.[1]

function go(path: string) {
  history.pushState(null, '', path)
  here = location.href
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/** the SPA's one way to move: push the path and let App's popstate listener re-render */
export function navigate(path: string) {
  if (canvasOf(path) !== canvasOf(location.href) && guard?.(() => go(path))) return
  go(path)
}

/* Back and Forward have moved already when they are heard: the first to hear them
   goes back where it was, and nobody else knows. Pages listen on the same window,
   so this one is the first by being here before them. */
window.addEventListener(
  'popstate',
  (e) => {
    const target = location.href
    if (canvasOf(target) === canvasOf(here) || !guard?.(() => go(target))) {
      here = target
      return
    }
    e.stopImmediatePropagation()
    history.pushState(null, '', here)
  },
  true,
)
