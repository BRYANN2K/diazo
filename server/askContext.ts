import { parse } from 'parse5'
import {
  contextFrameIds,
  MAX_ATTACHMENTS,
  MAX_CONTEXT_FRAMES,
  MAX_CONTEXT_PAGES,
  type AskContext,
  type AskElement,
  type AskTarget,
} from '../shared/askContext.ts'
import { elementIdOf } from '../shared/elementId.ts'
import { canvasPages, framePageId, pageFrames } from '../shared/pages.ts'
import type { Canvas, Frame } from '../shared/types.ts'
import { resolveElement } from './elementIds.ts'
import { attr, classes, itemText, outerHtml, type Element } from './libraryDom.ts'
import { store } from './store.ts'

/**
 * What a person pointed at when they asked (shared/askContext.ts): checked
 * against the canvas as it comes in, then told to the agent as the canvas is
 * when the work starts, which may be long after.
 */

const MAX_SELECTOR_CHARS = 1_000
const MAX_LABEL_CHARS = 60
const MAX_ELEMENT_HTML = 1_500

/** A context the caller has to fix (a 400): it names what is wrong. */
export class AskContextError extends Error {
  constructor(
    message: string,
    /** the ids that are not on this canvas, for a composer to drop */
    readonly missing: readonly string[] = [],
  ) {
    super(message)
  }
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

function idList(value: unknown, what: string, max: number): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string' && id))
    throw new AskContextError(`context.${what} is a list of ids`)
  const ids = [...new Set(value as string[])]
  if (ids.length > max) throw new AskContextError(`an ask carries at most ${max} ${what}`)
  return ids
}

/** The targets these ids name on this canvas; one that is not there refuses
 *  the ask, whether it is gone or on another canvas. */
function targets(ids: readonly string[], what: string, find: (id: string) => AskTarget | undefined): AskTarget[] {
  const found = ids.map((id) => ({ id, target: find(id) }))
  const missing = found.filter(({ target }) => !target).map(({ id }) => id)
  if (missing.length) throw new AskContextError(`not on this canvas: ${what} ${missing.join(', ')}`, missing)
  return found.flatMap(({ target }) => (target ? { id: target.id, name: target.name } : []))
}

function elementAt(html: string, selector: string): Element | undefined {
  return resolveElement(parse(html), selector)
}

/** An element as the Layers panel names it: its own name, its text, or its
 *  tag with its id or first class. */
function elementLabel(el: Element): string {
  const named = attr(el, 'data-doop-name')?.trim() || attr(el, 'data-name')?.trim()
  if (named) return clip(named, MAX_LABEL_CHARS)
  const leaf = !el.childNodes.some((node) => 'tagName' in node)
  const text = leaf ? itemText(el) : ''
  if (text) return clip(text, MAX_LABEL_CHARS)
  const id = attr(el, 'id')
  const [first] = classes(el)
  return clip(el.tagName + (id ? `#${id}` : first ? `.${first}` : ''), MAX_LABEL_CHARS)
}

function elementOf(value: unknown, frameOn: (id: string) => Frame | undefined): AskElement | undefined {
  if (value === undefined || value === null) return undefined
  const { frameId, selector } = (typeof value === 'object' ? value : {}) as Record<string, unknown>
  const path = typeof selector === 'string' ? selector.trim() : ''
  if (typeof frameId !== 'string' || !path || path.length > MAX_SELECTOR_CHARS)
    throw new AskContextError('context.element names a frame and a selector')
  const [frame] = targets([frameId], 'frame', frameOn)
  const el = elementAt(frameOn(frame!.id)!.html, path)
  /* an id is written into the saved HTML before it is given out: not there, the
     element was deleted, and the ask is about nothing */
  if (!el && elementIdOf(path)) throw new AskContextError('the element is no longer in the frame', [path])
  /* a script may have made it: the saved HTML does not hold it, the person
     still saw it, so it goes by the last step of its path */
  const label = el ? elementLabel(el) : clip(path.split('>').at(-1)!.trim(), MAX_LABEL_CHARS)
  return { frameId, selector: path, label }
}

/** The context a request sends, checked: every frame and page is on this
 *  canvas now, within the caps. Undefined when it points at nothing. */
export function checkAskContext(canvas: Canvas, input: unknown): AskContext | undefined {
  if (input === undefined || input === null) return undefined
  if (typeof input !== 'object' || Array.isArray(input)) throw new AskContextError('context is an object')
  const raw = input as Record<string, unknown>
  const frameOn = (id: string) => canvas.frames.find((frame) => frame.id === id)
  const pageOn = (id: string) => canvasPages(canvas).find((page) => page.id === id)
  const element = elementOf(raw.element, frameOn)
  const frames = targets(idList(raw.frames, 'frames', MAX_CONTEXT_FRAMES), 'frame', frameOn)
  const pages = targets(idList(raw.pages, 'pages', MAX_CONTEXT_PAGES), 'page', pageOn)
  const attachments = targets(idList(raw.attachments, 'attachments', MAX_ATTACHMENTS), 'frame', frameOn)
  if (!element && !frames.length && !pages.length && !attachments.length) return undefined
  return {
    ...(frames.length ? { frames } : {}),
    ...(element ? { element } : {}),
    ...(pages.length ? { pages } : {}),
    ...(attachments.length ? { attachments } : {}),
  }
}

/** The page the person was on: the one of the first frame they pointed at,
 *  else the first page they named. */
export function contextPage(canvasId: string, context: AskContext | undefined): string | undefined {
  const canvas = store.getCanvas(canvasId)
  if (!canvas || !context) return undefined
  const frame = contextFrameIds(context)
    .map((id) => store.getFrame(id))
    .find((f) => f?.canvasId === canvasId)
  if (frame) return framePageId(canvas, frame)
  return context.pages?.find(({ id }) => canvasPages(canvas).some((page) => page.id === id))?.id
}

/* ---- as the agent reads it ---- */

/** A frame in the agent's words, as it is now, or that it is gone. */
export function describeTarget({ id, name }: AskTarget): string {
  const frame = store.getFrame(id)
  const canvas = frame && store.getCanvas(frame.canvasId)
  if (!frame || !canvas) return `frame ${id} ("${name}"), deleted since`
  const page = canvasPages(canvas).find((p) => p.id === framePageId(canvas, frame))
  return `frame ${id} ("${frame.name}", ${Math.round(frame.width)}×${Math.round(frame.height)}${page ? `, page "${page.name}"` : ''})`
}

function describeElement({ frameId, selector, label }: AskElement): string {
  const frame = store.getFrame(frameId)
  if (!frame) return `the element "${label}" of frame ${frameId}, deleted since`
  const el = elementAt(frame.html, selector)
  const line = `the element "${label}", \`${selector}\`, in ${describeTarget(frame)}: the request is about this element`
  if (!el) return `${line} (it is not in the frame's saved HTML: changed since, or made by a script)`
  return `${line}\n    its HTML: ${clip(outerHtml(el).replace(/\s+/g, ' '), MAX_ELEMENT_HTML)}`
}

function describePage(canvas: Canvas | undefined, { id, name }: AskTarget): string {
  const page = canvas && canvasPages(canvas).find((p) => p.id === id)
  if (!canvas || !page) return `page ${id} ("${name}"), deleted since`
  const frames = pageFrames(canvas, id).filter((frame) => !frame.demo)
  return `page ${id} ("${page.name}"), ${frames.length} frame${frames.length === 1 ? '' : 's'}`
}

/** What the person pointed at, one line each; none for an ask in words only. */
export function contextLines(canvasId: string, context: AskContext | undefined): string[] {
  if (!context) return []
  const canvas = store.getCanvas(canvasId)
  return [
    ...(context.element ? [describeElement(context.element)] : []),
    ...(context.frames ?? []).map(describeTarget),
    ...(context.pages ?? []).map((page) => describePage(canvas, page)),
    ...(context.attachments ?? []).map(
      (image) =>
        `an attached reference image, on the canvas as ${describeTarget(image)}: source material, leave it as it is`,
    ),
  ]
}

/** The same, under the line it came with. */
export function contextNote(canvasId: string, context: AskContext | undefined): string {
  const lines = contextLines(canvasId, context)
  return lines.length ? `\n  They pointed at:\n${lines.map((line) => `  - ${line}`).join('\n')}` : ''
}
