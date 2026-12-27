/**
 * What the trial of a frame's sliders (server/sliderTrial.ts) runs inside the frame's page:
 * a value is shown as a hand shows it in the editor (src/lib/frameTuneRuntime.ts), the
 * variable then `doop:tune`, the page draws once, and the collectors of the checks measure.
 *
 * Source strings, as in shared/frameChecksCollect.ts: self-contained ES5.
 */
import { LAYOUT_PROBLEMS_SOURCE, VIEWPORT_CHECKS_SOURCE } from './frameChecksCollect.ts'
import type { LayoutSnapshot, ViewportSnapshot } from './frameChecks.ts'

/** What one value gives: on a phone both, at the size of the frame the layout alone. */
export interface TrialSnapshot {
  screen: ViewportSnapshot | null
  layout: LayoutSnapshot
}

const TRIAL_SOURCE = `function doopSliderTrial(saved) {
  ${VIEWPORT_CHECKS_SOURCE}
  ${LAYOUT_PROBLEMS_SOURCE}
  var sheet = new CSSStyleSheet()
  sheet.replaceSync(':root{}')
  var shown = {}
  function textOf(values, name) { return name in values ? values[name] : saved[name] }
  function show(values) {
    var before = shown
    var style = sheet.cssRules[0].style
    shown = values
    for (var old in before) if (!(old in values)) style.removeProperty(old)
    for (var name in values) style.setProperty(name, values[name])
    if (document.adoptedStyleSheets.indexOf(sheet) === -1)
      document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet)
    for (var told in saved) {
      if (textOf(before, told) === textOf(values, told)) continue
      document.dispatchEvent(new CustomEvent('doop:tune', { detail: { name: told, value: textOf(values, told) } }))
    }
  }
  function drawn() {
    return new Promise(function (resolve) { requestAnimationFrame(function () { setTimeout(resolve, 0) }) })
  }
  /* what moves by itself stands still, at the same moment for each value */
  function settle() {
    var list = document.getAnimations ? document.getAnimations() : []
    for (var i = 0; i < list.length; i++) {
      try {
        var timing = list[i].effect.getComputedTiming()
        if (isFinite(timing.endTime)) list[i].finish()
        else {
          list[i].pause()
          list[i].currentTime = (Number(timing.delay) || 0) + (Number(timing.duration) || 0) * 0.4
        }
      } catch (e) { /* one that cannot be moved keeps going */ }
    }
  }
  /* a text can ask for a face it did not need before */
  function fonts() {
    if (!document.fonts || document.fonts.status !== 'loading') return null
    return document.fonts.ready.then(drawn)
  }
  return function (values, size) {
    show(values)
    return drawn().then(fonts).then(function () {
      settle()
      return {
        screen: size.phone ? collectViewportChecks(true) : null,
        layout: collectLayoutProblems(size.width, size.height, size.phone ? 'phone' : 'frame'),
      }
    })
  }
}`

/** Gets the page ready. `saved` is the text that each slider has in the HTML, by variable. */
export const trialSetupExpr = (saved: Record<string, string>) =>
  `${TRIAL_SOURCE}\n;window.__doopTrial = doopSliderTrial(${JSON.stringify(saved)}); void 0`

/** Shows these values in place of the saved ones, and measures. */
export const trialMeasureExpr = (
  values: Record<string, string>,
  size: { width: number; height: number; phone: boolean },
) => `window.__doopTrial(${JSON.stringify(values)}, ${JSON.stringify(size)})`
