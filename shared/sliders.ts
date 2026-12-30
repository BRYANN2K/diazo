import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'

/**
 * Sliders: the few values of a frame that a hand may dose. An agent leaves them
 * in its drawing, one `<style data-doop-slider>` each, and the rest of the frame
 * reads the variable. What a frame may write is in docs/sliders.md.
 *
 * The HTML is parsed as a browser does and written by source offset, so nothing
 * else in the frame moves. No DOM here: the browser and the server share it.
 */

export const SLIDER_ATTR = 'data-doop-slider'
export const GRIP_ATTR = 'data-doop-grip'
export const MAX_SLIDERS = 12
/** The longest word a hand may write; an agent's longer one is kept. */
export const MAX_WORD = 80
const MAX_OPTION = 24

const LEFT_ATTR = 'data-left'
const BY_ATTR = 'data-by'
const SET_BY_ATTR = 'data-set-by'
/** The reason an agent writes beside the value it would like. The server reads it and takes it off. */
const WHY_ATTR = 'data-why'
/* the question that waits under a slider, and the last value a person did not want */
const ASK_ATTR = 'data-ask'
const ASK_WHY_ATTR = 'data-ask-why'
const ASK_BY_ATTR = 'data-ask-by'
const ASK_AT_ATTR = 'data-ask-at'
const REFUSED_ATTR = 'data-refused'
const QUESTION_ATTRS = [ASK_ATTR, ASK_WHY_ATTR, ASK_BY_ATTR, ASK_AT_ATTR, REFUSED_ATTR]
/** What says whose value it is, and what is asked about it. */
const STAMP_ATTRS = [LEFT_ATTR, BY_ATTR, SET_BY_ATTR, ...QUESTION_ATTRS]
/** What a slider's `<style>` carries for Diazo alone. */
const SLIDER_ATTRS: ReadonlySet<string> = new Set([
  SLIDER_ATTR,
  'data-kind',
  'data-min',
  'data-max',
  'data-step',
  'data-unit',
  'data-options',
  WHY_ATTR,
  ...STAMP_ATTRS,
])

/** An agent would like another value than the one a person set, and waits for an answer. */
export interface SliderAsk {
  /** the value it would like, as the variable would hold it */
  text: string
  why: string
  /** the name of the agent */
  by: string
  /** when it asked. No two questions of one slider have the same, so it names this one */
  at: number
}

interface SliderBase {
  name: string
  /** the custom property, with its two hyphens */
  variable: string
  /** the value as the variable holds it: what CSS and `doop:tune` read */
  text: string
  /** the text the agent left, or null when nobody can say any more */
  left: string | null
  /** the name of the agent that left it */
  by: string | null
  /** the account of who set the value of now; null while it is the agent's */
  setBy: string | null
  /** the question that waits: only on a value that a person set */
  ask?: SliderAsk
  /** the value a person did not want, asked for since this one was set */
  refused?: string
}
export interface NumberSlider extends SliderBase {
  kind: 'number'
  min: number
  max: number
  step: number
  unit: string
}
export interface OptionSlider extends SliderBase {
  kind: 'colour' | 'choice'
  /** as the agent wrote them */
  options: string[]
}
export interface PlainSlider extends SliderBase {
  kind: 'switch' | 'word'
}
export type Slider = NumberSlider | OptionSlider | PlainSlider

export interface SkippedSlider {
  /** its name, else its variable, else nothing */
  name: string
  reason: string
}

/** Who a value is from, written with it. A null takes the attribute off. */
export interface SliderStamps {
  /** a value of this slider, as text */
  left?: string | null
  by?: string | null
  setBy?: string | null
  ask?: SliderAsk | null
  refused?: string | null
}

/* ---- the text of a value ---- */

const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i
const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const OPTION = new RegExp(`^(?=.*[\\p{L}\\p{N}])[\\p{L}\\p{M}\\p{N} -]{1,${MAX_OPTION}}$`, 'u')
/* what CSS reads as something else than a value, in any variable */
const CSS_WIDE = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer'])
const VARIABLE = /^--[a-z0-9_-]+$/i
const CSS_STRING = /"[^"\\\n\r\f]*(?:\\[^][^"\\\n\r\f]*)*"|'[^'\\\n\r\f]*(?:\\[^][^'\\\n\r\f]*)*'/
const WHOLE_CSS_STRING = new RegExp(`^(?:${CSS_STRING.source})$`)
const CSS_ESCAPE = /\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\r\n\f])?|(\r\n|[\r\n\f])|([^]))/gi

function readNumber(text: string | undefined): number | null {
  if (!text || !NUMBER.test(text)) return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

/** An option as its variable holds it. */
const optionText = (option: string) => option.toLowerCase().replaceAll(' ', '-')

/** Two parsers read a control character apart, and half a surrogate is no character. */
function plainText(text: string): string {
  // eslint-disable-next-line no-control-regex -- these are the characters that go
  return text.replace(/\r\n|[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\p{Cs}/gu, '\ufffd')
}

/** A word as `JSON.stringify` writes it, so that CSS reads it and a script does with
 *  `JSON.parse`. The two read `\n` and `\u0007` apart, so a control character is a space. */
const wordText = (word: string) => keptInStyle(JSON.stringify(plainText(word)))

/** No text of a value can close the `<style>` it is in. */
const keptInStyle = (text: string) => text.replaceAll('</', '<\\/')

function readWord(text: string): string {
  return text.slice(1, -1).replace(CSS_ESCAPE, (_, hex?: string, lineEnd?: string, char?: string) => {
    if (hex === undefined) return lineEnd === undefined ? char! : ''
    const code = Number.parseInt(hex, 16)
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '\ufffd' : String.fromCodePoint(code)
  })
}

/** Why `text` is no value of this slider, or null. */
function valueProblem(slider: ReadShape, text: string): string | null {
  switch (slider.kind) {
    case 'number':
      return readNumber(text) === null ? `its value "${text}" is not a plain number: the unit goes in data-unit` : null
    case 'colour':
    case 'choice':
      return optionOf(slider, text) === undefined ? `its value "${text}" is not one of its options` : null
    case 'switch':
      return text === 'on' || text === 'off' ? null : `its value "${text}" is not on or off`
    case 'word':
      return WHOLE_CSS_STRING.test(text) ? null : 'its word is not between quotes'
  }
}

/** Whether the variable of this slider may hold this text. A number may be out of its ends. */
export const canHold = (slider: Slider, text: string): boolean => !valueProblem(slider, text)

/** Whether a frame may name a slider's variable so. */
export const isSliderVariable = (name: string) => VARIABLE.test(name)

/** The option that `text`, the text of the variable, stands for. */
function optionOf({ kind, options }: Pick<OptionSlider, 'kind' | 'options'>, text: string): string | undefined {
  return options.find((option) =>
    kind === 'colour' ? option.toLowerCase() === text.toLowerCase() : optionText(option) === text,
  )
}

/** Whether a slider can show this text: its kind takes it, and a number is between its two ends. */
export function canStandAt(slider: Slider, text: string): boolean {
  if (valueProblem(slider, text)) return false
  return slider.kind !== 'number' || (Number(text) >= slider.min && Number(text) <= slider.max)
}

/** Whether a hand can have brought the slider to this text. A number past an end is only taken when it is
 *  the one the frame has or the one the agent left. */
export function canBePulledTo(slider: Slider, text: string): boolean {
  if (canStandAt(slider, text)) return true
  return (text === slider.text || text === slider.left) && !valueProblem(slider, text)
}

/** What one chooses, as the text to write: a number on its nearest step, a colour or
 *  an option as the agent wrote it, a word cut at 80 characters. Null when this
 *  slider does not take it. */
export function textFor(slider: Slider, wanted: string | number): string | null {
  switch (slider.kind) {
    case 'number': {
      const value = readNumber(String(wanted).trim())
      return value === null ? null : String(nearestStep(slider, value))
    }
    case 'colour':
      return optionOf(slider, String(wanted)) ?? null
    case 'choice': {
      const text = optionText(String(wanted))
      return optionOf(slider, text) === undefined ? null : text
    }
    case 'switch':
      return wanted === 'on' || wanted === 'off' ? wanted : null
    case 'word':
      return wordText([...String(wanted)].slice(0, MAX_WORD).join(''))
  }
}

const decimalsOf = (value: number) => {
  const [digits = '', power = '0'] = String(value).split('e')
  return Math.max(0, (digits.split('.')[1] ?? '').length - Number(power))
}

/** Steps count from `min`, and `max` is one even when the last step falls short of it. */
function nearestStep({ min, max, step }: NumberSlider, value: number): number {
  if (value <= min) return min
  if (value >= max) return max
  const decimals = Math.min(100, Math.max(decimalsOf(min), decimalsOf(step)))
  const count = Math.round(Number(((value - min) / step).toPrecision(12)))
  const onStep = Number((min + count * step).toFixed(decimals))
  return onStep > max || max - value < Math.abs(onStep - value) ? max : onStep
}

/** The steps between a value and one end of its line, the end last: how many there are, and the
 *  value of each, counted from 1. */
export function stepsToEnd(slider: NumberSlider, from: number, end: 'min' | 'max') {
  const { min, max, step } = slider
  const inSteps = (value: number) => Number(((value - min) / step).toPrecision(12))
  const last = Math.ceil(inSteps(max))
  const valueAt = (index: number) => (index >= last ? max : nearestStep(slider, min + index * step))
  if (end === 'max') {
    const first = Math.max(0, Math.floor(inSteps(from)) + 1)
    return { count: from >= max ? 0 : last - first + 1, at: (nth: number) => valueAt(first + nth - 1) }
  }
  const first = from > max ? last : Math.ceil(inSteps(from)) - 1
  return { count: from <= min ? 0 : first + 1, at: (nth: number) => valueAt(first - nth + 1) }
}

const inEnds = ({ min, max }: NumberSlider, value: number) => Math.min(max, Math.max(min, value))

/** The number where a value stands: one out of its ends is at the end it passed. */
export const standingAt = (slider: NumberSlider, text = slider.text): number => inEnds(slider, Number(text))

/** What a hand gets that takes a number from `from` to about `to`, `stride` steps at a time. It keeps the
 *  text it started from until it has gone half a step, so one between two steps is not lost on the way.
 *  Both ends can be reached, and nothing goes past them. */
export function movedTo(slider: NumberSlider, from: string, to: number, stride = 1): string {
  const start = standingAt(slider, from)
  const goal = inEnds(slider, to)
  if (goal === start) return from
  const isAtEnd = goal === slider.min || goal === slider.max
  const stretch = slider.step * stride
  if (!isAtEnd && Math.abs(goal - start) < stretch / 2) return from
  const wanted = isAtEnd || stride === 1 ? goal : start + Math.round((goal - start) / stretch) * stretch
  return textFor(slider, wanted) ?? from
}

/** What one types in place of a number, as the text to write: with or without its unit, with a comma or a
 *  point, and "18:45" for an hour. Null when it is not a number. */
export function typedText(slider: NumberSlider, typed: string): string | null {
  const isTime = slider.unit === 'time'
  const unit = isTime ? '' : slider.unit.trim()
  let words = typed.trim()
  if (unit && words.toLowerCase().endsWith(unit.toLowerCase())) words = words.slice(0, -unit.length).trim()
  const [, sign, hours, minutes] = (isTime && /^([+-]?)(\d+):([0-5]\d)$/.exec(words)) || []
  if (hours) return textFor(slider, (sign === '-' ? -1 : 1) * (Number(hours) + Number(minutes) / 60))
  return textFor(slider, words.replace(',', '.'))
}

/** Where a number stands on its line, from 0 to 1: one out of its ends is at the end it passed. Several frames
 *  may leave a line of one place, whose two ends are the same. */
export function placeOf(slider: NumberSlider, text = slider.text): number {
  if (slider.min === slider.max) return 0
  return (standingAt(slider, text) - slider.min) / (slider.max - slider.min)
}

/** 16 and 16.0 are the same value, and so are two ways to write a word or a colour. */
export function isSameValue(slider: Slider, a: string, b: string): boolean {
  switch (slider.kind) {
    case 'number':
      return Number(a) === Number(b)
    case 'colour':
      return a.toLowerCase() === b.toLowerCase()
    case 'word':
      return readWord(a) === readWord(b)
    default:
      return a === b
  }
}

/** A value as a person reads it: "20%", "18:45", "Late summer", the word without its quotes. */
export function shownValue(slider: Slider, text = slider.text): string {
  switch (slider.kind) {
    case 'number':
      return slider.unit === 'time' ? hour(Number(text)) : `${Number(text)}${slider.unit}`
    case 'colour':
    case 'choice':
      return optionOf(slider, text) ?? text
    case 'switch':
      return text
    case 'word':
      return readWord(text)
  }
}

function hour(value: number): string {
  const minutes = Math.round(Math.abs(value) * 60)
  const sign = value < 0 && minutes ? '-' : ''
  return `${sign}${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/* ---- reading ---- */

type ReadShape =
  | Pick<NumberSlider, 'kind' | 'min' | 'max' | 'step' | 'unit'>
  | Pick<OptionSlider, 'kind' | 'options'>
  | Pick<PlainSlider, 'kind'>

/** Its kind and what that kind needs, or why it has none. */
function readShape(attr: (name: string) => string | undefined): ReadShape | string {
  const kind = attr('data-kind') ?? 'number'
  switch (kind) {
    case 'number':
      return readLine(attr)
    case 'colour':
    case 'choice':
      return readOptions(kind, attr('data-options'))
    case 'switch':
    case 'word':
      return { kind }
    default:
      return `there is no kind "${kind}": number, colour, choice, switch or word`
  }
}

function readLine(attr: (name: string) => string | undefined): ReadShape | string {
  const [min, max, step] = ['data-min', 'data-max', 'data-step'].map((name) => readNumber(attr(name)?.trim()))
  if (min == null || max == null || step == null) return 'data-min, data-max and data-step have to be plain numbers'
  if (min >= max) return `data-min ${min} is not under data-max ${max}`
  if (step <= 0) return `data-step ${step} is not over 0`
  if (step > max - min) return `data-step ${step} is longer than the whole line, ${min} to ${max}`
  return { kind: 'number', min, max, step, unit: attr('data-unit') ?? '' }
}

const MOST_OPTIONS = { colour: 6, choice: 4 }

function readOptions(kind: OptionSlider['kind'], list: string | undefined): ReadShape | string {
  const options = list?.trim() ? list.split(',').map((option) => option.trim()) : []
  const most = MOST_OPTIONS[kind]
  if (options.length < 2 || options.length > most)
    return `data-options has ${options.length}, and it takes 2 to ${most}`
  for (const option of options) {
    if (kind === 'colour' && !COLOUR.test(option)) return `its colour "${option}" is not # and 3 or 6 hex digits`
    if (kind === 'choice' && !OPTION.test(option))
      return `its option "${option}" has more than letters, digits, spaces and hyphens, or more than ${MAX_OPTION} characters`
    if (kind === 'choice' && CSS_WIDE.has(optionText(option))) return `CSS keeps the word "${option}" for itself`
  }
  const texts = options.map((option) => (kind === 'colour' ? option.toLowerCase() : optionText(option)))
  const twice = options.find((_, at) => texts.indexOf(texts[at]!) < at)
  return twice === undefined ? { kind, options } : `two of its options read the same, "${twice}"`
}

const isCssSpace = (char: string | undefined) => char !== undefined && ' \t\r\n\f'.includes(char)

interface OneVariable {
  variable: string
  /** where its value is in the CSS */
  start: number
  end: number
}

/** The one variable on `:root` that the CSS holds, or null when it holds anything else. */
function oneVariable(css: string): OneVariable | null {
  const before = (at: number) => {
    while (isCssSpace(css[at - 1])) at--
    return at
  }
  const head = /^[ \t\r\n\f]*:root[ \t\r\n\f]*\{[ \t\r\n\f]*([^ \t\r\n\f:;{}]+)[ \t\r\n\f]*:[ \t\r\n\f]*/i.exec(css)
  const close = before(css.length) - 1
  if (!head || css[close] !== '}') return null
  let end = before(close)
  if (css[end - 1] === ';') end = before(end - 1)
  const start = Math.min(head[0].length, end)
  const value = css.slice(start, end).replace(new RegExp(CSS_STRING, 'g'), '')
  return /[;{}]|\/\*/.test(value) ? null : { variable: head[1]!, start, end }
}

interface Found {
  slider: Slider
  /** its attributes, as they read and where they are written */
  attrs: Record<string, { value: string; startOffset: number; endOffset: number }>
  /** where the text of its `<style>` is in the HTML */
  start: number
  end: number
  /** that text as CSS reads it, and where the value is in it */
  css: string
  value: OneVariable
  /** inside an SVG, `&` and `<` are written as entities */
  escaped: boolean
}
/** A `<style>` that says it is a slider, a broken one too. */
export interface SliderTag {
  /** null when it is skipped */
  slider: Slider | null
  name: string
  variable: string | null
  /** why the agent that wrote it wants this value */
  why: string | null
  /** the whole element in the HTML */
  start: number
  end: number
  attrs: Record<string, string>
}
interface Reading {
  found: readonly Found[]
  tags: readonly SliderTag[]
  skipped: readonly SkippedSlider[]
}

/** Every element of the document in the order of its tree. A browser keeps what is in a
 *  `<template>` out of the page, so it is only walked when asked for. */
function* elementsOf(root: Tree.ParentNode, inTemplates = false): Generator<Tree.Element> {
  const stack: Tree.ChildNode[] = [...root.childNodes].reverse()
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (!('tagName' in node)) continue
    yield node
    const inside = inTemplates && 'content' in node ? (node as Tree.Template).content : node
    for (let at = inside.childNodes.length - 1; at >= 0; at--) stack.push(inside.childNodes[at]!)
  }
}

const attrOf = (el: Tree.Element, name: string) => el.attrs.find((attr) => attr.name === name)?.value

/** The CSS of a `<style>` as it is written, or inside an SVG, where `&amp;` is markup, as it reads. */
function cssOf(html: string, el: Tree.Element): string {
  const { startTag, endTag, endOffset } = el.sourceCodeLocation!
  const written = html.slice(startTag!.endOffset, endTag?.startOffset ?? endOffset)
  if (!isInSvg(el) || !/[&<]/.test(written)) return written
  return el.childNodes.map((node) => ('value' in node ? node.value : '{}')).join('')
}

const isInSvg = (el: Tree.Element) => el.namespaceURI !== 'http://www.w3.org/1999/xhtml'

const NONE: Reading = { found: [], skipped: [], tags: [] }
/* the last answers, the newest at the end: a page asks many times about the same frame */
const KEPT_READINGS = 16
let kept = KEPT_READINGS
const readings = new Map<string, Reading>()
const HAS_SLIDERS = /data-doop-slider/i
const HAS_QUESTIONS = /data-(?:ask|refused)/i

/** How many answers to keep, 16 at least. Whoever works on many frames at once says how many: each is then
 *  read once for each HTML it has. */
export function keepReadings(count: number) {
  kept = Math.max(KEPT_READINGS, count)
  dropOldReadings()
}

function dropOldReadings() {
  for (const html of readings.keys()) {
    if (readings.size <= kept) return
    readings.delete(html)
  }
}

/** Whether `readSliders` has its answer for this HTML without reading it again. */
export const isRead = (html: string): boolean => readings.has(html) || !HAS_SLIDERS.test(html)

function findSliders(html: string): Reading {
  /* most frames have none: one look for the name, and no parse */
  if (!HAS_SLIDERS.test(html)) return NONE
  const reading = readings.get(html) ?? parseSliders(html)
  readings.delete(html)
  readings.set(html, reading)
  dropOldReadings()
  return reading
}

function parseSliders(html: string): Reading {
  const found: Found[] = []
  const skipped: SkippedSlider[] = []
  const tags: SliderTag[] = []
  const styles = [...elementsOf(parse(html, { sourceCodeLocationInfo: true }))].filter(
    (el) => el.tagName === 'style' && attrOf(el, SLIDER_ATTR) !== undefined && el.sourceCodeLocation?.startTag,
  )
  /* as written: a browser moves some elements, out of a table for one */
  styles.sort((a, b) => a.sourceCodeLocation!.startOffset - b.sourceCodeLocation!.startOffset)
  for (const el of styles) {
    const css = cssOf(html, el)
    const value = oneVariable(css)
    const name = attrOf(el, SLIDER_ATTR)!.trim()
    const slider = readSlider(el, name, css, value, found)
    tags.push({
      slider: typeof slider === 'string' ? null : slider,
      name,
      variable: value?.variable ?? null,
      why: attrOf(el, WHY_ATTR) ?? null,
      start: el.sourceCodeLocation!.startOffset,
      end: el.sourceCodeLocation!.endOffset,
      attrs: Object.fromEntries(el.attrs.map((attr) => [attr.name, attr.value])),
    })
    if (typeof slider === 'string') {
      skipped.push({ name: name || value?.variable || '', reason: slider })
      continue
    }
    /* no element is kept: it would keep the whole document with it */
    const { startTag, endTag, endOffset } = el.sourceCodeLocation!
    const attrs: Found['attrs'] = {}
    for (const { name, value } of el.attrs) {
      const place = el.sourceCodeLocation!.attrs?.[name]
      if (place) attrs[name] = { value, startOffset: place.startOffset, endOffset: place.endOffset }
    }
    const [start, end] = [startTag!.endOffset, endTag?.startOffset ?? endOffset]
    found.push({ slider, attrs, start, end, css, value: value!, escaped: isInSvg(el) })
  }
  return { found, skipped, tags }
}

/** One slider, or why it is none. */
function readSlider(
  el: Tree.Element,
  name: string,
  css: string,
  value: OneVariable | null,
  before: readonly Found[],
): Slider | string {
  const attr = (name: string) => attrOf(el, name)
  if (!name) return `it has no name in ${SLIDER_ATTR}`
  const shape = readShape(attr)
  if (typeof shape === 'string') return shape
  if (!value) return 'its <style> holds something else than one variable on :root'
  const { variable } = value
  if (!VARIABLE.test(variable)) return `its variable "${variable}" is not -- then letters, digits, - or _`
  if (before.some(({ slider }) => slider.variable === variable)) return `another slider already has ${variable}`
  const text = css.slice(value.start, value.end)
  const problem = valueProblem(shape, text)
  if (problem) return problem
  if (before.length === MAX_SLIDERS) return TOO_MANY
  const setBy = attr(SET_BY_ATTR) || null
  const written = attr(LEFT_ATTR)
  const isKnown = written !== undefined && !valueProblem(shape, written)
  const left = isKnown ? written : setBy ? null : text
  const slider: Slider = { name, variable, text, left, by: attr(BY_ATTR) || null, setBy, ...shape }
  const ask = setBy ? readAsk(slider, attr) : null
  const refused = attr(REFUSED_ATTR)
  if (ask) slider.ask = ask
  if (setBy && refused !== undefined && !valueProblem(shape, refused)) slider.refused = refused
  return slider
}

function readAsk(slider: Slider, attr: (name: string) => string | undefined): SliderAsk | null {
  const [text, why, by] = [attr(ASK_ATTR), reasonLabel(attr(ASK_WHY_ATTR)), agentLabel(attr(ASK_BY_ATTR) ?? '')]
  const at = Number(attr(ASK_AT_ATTR))
  if (text === undefined || !why || !by || !Number.isSafeInteger(at) || at <= 0) return null
  return canStandAt(slider, text) && !isSameValue(slider, text, slider.text) ? { text, why, by, at } : null
}

/** The sliders of a frame in the order they are written, twelve at most, and why any other was skipped. */
export function readSliders(html: string): { sliders: readonly Slider[]; skipped: readonly SkippedSlider[] } {
  const { found, skipped } = findSliders(html)
  return { sliders: found.map(({ slider }) => slider), skipped }
}

const TOO_MANY = `a frame has ${MAX_SLIDERS} sliders at most`

/** What an agent's write added, against the last finished version of the frame: the new variables, and the names of
 *  the new ones that nobody can pull. Null when it added none. One that a person set is never new: it was there, and
 *  the guard kept it (server/sliderGuard.ts), under the variable the agent gave it, or past the twelfth. */
export function slidersAdded(
  before: string,
  after: string,
): { added: string[]; skipped: string[]; isFull?: true } | null {
  if (!HAS_SLIDERS.test(after)) return null
  const [old, next] = [findSliders(before), findSliders(after)]
  const isKept = ({ attrs }: SliderTag) => !!attrs[SET_BY_ATTR]
  const had = new Set(old.found.map(({ slider }) => slider.variable))
  const wasSkipped = new Set(old.skipped.map(({ name, reason }) => `${name}\n${reason}`))
  const added = next.tags.flatMap((tag) =>
    tag.slider && !had.has(tag.slider.variable) && !isKept(tag) ? [tag.slider.variable] : [],
  )
  /* in the order of `skipped` */
  const broken = next.tags.filter(({ slider }) => !slider)
  const skipped = next.skipped.filter(
    ({ name, reason }, at) => !isKept(broken[at]!) && !wasSkipped.has(`${name}\n${reason}`),
  )
  if (!added.length && !skipped.length) return null
  const isFull = skipped.some(({ reason }) => reason === TOO_MANY)
  return { added, skipped: skipped.map(({ name }) => name), ...(isFull ? { isFull } : {}) }
}

/** Every `<style>` that says it is a slider, in the order they are written. */
export const sliderTags = (html: string): readonly SliderTag[] => findSliders(html).tags

/** The `<style>` of a slider written anew, as it was, or with another variable. */
export function sliderMarkup({ slider, attrs }: SliderTag, variable = slider?.variable): string {
  const written = Object.entries(attrs).map(([name, value]) => ` ${name}="${escapeAttr(value)}"`)
  return `<style${written.join('')}>:root{${variable}:${slider?.text ?? ''}}</style>`
}

/* ---- writing ---- */

interface Edit {
  start: number
  end: number
  text: string
}

function applyEdits(html: string, edits: Edit[]): string {
  const parts: string[] = []
  let at = 0
  for (const { start, end, text } of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    parts.push(html.slice(at, start), text)
    at = end
  }
  return parts.join('') + html.slice(at)
}

const escapeText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
const escapeAttr = (text: string) => escapeText(text).replaceAll('"', '&quot;').replaceAll('>', '&gt;')

/** Takes an attribute off with the space before it, unless that space keeps two others apart. */
function dropAttr(html: string, { startOffset, endOffset }: { startOffset: number; endOffset: number }): Edit {
  let start = startOffset
  while (isCssSpace(html[start - 1])) start--
  const next = html[endOffset]
  return { start, end: endOffset, text: isCssSpace(next) || next === '>' ? '' : ' ' }
}

/** What puts a value in one slider, or null when the slider does not take it. */
function writeEdits(html: string, target: Found, text: string, stamps: SliderStamps): Edit[] | null {
  const { slider, start, end, css, value, escaped } = target
  const left = stamps.left === undefined && stamps.setBy && slider.setBy === null ? slider.left : stamps.left
  if (valueProblem(slider, text) || (left != null && valueProblem(slider, left))) return null

  const safe = slider.kind === 'word' ? keptInStyle(text) : text
  const edits: Edit[] = []
  if (escaped) {
    const next = escapeText(css.slice(0, value.start) + safe + css.slice(value.end))
    if (safe !== slider.text) edits.push({ start, end, text: next })
  } else edits.push({ start: start + value.start, end: start + value.end, text: safe })

  edits.push(...stampEdits(html, target, { ...stamps, left }))
  return edits
}

/** What it takes to write these stamps in the tag of a slider, and nothing when it has them already. */
function stampEdits(html: string, { attrs }: Found, stamps: SliderStamps): Edit[] {
  const { left, by, setBy, ask, refused } = stamps
  const edits: Edit[] = []
  const added: string[] = []
  for (const [name, stamp] of [
    [LEFT_ATTR, left],
    [BY_ATTR, by],
    [SET_BY_ATTR, setBy],
    [ASK_ATTR, ask && ask.text],
    [ASK_WHY_ATTR, ask && ask.why],
    [ASK_BY_ATTR, ask && ask.by],
    [ASK_AT_ATTR, ask && String(ask.at)],
    [REFUSED_ATTR, refused],
    [WHY_ATTR, null],
  ] as const) {
    const place = attrs[name]
    if (stamp === undefined || (stamp === null && !place) || place?.value === stamp) continue
    const attr = `${name}="${escapeAttr(stamp ?? '')}"`
    if (!place) added.push(` ${attr}`)
    else if (stamp === null) edits.push(dropAttr(html, place))
    else edits.push({ start: place.startOffset, end: place.endOffset, text: attr })
  }
  const last = Math.max(...Object.values(attrs).map((attr) => attr.endOffset))
  if (added.length) edits.push({ start: last, end: last, text: added.join('') })
  return edits
}

/* ---- what an agent writes ---- */

const MAX_AGENT_NAME = 60
export const MAX_REASON = 120

/** A text on one line, cut at so many characters and never inside one that is made of several. */
function label(text: string, most: number): string | null {
  let kept = ''
  let count = 0
  for (const { segment } of new Intl.Segmenter().segment(plainText(text).replace(/\s+/g, ' ').trim())) {
    count += [...segment].length
    if (count > most) break
    kept += segment
  }
  return kept.trim() || null
}

export const agentLabel = (name: string) => label(name, MAX_AGENT_NAME)

/* what turns the order of the letters round would hide what a reason says */
export const reasonLabel = (why: string | null | undefined) =>
  label((why ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ''), MAX_REASON)

/** What a slider has now, to write it again as it is. */
export const stampsOf = ({ attrs, slider }: SliderTag): Required<SliderStamps> => ({
  left: attrs[LEFT_ATTR] ?? null,
  by: attrs[BY_ATTR] ?? null,
  setBy: attrs[SET_BY_ATTR] ?? null,
  ask: slider?.ask ?? null,
  refused: slider?.refused ?? null,
})

/** The frame with what `change` says of each slider. One that does not take its new value stays as it was. */
export function editSliders(
  html: string,
  change: (slider: Slider) => (SliderStamps & { text?: string }) | undefined,
): string {
  const edits = findSliders(html).found.flatMap((target) => {
    const { text, ...stamps } = change(target.slider) ?? {}
    if (text === undefined) return stampEdits(html, target, stamps)
    return writeEdits(html, target, text, stamps) ?? []
  })
  return edits.length ? applyEdits(html, edits) : html
}

const STAMP_IN_TAG = new RegExp([WHY_ATTR, ...STAMP_ATTRS].join('|'), 'i')

/** A browser reads the first of two attributes with one name. Taking that one off would bring the
 *  second to life, so a tag that repeats one of these is written again with one of each. */
export function withoutRepeatedStamps(html: string): string {
  const edits = findSliders(html).found.flatMap(({ attrs, start }) => {
    const places = Object.values(attrs).sort((a, b) => a.startOffset - b.startOffset)
    const tagStart = html.lastIndexOf('<', places[0]!.startOffset)
    let rest = ''
    let at = tagStart
    for (const { startOffset, endOffset } of places) {
      rest += html.slice(at, startOffset)
      at = endOffset
    }
    rest += html.slice(at, start)
    if (!STAMP_IN_TAG.test(rest)) return []
    const written = Object.entries(attrs).map(([name, { value }]) => ` ${name}="${escapeAttr(value)}"`)
    return [{ start: tagStart, end: start, text: `<style${written.join('')}>` }]
  })
  return edits.length ? applyEdits(html, edits) : html
}

const SET_BY_TEXT = /(?<![\w-])data-set-by[ \t\r\n\f]*=[ \t\r\n\f]*(?:"[^"<>]*"?|'[^'<>]*'?|[^ \t\r\n\f"'<>]*)/gi

/** The frame as an agent reads it: who set a value is an account, and no agent has to know its id.
 *  It is taken out of the text, by its name. What is asked is in words beside the HTML
 *  (server/sliderReading.ts). The server puts both back when the agent writes the frame
 *  (server/sliderGuard.ts). */
export function withoutSetBy(html: string): string {
  const read = /data-(?:ask|refused)/i.test(html) ? editSliders(html, () => ({ ask: null, refused: null })) : html
  const edits = Array.from(read.matchAll(SET_BY_TEXT), ({ 0: found, index }) =>
    dropAttr(read, { startOffset: index, endOffset: index + found.length }),
  )
  return edits.length ? applyEdits(read, edits) : read
}

/** The frame with a value in the slider of this variable, and not one other character of it
 *  changed. `text` is the text of the variable: from `textFor`, or an old one to give back as it
 *  was. The first value a person sets keeps the agent's in `data-left`. Null, and nothing to save,
 *  when the slider is gone or does not take this value. */
export function writeSlider(html: string, variable: string, text: string, stamps: SliderStamps = {}): string | null {
  const target = findSliders(html).found.find(({ slider }) => slider.variable === variable)
  const edits = target && writeEdits(html, target, text, stamps)
  return edits ? applyEdits(html, edits) : null
}

/* ---- two versions of one frame ---- */

const KIND_ATTRS = ['data-kind', 'data-options']

/** The frame without the values of its sliders and without who set them. */
function withoutValues(html: string, found: readonly Found[]): string {
  return applyEdits(
    html,
    found.flatMap(({ attrs, start, end, css, value, escaped }) => [
      escaped
        ? { start, end, text: css.slice(0, value.start) + css.slice(value.end) }
        : { start: start + value.start, end: start + value.end, text: '' },
      ...STAMP_ATTRS.flatMap((name) => (attrs[name] ? [dropAttr(html, attrs[name])] : [])),
    ]),
  )
}

/** The frame with everything its sliders are but their values: two that differ by a value or by who
 *  set it read the same, two that differ by an end or an option do not. */
export const withoutSliderValues = (html: string) => withoutValues(html, findSliders(html).found)

/** Whether two versions of a frame are the same but for the values of their sliders. */
export function differBySlidersAlone(a: string, b: string): boolean {
  const [inA, inB] = [findSliders(a).found, findSliders(b).found]
  return inA.length > 0 && inA.length === inB.length && withoutValues(a, inA) === withoutValues(b, inB)
}

/** The frame without what is asked about its sliders: nothing one sees in the drawing. */
export function withoutQuestions(html: string): string {
  if (!HAS_QUESTIONS.test(html)) return html
  return editSliders(html, () => ({ ask: null, refused: null }))
}

/** Whether they are the same but for what is asked about their sliders. */
export const differByQuestionsAlone = (a: string, b: string): boolean =>
  a !== b && withoutQuestions(a) === withoutQuestions(b)

/** The HTML a person saves, with the questions as the frame has them: a page that is late, or a copy, never
 *  brings back an old one. A slider that changed has none any more. In `givenBack` are the variables of
 *  the sliders that ⌘Z puts back as they were, with what was asked. */
export function withQuestionsOf(html: string, current: string, givenBack: readonly string[] = []): string {
  if (!HAS_QUESTIONS.test(html) && !HAS_QUESTIONS.test(current)) return html
  const now = findSliders(current).found
  return editSliders(html, ({ variable, text, setBy, ask, refused }) => {
    if (givenBack.includes(variable)) return { ask: ask ?? null, refused: refused ?? null }
    const same = now.find(
      ({ slider }) => slider.variable === variable && slider.text === text && slider.setBy === setBy,
    )
    return { ask: same?.slider.ask ?? null, refused: same?.slider.refused ?? null }
  })
}

/** The frame with the values that its sliders have in `source`, and who set them. A slider that is
 *  not in both, or that does not take the value, stays as it is. `only` names one variable. */
export function withSlidersOf(html: string, source: string, only?: string): string {
  const sources = findSliders(source).found
  if (!sources.length) return html
  const edits: Edit[] = []
  for (const target of findSliders(html).found) {
    const { variable, text } = target.slider
    const from = sources.find(({ slider }) => slider.variable === variable)
    if (!from || (only !== undefined && only !== variable)) continue
    const stamp = (name: string) => from.attrs[name]?.value ?? null
    if (text === from.slider.text && STAMP_ATTRS.every((name) => (target.attrs[name]?.value ?? null) === stamp(name)))
      continue
    const { ask = null, refused = null } = from.slider
    const stamps = { left: stamp(LEFT_ATTR), by: stamp(BY_ATTR), setBy: stamp(SET_BY_ATTR), ask, refused }
    edits.push(...(writeEdits(html, target, from.slider.text, stamps) ?? []))
  }
  return edits.length ? applyEdits(html, edits) : html
}

/** One slider's `<style>` as a live document holds it. */
export interface SliderStyle {
  name: string
  variable: string
  css: string
  /** what says which values it takes; null: the attribute is not there */
  kind: Record<string, string | null>
  stamps: Record<string, string | null>
}

export function sliderStyles(html: string): SliderStyle[] {
  return findSliders(html).found.map(({ slider, css, attrs }) => {
    const read = (names: string[]) => Object.fromEntries(names.map((name) => [name, attrs[name]?.value ?? null]))
    return { name: slider.name, variable: slider.variable, css, kind: read(KIND_ATTRS), stamps: read(STAMP_ATTRS) }
  })
}

/** The frame as it leaves Diazo: it looks the same, each value stays in its `<style>`, and
 *  what is only there for Diazo is gone, from a broken slider too. */
export function withoutSliderMarks(html: string): string {
  if (!/data-doop-(?:slider|grip)/i.test(html)) return html
  /* by offset: a browser makes several elements of one badly closed tag */
  const edits = new Map<number, Edit>()
  for (const el of elementsOf(parse(html, { sourceCodeLocationInfo: true }), true)) {
    const isSlider = el.tagName === 'style' && attrOf(el, SLIDER_ATTR) !== undefined
    for (const [name, place] of Object.entries(el.sourceCodeLocation?.attrs ?? {}))
      if (name === GRIP_ATTR || (isSlider && SLIDER_ATTRS.has(name)))
        edits.set(place.startOffset, dropAttr(html, place))
  }
  return applyEdits(html, [...edits.values()])
}
