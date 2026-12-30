/**
 * The trial of a frame's sliders: each number at its two ends, on a phone and at the size of
 * the frame, while the others keep their value. Where an end breaks something that holds at
 * the value the agent left, a search by halves finds the last value that holds, to one step.
 *
 * It has a page of its own, opened after the checks have answered, and the last place among
 * those who wait for the renderer: the page is taken away as soon as somebody else needs it,
 * and the trial goes on where it was. It stops after TRIAL_MS. A slider that was not tried to
 * its end has no limit: nothing is ever guessed.
 */
import {
  checkLayout,
  checkViewport,
  issueKey,
  viewportHeightFor,
  type Draft,
  type LayoutElement,
} from '../shared/frameChecks.ts'
import {
  breakLines,
  isTrialOf,
  sliderlessFingerprint,
  speaksOf,
  triedFingerprint,
  type BreakRule,
  type SliderBreak,
  type SliderLimits,
  type SliderTrial,
} from '../shared/sliderTrial.ts'
import { trialMeasureExpr, trialSetupExpr, type TrialSnapshot } from '../shared/sliderTrialCollect.ts'
import { differByQuestionsAlone, readSliders, stepsToEnd, type NumberSlider } from '../shared/sliders.ts'
import type { Actor, Frame } from '../shared/types.ts'
import * as actions from './actions.ts'
import { htmlLoaded } from './frameHtml.ts'
import { MAX_LAYOUT_VIEWPORT_HEIGHT, SETTLE_EXPR, type CheckPage } from './frameChecks.ts'
import { RenderTimeoutError, withDeadline } from './renderBrowser.ts'
import { loadFramePage, rendererAvailable } from './screenshot.ts'
import { SLIDER_WORDS_NOTE } from './sliderReading.ts'
import { store } from './store.ts'

/** The time a trial measures, its pages once loaded. */
export const TRIAL_MS = 5_000
/** How many times its page may be taken away before it leaves the rest. */
const MAX_PAGES = 5
const PHONE_WIDTH = 375
const MAX_LABEL = 24

export type TrialPage = Pick<CheckPage, 'setViewport' | 'evaluate'>
type TriedFrame = Pick<Frame, 'html' | 'width' | 'height'>
type Place = 'phone' | 'frame'
type Side = keyof SliderLimits
type Finding = Omit<SliderBreak, 'holds'>
/** What is broken with one value, by the key that makes two findings one issue. */
type Findings = ReadonlyMap<string, Finding>

export const numbersOf = (html: string) =>
  readSliders(html).sliders.filter((slider): slider is NumberSlider => slider.kind === 'number')

/** The time is over, or the frame has changed. */
class TrialOver extends Error {}
/** The page does not stay the same by itself, so what breaks in it says nothing about a value. */
class Unsteady extends Error {}

/* ---- what breaks ---- */

const segments = new Intl.Segmenter()

/** The words of a thing on one line, 24 characters at most, and never half of one. */
function labelText(label: unknown): string | undefined {
  if (typeof label !== 'string') return undefined
  const line = label
    .replace(/\p{Cs}|\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (line.length <= MAX_LABEL) return line || undefined
  let cut = ''
  for (const { segment } of segments.segment(line)) {
    if (cut.length + segment.length > MAX_LABEL - 1) break
    cut += segment
  }
  return `${cut.trimEnd()}…`
}

function nameOf(thing: Pick<LayoutElement, 'title' | 'label'> | undefined): Pick<Finding, 'title' | 'label'> {
  if (thing?.title) return { title: true }
  const label = labelText(thing?.label)
  return label ? { label } : {}
}

/** Its key, except for a page that scrolls with nothing to blame: its words hold a size. */
const keyOf = (draft: Draft) => (draft.selector ? issueKey(draft) : draft.ruleId)

/** The first finding of the first rule, the title before a thing with words, and that before the rest. */
const RULES: readonly BreakRule[] = ['FC-OVERFLOW', 'FC-CLIP', 'FC-OFF-FRAME', 'FC-OVERLAP']
const rank = ({ ruleId, title, label }: Finding) => RULES.indexOf(ruleId) * 3 + (title ? 0 : label ? 1 : 2)

function findingsOf({ screen, layout }: TrialSnapshot): Findings {
  if (screen?.truncated || layout.problemCount > layout.problems.length) throw new Unsteady()
  const found: { key: string; finding: Finding }[] = []
  if (screen) {
    const elements = new Map(screen.elements.map((element) => [element.selector, element]))
    for (const draft of checkViewport({ ...screen, width: PHONE_WIDTH })) {
      if (draft.ruleId !== 'FC-OVERFLOW') continue
      const element = draft.selector ? elements.get(draft.selector) : undefined
      const hidden = element?.overflowHidden ? { hidden: true as const } : {}
      found.push({
        key: keyOf(draft),
        finding: { ruleId: draft.ruleId, onPhone: true, ...hidden, ...nameOf(element) },
      })
    }
  }
  const onPhone = screen !== null
  checkLayout(layout).forEach((draft, at) => {
    const problem = layout.problems[at]
    const ruleId = RULES.find((rule) => rule === draft.ruleId)
    if (ruleId && (!onPhone || ruleId === 'FC-CLIP'))
      found.push({ key: keyOf(draft), finding: { ruleId, onPhone, ...nameOf(problem?.cut ?? problem) } })
  })
  const byKey = new Map<string, Finding>()
  for (const { key, finding } of found) if (!byKey.has(key)) byKey.set(key, finding)
  return byKey
}

interface NewBreak {
  key: string
  finding: Finding
}

/** What to say of what breaks now and did not before: always the same one when there are several. */
function firstBreak(before: Findings, now: Findings): NewBreak | null {
  let first: NewBreak | null = null
  for (const [key, finding] of now)
    if (!before.has(key) && (!first || rank(finding) < rank(first.finding))) first = { key, finding }
  return first
}

/* ---- one page, one value after the other ---- */

interface TrialRig {
  measure: (place: Place, values: Record<string, string>) => Promise<Findings>
  /** the same, kept: most sliders start from the page as it is saved */
  known: (place: Place, values: Record<string, string>) => Promise<Findings>
  forget: () => void
}

async function openRig(
  page: TrialPage,
  frame: TriedFrame,
  saved: Record<string, string>,
  { until, isWanted }: { until: number; isWanted: () => boolean },
): Promise<TrialRig> {
  const run = async <T>(work: () => Promise<T>): Promise<T> => {
    const left = until - Date.now()
    if (left <= 0 || !isWanted()) throw new TrialOver()
    const result = work()
    try {
      return await withDeadline(result, left, 'the trial of the sliders')
    } catch (error) {
      /* a script that never stops: its page is closed, and nobody waits for the answer */
      result.catch(() => {})
      /* a timer may ring a millisecond before the clock says so: the time is over all the same */
      throw error instanceof RenderTimeoutError || Date.now() >= until ? new TrialOver() : error
    }
  }
  const width = Math.max(1, Math.round(frame.width))
  const height = Math.max(1, Math.round(frame.height))
  const sizes = {
    phone: { width: PHONE_WIDTH, height: viewportHeightFor(PHONE_WIDTH), phone: true },
    frame: { width, height, phone: false },
  }
  let place: Place | null = null
  const kept = new Map<string, Findings>()
  await run(() => page.evaluate(trialSetupExpr(saved)))

  async function measure(at: Place, values: Record<string, string>) {
    if (place !== at) {
      const size = sizes[at]
      const viewport = { width: size.width, height: Math.min(size.height, MAX_LAYOUT_VIEWPORT_HEIGHT) }
      await run(() => page.setViewport({ ...viewport, deviceScaleFactor: 1 }))
      await run(() => page.evaluate(SETTLE_EXPR))
      place = at
    }
    return findingsOf((await run(() => page.evaluate(trialMeasureExpr(values, sizes[at])))) as TrialSnapshot)
  }
  return {
    measure,
    async known(at, values) {
      const key = `${at} ${JSON.stringify(values)}`
      const findings = kept.get(key) ?? (await measure(at, values))
      kept.set(key, findings)
      return findings
    },
    forget: () => kept.clear(),
  }
}

/* ---- one slider ---- */

/** The last step that holds on one side, counted from the value the agent left, and what breaks after it. */
interface Limit {
  step: number
  broken: NewBreak
}

async function trySlider(rig: TrialRig, slider: NumberSlider): Promise<SliderLimits> {
  const left = slider.left ?? slider.text
  const paths = {
    under: stepsToEnd(slider, Number(left), 'min'),
    past: stepsToEnd(slider, Number(left), 'max'),
  }
  /* the page as it is saved needs no value of its own */
  const start = left === slider.text ? {} : { [slider.variable]: left }

  /** From `reach`, which is known to hold everywhere it was tried, to the last step that holds here too. */
  async function search(place: Place, before: Findings, side: Side, reach: number): Promise<Limit | null> {
    const breakAtStep = async (step: number) =>
      firstBreak(before, await rig.measure(place, { [slider.variable]: String(paths[side].at(step)) }))
    if (reach === 0) return null
    let broken = await breakAtStep(reach)
    if (!broken) return null
    let holds = 0
    let breaks = reach
    while (breaks - holds > 1) {
      const middle = Math.floor((holds + breaks) / 2)
      const found = await breakAtStep(middle)
      if (found) [breaks, broken] = [middle, found]
      else holds = middle
    }
    return { step: holds, broken }
  }

  /** Both sides at one size. What it finds counts only if it is still not there at the start. */
  async function tryAt(place: Place, reach: Record<Side, number>): Promise<Partial<Record<Side, Limit>>> {
    for (let turn = 0; turn < 2; turn++) {
      const before = await rig.known(place, start)
      const found = {
        under: await search(place, before, 'under', reach.under),
        past: await search(place, before, 'past', reach.past),
      }
      const limits = [found.under, found.past].filter((limit) => limit !== null)
      const isSteady = limits.length === 0 || !hasOne(await rig.measure(place, start), limits)
      if (isSteady) return { ...(found.under && { under: found.under }), ...(found.past && { past: found.past }) }
      rig.forget()
    }
    throw new Unsteady()
  }

  /* the phone first: where both break at the same step, it is what one does not see on the canvas */
  const onPhone = await tryAt('phone', { under: paths.under.count, past: paths.past.count })
  const inFrame = await tryAt('frame', {
    under: onPhone.under?.step ?? paths.under.count,
    past: onPhone.past?.step ?? paths.past.count,
  })
  const limitOf = (side: Side): SliderLimits => {
    const limit = inFrame[side] ?? onPhone[side]
    if (!limit) return {}
    const holds = limit.step === 0 ? Number(left) : paths[side].at(limit.step)
    return { [side]: { holds, ...limit.broken.finding } }
  }
  return { ...limitOf('under'), ...limitOf('past') }
}

const hasOne = (findings: Findings, limits: Limit[]) => limits.some(({ broken }) => findings.has(broken.key))

export interface TrialResult {
  limits: Record<string, SliderLimits>
  /** the variables that were tried to their end, with or without a limit */
  done: string[]
}

/** Each of these sliders in turn, on a page that holds the frame, until the time is over. What it
 *  has found is added to `result` slider by slider, so nothing is lost when the page goes away. */
export async function trySliders(
  page: TrialPage,
  frame: TriedFrame,
  sliders: readonly NumberSlider[],
  options: { until: number; isWanted: () => boolean },
  result: TrialResult = { limits: {}, done: [] },
): Promise<TrialResult> {
  const saved = Object.fromEntries(sliders.map(({ variable, text }) => [variable, text]))
  try {
    const rig = await openRig(page, frame, saved, options)
    for (const slider of sliders) {
      if (result.done.includes(slider.variable)) continue
      try {
        const limits = await trySlider(rig, slider)
        if (limits.under || limits.past) result.limits[slider.variable] = limits
        result.done.push(slider.variable)
      } catch (error) {
        if (!(error instanceof Unsteady)) throw error
      }
    }
  } catch (error) {
    if (!(error instanceof TrialOver)) throw error
  }
  return result
}

/* ---- the trial of a frame ---- */

/** Null when the frame changed. What an earlier trial of this very frame left out comes first, and
 *  what it knew stands for a slider that the time leaves out now. */
async function runTrial(frame: Frame, isWanted: () => boolean): Promise<SliderTrial | null> {
  const known = isTrialOf(frame.checks?.sliders, frame) ? frame.checks!.sliders! : null
  const wasLeftOut = ({ variable }: NumberSlider) => (known?.untried?.includes(variable) ? 0 : 1)
  const sliders = numbersOf(frame.html).sort((a, b) => wasLeftOut(a) - wasLeftOut(b))
  const result: TrialResult = { limits: {}, done: [] }
  let left = TRIAL_MS
  for (let pages = 0; pages < MAX_PAGES && left > 0 && isWanted(); pages++) {
    let isTaken = false
    const loaded = await loadFramePage(frame, { priority: 'idle', onTaken: () => (isTaken = true) })
    const start = Date.now()
    try {
      await trySliders(loaded.page, frame, sliders, { until: start + left, isWanted }, result)
    } catch (error) {
      if (!isTaken) throw error
    } finally {
      left -= Date.now() - start
      await loaded.close()
    }
    if (!isTaken) break
  }
  if (!isWanted()) return null
  const untried: string[] = []
  for (const { variable } of sliders) {
    if (result.done.includes(variable)) continue
    if (!known || known.untried?.includes(variable)) untried.push(variable)
    else if (known.limits[variable]) result.limits[variable] = known.limits[variable]
  }
  return {
    htmlHash: triedFingerprint(frame.html),
    sliderlessHash: sliderlessFingerprint(frame.html),
    width: Math.round(frame.width),
    height: Math.round(frame.height),
    triedAt: Date.now(),
    limits: result.limits,
    ...(untried.length ? { untried } : {}),
  }
}

interface RunningTrial {
  frame: TriedFrame
  stop: () => void
  run: Promise<SliderTrial | null>
}
const running = new Map<string, RunningTrial>()

/** Tries the sliders of a frame, keeps the result with its checks and tells the room. It gives the
 *  trial that is there when this very frame was tried, unless `force`. Null when there is nothing
 *  to try, when the frame changed on the way or when the renderer could not. One at a time for a
 *  frame: a newer HTML or size stops the older one. */
export async function tryAndStore(
  frameId: string,
  actor: Actor,
  opts: { force?: boolean } = {},
): Promise<SliderTrial | null> {
  const frame = store.getFrame(frameId)
  if (!frame || !numbersOf(frame.html).length || !rendererAvailable()) return null
  const known = frame.checks?.sliders
  if (!opts.force && isTrialOf(known, frame)) return known!
  let trial = running.get(frameId)
  if (!trial || !isSameFrame(trial.frame, frame)) {
    trial?.stop()
    /* the store writes in the frame itself */
    trial = startTrial({ ...frame, html: frame.html }, actor)
  }
  return trial.run
}

const isSameFrame = (a: TriedFrame, b: TriedFrame) =>
  a.width === b.width && a.height === b.height && (a.html === b.html || differByQuestionsAlone(a.html, b.html))

function startTrial(frame: Frame, actor: Actor): RunningTrial {
  let isStopped = false
  const isWanted = () => {
    const now = store.getFrame(frame.id)
    return !isStopped && !!now && htmlLoaded(now) && isSameFrame(now, frame)
  }
  const run = runTrial(frame, isWanted)
    .then((result) => {
      const now = store.getFrame(frame.id)
      /* it goes with the checks of a frame, and says nothing without them */
      if (!result || !now?.checks || !speaksOf(result, now)) return null
      actions.setFrameChecks(frame.id, { ...now.checks, sliders: result }, actor)
      return result
    })
    .catch((error: unknown) => {
      console.warn(`[frame-checks] the sliders of frame ${frame.id} could not be tried`, error)
      return null
    })
    .finally(() => {
      if (running.get(frame.id) === trial) running.delete(frame.id)
    })
  const trial: RunningTrial = { frame, stop: () => (isStopped = true), run }
  running.set(frame.id, trial)
  return trial
}

/* ---- what an agent reads ---- */

/** How long `check_frame` waits for a trial: its five seconds, and the time to get a page. */
const AGENT_WAIT_MS = 10_000

/** What `check_frame` says of the sliders of a frame, beside its checks: one line for each side that
 *  breaks, and a note when there is more to know. Nothing for a frame without a number to try. */
export async function trialForAgent(
  frameId: string,
  actor: Actor,
  opts: { force?: boolean } = {},
  waitMs = AGENT_WAIT_MS,
): Promise<{ sliders?: string[]; slidersNote?: string }> {
  const frame = store.getFrame(frameId)
  const sliders = frame ? numbersOf(frame.html) : []
  if (!sliders.length) return {}
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((resolve) => (timer = setTimeout(resolve, waitMs, 'late')))
  const trial = await Promise.race([tryAndStore(frameId, actor, opts), late])
  clearTimeout(timer)
  if (trial === 'late')
    return { slidersNote: 'The sliders are still being tried. Call check_frame again in a few seconds, without force.' }
  if (!trial) return { slidersNote: 'The sliders could not be tried this time. Call check_frame again.' }
  return reportOf(sliders, trial)
}

function reportOf(sliders: readonly NumberSlider[], trial: SliderTrial) {
  const lines = sliders.flatMap((slider) => breakLines(slider, trial.limits[slider.variable] ?? {}))
  const untried = sliders.filter(({ variable }) => trial.untried?.includes(variable))
  const notes = [
    ...(lines.length ? [SLIDER_WORDS_NOTE] : []),
    ...(untried.length
      ? [
          `Not tried to the end, so nothing is known of them: ${untried.map(({ name }) => JSON.stringify(name)).join(', ')}. Call check_frame with force to try them first.`,
        ]
      : []),
  ]
  return { sliders: lines, ...(notes.length ? { slidersNote: notes.join(' ') } : {}) }
}
