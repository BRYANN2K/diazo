import { GRIP_ATTR, readSliders, SLIDER_ATTR, type SkippedSlider, type Slider } from '../shared/sliders.ts'
import type { Canvas, Frame } from '../shared/types.ts'
import { isCanvasElement, isOnComponentsPage } from './reuseNotes.ts'

/** What an agent hears about the sliders of a frame it has just written whole: one note at a time,
 *  and only when there is something to do. The frame is saved either way. */

const FEWEST = 3
const MOST = 5
const MAX_QUOTED = 160
const COUNT_WORDS = ['none', 'one', 'two']

const clip = (text: string) => (text.length > MAX_QUOTED ? `${[...text].slice(0, MAX_QUOTED).join('')}…` : text)

/** A page that comes from somewhere else: a website, a repository, a synced or a live app. */
const IMPORTED =
  /<meta\b[^>]*\bname\s*=\s*["']?(?:doop-import-source|doop-github-screen|doop-sync-page|doop-live|doop-live-snapshot)["'\s/>]/i

const comesWithSliders = (canvas: Canvas, frame: Frame) =>
  !isCanvasElement(frame) && !IMPORTED.test(frame.html) && !isOnComponentsPage(canvas, frame)

export function sliderNotes(canvas: Canvas, frame: Frame, { isNew }: { isNew: boolean }): string[] {
  if (frame.demo) return []
  const { sliders, skipped } = readSliders(frame.html)
  const note =
    brokenNote(skipped) ??
    tokenNote(canvas, sliders) ??
    unusedNote(frame.html, sliders) ??
    countNote(sliders.length, isNew && comesWithSliders(canvas, frame))
  return note ? [`SLIDERS: ${note}`] : []
}

function brokenNote([first, ...others]: readonly SkippedSlider[]): string | undefined {
  if (!first) return undefined
  const name = first.name ? `“${clip(first.name)}”` : 'one of them'
  const more = others.length ? ` ${others.length} more ${others.length === 1 ? 'is' : 'are'} skipped too.` : ''
  return `${name} is skipped: ${clip(first.reason)}.${more} Mend it with edit_frame_html.`
}

function tokenNote(canvas: Canvas, sliders: readonly Slider[]): string | undefined {
  const taken = sliders.find(({ variable }) => canvas.tokens?.some((token) => token.name === variable))
  if (!taken) return undefined
  return `“${clip(taken.name)}” has the name of a token of the canvas, ${taken.variable}, so this frame stops following that token. Give the slider a variable of its own, and set the token from it on body.`
}

function unusedNote(html: string, sliders: readonly Slider[]): string | undefined {
  if (!sliders.length) return undefined
  const isRead = readerOf(html)
  const unused = sliders.find(({ variable }) => !isRead(variable))
  if (!unused) return undefined
  return `nothing in the frame reads ${clip(unused.variable)}, so “${clip(unused.name)}” changes nothing. Read it in the drawing with var(${clip(unused.variable)}), or take the slider off.`
}

/** Says of a variable whether the drawing reads it: named anywhere but in a declaration of its own, so in
 *  var(), in a style() query or in a script. */
export function readerOf(html: string): (variable: string) => boolean {
  const drawing = html
    .replace(new RegExp(`<style\\b[^>]*\\b${SLIDER_ATTR}\\b[^>]*>[^]*?</style>`, 'gi'), '')
    .replace(new RegExp(`\\s${GRIP_ATTR}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)`, 'gi'), '')
    .replace(/<!--[^]*?-->/g, '')
  /* a script that puts the name together: nobody can say which ones it reads */
  if (/["'`]--(?:["'`]|\$\{)/.test(drawing)) return () => true
  return (variable) =>
    new RegExp(`(?<![\\w-])${variable}(?![\\w-])(?!\\s*:)`).test(drawing) ||
    new RegExp(`\\bstyle\\(\\s*${variable}\\s*:`).test(drawing)
}

function countNote(count: number, comesWithThem: boolean): string | undefined {
  if (count > MOST)
    return `this frame has ${count}. Keep the three to five that one would want most, unless somebody asked for more.`
  if (count >= FEWEST || !comesWithThem) return undefined
  return `this new frame has ${COUNT_WORDS[count]}. Leave three to five for a hand to dose, made for this drawing, as “Sliders” says: edit_frame_html adds them without drawing it again.`
}
