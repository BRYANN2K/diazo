import { frameCsp } from './frameRuntime'

/**
 * A frame's page for a picture of it. Its scripts run, since many a page draws
 * with them what one looks at (a background, a chart), and under the policy it
 * has on the canvas (frameCsp). It never takes the keyboard, which is in the
 * app; and unless it `plays`, what it redraws at every frame stops once it had
 * the time to draw itself: a few of these may be on screen, over the canvas
 * where the real one plays.
 */
export function stillPage(html: string, { plays = false }: { plays?: boolean } = {}): string {
  const policy = `<meta http-equiv="Content-Security-Policy" content="${frameCsp(globalThis.location?.origin ?? '')}">`
  /* straight after the doctype: before anything of the page's own, and a page
     without one keeps the look it has without */
  const [doctype = ''] = /^\s*<!doctype[^>]*>/i.exec(html) ?? []
  return doctype + policy + NO_FOCUS + (plays ? '' : HOLDS_STILL) + html.slice(doctype.length)
}

const NO_FOCUS = '<script>HTMLElement.prototype.focus=function(){}</script>'

/** How long a page goes on drawing once it is loaded, fonts included. */
const DRAWS_FOR_MS = 1500

const HOLDS_STILL = `<script>(function(){var end=Infinity,next=requestAnimationFrame.bind(window);window.requestAnimationFrame=function(draw){return performance.now()<end?next(draw):0};addEventListener('load',function(){document.fonts.ready.then(function(){end=performance.now()+${DRAWS_FOR_MS}})})})()</script>`
