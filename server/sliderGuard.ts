import { parse } from 'parse5'
import {
  agentLabel,
  canHold,
  canStandAt,
  editSliders,
  isSameValue,
  MAX_SLIDERS,
  reasonLabel,
  shownValue,
  SLIDER_ATTR,
  sliderMarkup,
  sliderTags,
  stampsOf,
  withoutRepeatedStamps,
  type Slider,
  type SliderAsk,
  type SliderStamps,
  type SliderTag,
} from '../shared/sliders.ts'
import { declarationsOf, parseCss, splitTopLevel, walkElements, type CssNode } from './componentCss.ts'
import { readerOf } from './sliderNotes.ts'

/**
 * What an agent writes, and what stays: a value that a person set never changes in it. The one door is
 * `guarded` in server/actions.ts. Here is no store and no clock: the HTML from before, the HTML the agent
 * wrote and its name give the HTML to keep, and what to tell the agent of each slider.
 */

export interface AgentWrite {
  /** the last finished drawing: from before the first piece of one that arrives in pieces */
  finished: string
  /** what the frame holds now */
  now: string
  /** the name of the agent */
  agent: string
  at: number
  /** whole, one piece of a drawing, or one that nobody finished */
  stage?: 'whole' | 'piece' | 'cut'
  /** an older version: who left or set its other sliders is as it was then */
  isOlder?: boolean
}

/** What became of the agent's wish: it waits, it had no reason, a person refused it, the slider cannot hold it. */
export type Wish = { shown: string; end: 'waits' | 'unasked' | 'refused' | 'unfit' }

export interface HeldSlider {
  name: string
  variable: string
  /** the value that stays, as one reads it */
  shown: string
  /** the account that set it */
  setBy: string
  wish?: Wish
  /** the agent had left it out, or had written one that cannot hold the value */
  back?: 'left-out' | 'other-shape'
  /** a `:root` of the drawing set the variable too: the slider went after it */
  isOverRoot?: boolean
  /** the drawing sets the variable again, further in than a slider can reach */
  isHidden?: boolean
  /** it is past the twelfth, so nobody has a row for it */
  hasNoRow?: boolean
}

export interface Guarded {
  html: string
  held: HeldSlider[]
}

type Tag = SliderTag & { slider: Slider }
const isWhole = (tag: SliderTag): tag is Tag => tag.slider !== null

export function guardSliders(written: string, write: AgentWrite): Guarded {
  const { finished, now, stage = 'whole' } = write
  const kept = setByHand(finished, now)
  if (!kept.length && !/data-doop-slider/i.test(written)) return { html: written, held: [] }

  const single = withoutRepeatedStamps(written)
  const alone = stage === 'piece' ? single : withoutDoubles(single, kept)
  const pairs = paired(kept, sliderTags(alone).filter(isWhole), finished)
  const { html: signed, held } = valuesBack(alone, pairs, write)
  if (stage === 'piece') return { html: signed, held }

  let html = signed
  for (const tag of kept) {
    const own = pairs.get(tag)
    const back = own ? othersShape(html, tag, own, write) : leftOut(html, tag, stage)
    if (!back) continue
    html = back.html
    held.push(back.held)
  }
  for (const tag of kept) {
    const variable = pairs.get(tag)?.slider.variable ?? tag.slider.variable
    const last = afterEveryRoot(html, variable)
    const isOverRoot = last !== html
    html = last
    const { slider } = sliderTags(html).find((one) => one.slider?.variable === variable) ?? {}
    const isHidden = isSetNearer(html, variable) && !isSetNearer(finished, variable)
    if (slider && (isOverRoot || isHidden) && !held.some((one) => one.variable === variable))
      held.push(heldAs(slider, tag))
    for (const one of held) if (one.variable === variable) Object.assign(one, { isOverRoot, isHidden })
  }
  for (const one of held)
    one.hasNoRow = sliderTags(html).findIndex(({ variable }) => variable === one.variable) >= MAX_SLIDERS
  return { html, held }
}

/* ---- which slider is which ---- */

/** The sliders a person has set. While a drawing arrives, what the frame holds counts for one that the
 *  drawing from before did not have. */
function setByHand(finished: string, now: string): Tag[] {
  const isSet = (tag: SliderTag): tag is Tag => isWhole(tag) && tag.slider.setBy !== null
  const before = sliderTags(finished)
  const known = (tag: Tag) =>
    before.some(({ slider }) => slider && (slider.variable === tag.slider.variable || isNamed(slider, tag.slider)))
  const later = finished === now ? [] : sliderTags(now).filter(isSet)
  return [...before.filter(isSet), ...later.filter((tag) => !known(tag))]
}

const isNamed = (a: Slider, b: Slider) => a.name.toLowerCase() === b.name.toLowerCase()

/** Each slider set by hand with the one the agent wrote for it: of the same name and variable, else of the
 *  same name, else of the same variable. One that was the agent's own before stands for nobody else. */
function paired(kept: readonly Tag[], written: readonly Tag[], finished: string): Map<Tag, Tag> {
  const others = sliderTags(finished).filter((tag) => isWhole(tag) && !kept.includes(tag as Tag)) as Tag[]
  const isSame = (a: Tag, b: Tag) => a.slider.variable === b.slider.variable && isNamed(a.slider, b.slider)
  const free = new Set(written.filter((tag) => !others.some((other) => isSame(other, tag))))
  const pairs = new Map<Tag, Tag>()
  for (const matches of [
    isSame,
    (a: Tag, b: Tag) => isNamed(a.slider, b.slider),
    (a: Tag, b: Tag) => a.slider.variable === b.slider.variable,
  ])
    for (const tag of kept) {
      const own = pairs.has(tag) ? undefined : [...free].find((one) => matches(tag, one))
      if (!own) continue
      pairs.set(tag, own)
      free.delete(own)
    }
  return pairs
}

/** Of several `<style>` with the variable of a slider set by hand, a browser reads the last: only that one stays. */
function withoutDoubles(html: string, kept: readonly Tag[]): string {
  const tags = sliderTags(html)
  const doubles = tags.filter(
    (tag, at) =>
      kept.some(({ slider }) => slider.variable === tag.variable) &&
      tags.slice(at + 1).some((later) => later.variable === tag.variable),
  )
  return doubles.reduceRight((text, { start, end }) => text.slice(0, start) + text.slice(end), html)
}

/* ---- the values ---- */

/** Every value set by hand is back, with what is asked about it. Every other one that is new is the agent's. */
function valuesBack(html: string, pairs: ReadonlyMap<Tag, Tag>, write: AgentWrite): Guarded {
  const { finished, now, agent, isOlder } = write
  const held: HeldSlider[] = []
  const known = [finished, now].map((earlier) => sliderTags(earlier).filter(isWhole))
  const by = agentLabel(agent)
  const tags = sliderTags(html)
  const next = editSliders(html, (slider) => {
    const pair = [...pairs].find(([, own]) => own.slider.variable === slider.variable)
    if (pair) return heldBack(pair[0], pair[1], write, held)
    const own = tags.find((tag) => tag.slider?.variable === slider.variable) as Tag
    if (isOlder) return { ...stampsOf(own), ask: null, refused: null }
    const same = known
      .map((before) => before.find((tag) => tag.slider.variable === slider.variable))
      .find((tag) => tag && holdsStill(slider, tag.slider))
    return same ? stampsOf(same) : { left: slider.text, by, setBy: null, ask: null, refused: null }
  })
  return { html: next, held }
}

/** Whether a slider still holds the value it had. One that has changed kind has to hold the same text. */
const holdsStill = (now: Slider, before: Slider) =>
  now.text === before.text || (now.kind === before.kind && isSameValue(now, now.text, before.text))

function heldBack(
  tag: Tag,
  own: Tag,
  write: AgentWrite,
  held: HeldSlider[],
): (SliderStamps & { text?: string }) | undefined {
  const { slider } = own
  const { text } = tag.slider
  /* the whole slider comes back, once the others are signed (`othersShape`) */
  if (!canHold(slider, text)) return undefined
  const asked = questionNow(tag, write.now)
  const stamps = stampsOf(tag)
  const left = stamps.left != null && canHold(slider, stamps.left) ? stamps.left : null
  /* the value as the agent wrote it, when it is the same: 16.0 for 16 */
  const isKept = holdsStill(slider, tag.slider)
  const here: Slider = { ...slider, text: isKept ? slider.text : text }
  const answer = isKept ? undefined : wishOf(here, own, asked, write)
  if (answer) held.push({ ...heldAs(here, tag), wish: answer.wish })
  const ask = answer?.ask ?? asked.ask
  return {
    text: here.text,
    ...stamps,
    left,
    ask: ask && canStandAt(here, ask.text) ? ask : null,
    refused: asked.refused !== null && canHold(here, asked.refused) ? asked.refused : null,
  }
}

const heldAs = (slider: Slider, { slider: { setBy } }: Tag): HeldSlider => ({
  name: slider.name,
  variable: slider.variable,
  shown: shownValue(slider),
  setBy: setBy!,
})

interface Asked {
  ask: SliderAsk | null
  refused: string | null
}

/** What is asked about a slider now: an earlier piece of the same drawing may have asked already. */
function questionNow(tag: Tag, now: string): Asked {
  const here = sliderTags(now).find(
    ({ slider }) => slider?.setBy === tag.slider.setBy && slider.variable === tag.slider.variable,
  )
  const { ask = null, refused = null } = here?.slider ?? tag.slider
  return { ask, refused }
}

/** What becomes of the value the agent wrote on a slider that keeps its own. */
function wishOf(slider: Slider, own: Tag, asked: Asked, { agent, at }: AgentWrite): { wish: Wish; ask?: SliderAsk } {
  const { text } = own.slider
  const shown = shownValue(own.slider)
  const why = reasonLabel(own.why)
  const by = agentLabel(agent)
  if (!canStandAt(slider, text)) return { wish: { shown, end: 'unfit' } }
  if (asked.refused !== null && isSameValue(slider, text, asked.refused)) return { wish: { shown, end: 'refused' } }
  const waiting = asked.ask
  if (waiting && isSameValue(slider, text, waiting.text) && waiting.by === by && (!why || waiting.why === why))
    return { wish: { shown, end: 'waits' } }
  if (!why || !by) return { wish: { shown, end: 'unasked' } }
  return { wish: { shown, end: 'waits' }, ask: { text, why, by, at: Math.max(at, (waiting?.at ?? 0) + 1) } }
}

/* ---- a slider that has to come back whole ---- */

interface Back {
  html: string
  held: HeldSlider
}

const splice = (html: string, start: number, end: number, text: string) => html.slice(0, start) + text + html.slice(end)

/** The agent gave it a kind or options that cannot hold the value: the slider stays as it was. */
function othersShape(html: string, tag: Tag, own: Tag, write: AgentWrite): Back | undefined {
  const { variable } = own.slider
  if (canHold(own.slider, tag.slider.text)) return undefined
  const there = sliderTags(html).find((one) => one.slider?.variable === variable)
  if (!there) return undefined
  const next = splice(html, there.start, there.end, sliderMarkup(tag, variable))
  const slider: Slider = { ...tag.slider, variable }
  const { wish, ask } = wishOf(slider, own, questionNow(tag, write.now), write)
  const held: HeldSlider = { ...heldAs(slider, tag), wish, back: 'other-shape' }
  return { html: ask ? editSliders(next, (one) => (one.variable === variable ? { ask } : undefined)) : next, held }
}

/** The agent wrote none for it, or a broken one. Undefined when nothing reads it any more. */
function leftOut(html: string, tag: Tag, stage: AgentWrite['stage']): Back | undefined {
  const { variable, name } = tag.slider
  const broken = sliderTags(html).find(
    (one) => !one.slider && (one.variable === variable || one.name.toLowerCase() === name.toLowerCase()),
  )
  const held: HeldSlider = { ...heldAs(tag.slider, tag), back: 'left-out' }
  if (broken && stage !== 'cut')
    return { html: splice(html, broken.start, broken.end, sliderMarkup(tag)), held: { ...held, back: 'other-shape' } }
  if (stage !== 'cut' && !readerOf(html)(variable)) return undefined
  const at = afterLastStyle(html)
  return { html: splice(html, at, at, sliderMarkup(tag)), held }
}

/* ---- where a slider has to be ---- */

interface Sheet {
  css: string
  end: number
}

/** The stylesheets of a frame that are no slider, and where a slider can go after the last `<style>`. */
function sheetsOf(html: string): { sheets: Sheet[]; after: number } {
  const sheets: Sheet[] = []
  let after = 0
  let top = 0
  walkElements(parse(html, { sourceCodeLocationInfo: true }), (el) => {
    const place = el.sourceCodeLocation
    if (el.tagName === 'head' && place?.startTag) top = place.startTag.endOffset
    /* one that is not closed may still grow, in a drawing that goes on */
    if (el.tagName !== 'style' || !place?.endTag) return
    let outer = el
    for (let up = el.parentNode; up && 'tagName' in up && !/^(?:head|body|html)$/.test(up.tagName); up = up.parentNode)
      outer = up
    /* out of the element it is in, which one may delete with all it holds */
    const closed = outer.sourceCodeLocation
    after = Math.max(after, closed?.endTag ? closed.endOffset : place.endOffset)
    if (el.attrs.some(({ name }) => name === SLIDER_ATTR)) return
    sheets.push({ css: html.slice(place.startTag!.endOffset, place.endTag.startOffset), end: place.endOffset })
  })
  return { sheets, after: after || top || (/^\s*<!doctype[^>]*>/i.exec(html)?.[0].length ?? 0) }
}

const afterLastStyle = (html: string) => sheetsOf(html).after

/** Every rule of a stylesheet, also inside `@media` and the like. */
const rulesOf = (nodes: readonly CssNode[]): { selector: string; body: string }[] =>
  nodes.flatMap((node) => (node.kind === 'group' ? rulesOf(node.nodes) : node.kind === 'rule' ? [node] : []))

const setsIt = (body: string, variable: string) =>
  body.includes(variable) ? declarationsOf(body).find(({ name }) => name === variable) : undefined

/** A `:root` that comes later and sets the same variable would win: the slider goes after it. */
function afterEveryRoot(html: string, variable: string): string {
  const tag = sliderTags(html).find((one) => one.slider?.variable === variable)
  if (!tag) return html
  const { sheets, after } = sheetsOf(html)
  const isBeaten = sheets.some(
    ({ css, end }) =>
      end > tag.start &&
      css.includes(variable) &&
      rulesOf(parseCss(css)).some(
        ({ selector, body }) =>
          setsIt(body, variable) && splitTopLevel(selector, ',').some((one) => /^:root$/i.test(one.trim())),
      ),
  )
  if (!isBeaten || after < tag.end) return html
  const markup = html.slice(tag.start, tag.end)
  return splice(splice(html, after, after, markup), tag.start, tag.end, '')
}

/** Whether something nearer than `:root`, or `!important`, sets the variable. */
function isSetNearer(html: string, variable: string): boolean {
  if (!html.includes(variable)) return false
  let isNearer = false
  walkElements(parse(html), (el) => {
    const style = el.attrs.find(({ name }) => name === 'style')?.value
    if (style && setsIt(style, variable)) isNearer = true
  })
  return (
    isNearer ||
    sheetsOf(html).sheets.some(({ css }) =>
      rulesOf(parseCss(css)).some(({ selector, body }) => {
        const set = setsIt(body, variable)
        if (!set) return false
        const isPlain = splitTopLevel(selector, ',').every((one) => /^(?::root|html)$/i.test(one.trim()))
        return !isPlain || /!\s*important\s*$/i.test(set.value)
      }),
    )
  )
}

/* ---- the hand of a person, through the command line ---- */

/** What a person sends from their computer: a value that changes is set by them, and what they leave out goes.
 *  The file they changed does not say who set the others: the frame does. */
export function signedByHand(written: string, finished: string, account: string): string {
  const before = sliderTags(finished).filter(isWhole)
  return editSliders(withoutRepeatedStamps(written), (slider) => {
    const was = before.find((tag) => tag.slider.variable === slider.variable)
    if (!was) return { setBy: null, ask: null, refused: null }
    if (holdsStill(slider, was.slider)) return stampsOf(was)
    const { left, by } = was.slider
    const canGoBack = left !== null && canHold(slider, left)
    const isLeft = canGoBack && isSameValue(slider, slider.text, left)
    return { left: canGoBack ? left : null, by, setBy: isLeft ? null : account, ask: null, refused: null }
  })
}
