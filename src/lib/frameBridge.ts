/**
 * The parent's line to a frame's sandboxed document. FrameView registers
 * each iframe's window when its runtime reports ready; anything else on the
 * page (the element properties panel) reaches the live document through
 * these calls instead of holding an iframe ref of its own.
 */
import { isShownAnotherPage } from './pageShown'
import type { Backdrop } from './backdrop'
import type { DropTarget, FlowPlacement } from './layers'
import type { Interaction } from '../../shared/prototype'
import type { TextFormatCommand } from './richText'
import { isStandIn } from './frameStandIns'
import { sliderStyles } from '../../shared/sliders'

export interface LayoutDrop {
  target: DropTarget
  styles: FlowPlacement
  container: ElementInfo['rect']
  line: ElementInfo['rect']
  /** the drop leaves the element's parent: only then is the container marked */
  reparent?: boolean
  /** what the line is drawn on, and what is behind the container */
  backdrop: Backdrop
  containerBackdrop: Backdrop
}

export async function elementMoveTarget(frameId: string, selector: string, x: number, y: number) {
  const reply = await requestFrame(frameId, 'doop:move-target', { selector, x, y })
  return reply?.result as { free: boolean; drop: LayoutDrop | null } | undefined
}

/** Where a block dragged in from outside the frame would land at a design
 *  point: the slot between elements a moved layer is offered. */
export async function insertDropTarget(frameId: string, x: number, y: number) {
  const reply = await requestFrame(frameId, 'doop:insert-target', { x, y })
  return reply?.result as { free: boolean; drop: LayoutDrop | null } | undefined
}

/** The runtime's summary of one element: computed styles resolved to what
 *  the Design panel shows, plus the inline styles the element already carries.
 *  Mirrors `inspect()` in frameRuntime.ts — keep the two in lockstep. */
export interface ElementInfo {
  tag: string
  id: string
  classes: string[]
  parent: {
    tag: string
    id: string
    className: string
    display: string
    flexDirection: string
    writingMode: string
  } | null
  /** Nearest ancestor with a layout box, skipping display: contents wrappers. */
  layoutParent?: { display: string; flexDirection: string; writingMode: string } | null
  /** 1-based place among the parent's children, and how many there are */
  index: number
  count: number
  inline: Record<string, string>
  hasText: boolean
  rect: { x: number; y: number; width: number; height: number }
  /** Rendered bounds relative to the parent's border box, in frame pixels. */
  geometry: {
    x: number
    y: number
    rotation: number | null
    scaleX: number
    scaleY: number
    enabled: boolean
    canAlign: boolean
  }
  /** rendered box over layout box: the element's own and inherited scale */
  scale: { x: number; y: number }
  /** the rendered box before the element's own turn, which `rect` (its
   *  bounds) grows past; the selection furniture is drawn on this box */
  box?: { width: number; height: number }
  /** what a mark over the element itself is on */
  ground?: Backdrop
  position: string
  display: string
  flexDirection: string
  flexWrap: string
  justifyContent: string
  alignItems: string
  writingMode: string
  width: number | null
  height: number | null
  widthValue: string
  heightValue: string
  flexGrow: number
  boxSizing: string
  /** Unrounded computed padding and border sums, for content-box sizing. */
  boxExtras: { width: number; height: number }
  aspectRatio: string
  naturalAspectRatio: number | null
  minWidth: string
  rowGap: number | null
  columnGap: number | null
  padding: [number | null, number | null, number | null, number | null]
  opacity: number | null
  visibility: string
  clipsContent: boolean
  backgroundColor: string
  image: { kind: 'img' | 'background'; src: string; size: string; repeat: string } | null
  /** top, right, bottom, left */
  borderWidths: [number | null, number | null, number | null, number | null]
  /** style and colour of the first side that draws */
  borderStyle: string
  borderColor: string
  borderRadius: number | null
  color: string
  fontSize: number | null
  fontWeight: string
  fontFamily: string
  /** Text properties whose runs disagree (the selected run's while editing,
   *  else the whole layer's); the Design panel shows "Mixed" for them. */
  textMixed?: Partial<Record<'fontFamily' | 'fontSize' | 'fontWeight' | 'color', boolean>>
  /** Font faces declared by this frame, including linked web fonts. */
  fontFamilies: string[]
  textAlign: string
  direction: string
  /** the start of its live markup, as the server compares it before it gives an id */
  snippet?: string
}

/** Inline style changes: a null or empty value removes the property. */
export type StylePatch = Record<string, string | null>

export type GeometryEdit =
  | { kind: 'position'; axis: 'x' | 'y'; value: number }
  /** Move both axes together to a rendered position in frame pixels. */
  | { kind: 'move'; x: number; y: number }
  | { kind: 'align'; axis: 'x' | 'y'; edge: 'start' | 'center' | 'end' }
  | { kind: 'rotate'; value: number }
  | { kind: 'flip'; axis: 'x' | 'y' }
  | { kind: 'nudge'; dx: number; dy: number }

export function nudgeElements(frameId: string, selectors: string[], dx: number, dy: number) {
  return requestFrame(frameId, 'doop:nudge', { selectors, dx, dy })
}

export function settleFrames() {
  /* an ⌥ drag's stand-in is never written, so there is nothing of it to wait for */
  return Promise.all(
    [...windows.keys()]
      .filter((frameId) => !isStandIn(frameId))
      .map((frameId) => requestFrame(frameId, 'doop:settle', {})),
  )
}

export async function editElementGeometry(
  frameId: string,
  selector: string,
  edit: GeometryEdit,
): Promise<ElementInfo | null> {
  return infoOf(await requestFrame(frameId, 'doop:geometry', { selector, edit }))
}

/* A request `doop:<name>` is answered by `doop:<name>-result` carrying the
   same reqId — the convention every runtime request already follows. */
interface PendingAsk {
  win: Window
  replyType: string
  resolve: (reply: Record<string, unknown>) => void
}

const REPLY_TIMEOUT_MS = 2000

const windows = new Map<string, Window>()
/* ⌘Y outline mode, which a frame mounted later picks up when it registers */
let outlines = false
/* the slider values a frame shows without having them, picked up the same way */
const tunes = new Map<string, SliderTexts>()
/* who waits for a frame to look as it is saved, by frame */
const untuned = new Map<string, Set<() => void>>()
const changeListeners = new Map<string, Set<() => void>>()
const selectionListeners = new Map<string, Set<() => void>>()
/* who follows the things that the sliders of a frame move */
interface GripFollower {
  names: string[]
  onMove: (grips: FrameGrips) => void
}
const gripFollowers = new Map<string, GripFollower>()
const pending = new Map<number, PendingAsk>()
let nextReq = 0
let listening = false

function listen() {
  if (listening) return
  listening = true
  window.addEventListener('message', (ev: MessageEvent) => {
    const data = ev.data as { type?: string; reqId?: number } | null
    if (data?.type === 'doop:frame-updated' || data?.type === 'doop:text-selection') {
      const listeners = data.type === 'doop:frame-updated' ? changeListeners : selectionListeners
      for (const [frameId, win] of windows) {
        /* a page shown for a moment is nobody's to read */
        if (ev.source === win && !isShownAnotherPage(frameId)) listeners.get(frameId)?.forEach((cb) => cb())
      }
      return
    }
    if (data?.type === 'doop:grips-moved') {
      for (const [frameId, win] of windows)
        if (ev.source === win && !isShownAnotherPage(frameId)) gripFollowers.get(frameId)?.onMove(readGrips(ev.data))
      return
    }
    if (typeof data?.type !== 'string' || typeof data.reqId !== 'number') return
    const ask = pending.get(data.reqId)
    /* the reply must come from the window that was asked — request ids are
       predictable, so another frame's script could otherwise answer for it */
    if (!ask || ask.replyType !== data.type || ev.source !== ask.win) return
    pending.delete(data.reqId)
    ask.resolve(data)
  })
}

export function registerFrameWindow(frameId: string, win: Window) {
  windows.set(frameId, win)
  if (outlines) win.postMessage({ type: 'doop:outlines', on: true }, '*')
  const values = tunes.get(frameId)
  if (values) win.postMessage({ type: 'doop:tune', values }, '*')
  const follower = gripFollowers.get(frameId)
  if (follower) askGrips(frameId, follower)
  changeListeners.get(frameId)?.forEach((cb) => cb())
}

/** Whether the frame has a live document to ask: a frame off screen has none
 *  (`lib/frameCulling.ts`), nor does one whose runtime has not reported ready. */
export function hasFrameWindow(frameId: string): boolean {
  return windows.has(frameId)
}

export function unregisterFrameWindow(frameId: string, win: Window) {
  if (windows.get(frameId) !== win) return
  windows.delete(frameId)
  shownDocuments.delete(frameId)
}

/* The HTML each frame's runtime has acknowledged showing; absent while a
   newer document is still on its way there. */
const shownDocuments = new Map<string, string>()
const documentListeners = new Map<string, Set<() => void>>()

/** Record what the frame's runtime shows: the acknowledged HTML, or null
 *  once a newer document has been posted and not yet acknowledged. */
export function noteFrameDocument(frameId: string, html: string | null) {
  if (html === null) shownDocuments.delete(frameId)
  else shownDocuments.set(frameId, html)
  documentListeners.get(frameId)?.forEach((cb) => cb())
}

/** Resolve true once the frame's runtime shows `html`, false if it does not
 *  within `timeoutMs`. The store can run ahead of the frame's
 *  throttled render, and a hit test on the older document would name its
 *  elements, not the ones `html` has in those places. */
export function frameShows(frameId: string, html: string, timeoutMs = REPLY_TIMEOUT_MS): Promise<boolean> {
  if (shownDocuments.get(frameId) === html) return Promise.resolve(true)
  return new Promise((resolve) => {
    const set = documentListeners.get(frameId) ?? new Set()
    documentListeners.set(frameId, set)
    const done = (shown: boolean) => {
      window.clearTimeout(timer)
      set.delete(check)
      if (set.size === 0 && documentListeners.get(frameId) === set) documentListeners.delete(frameId)
      resolve(shown)
    }
    const check = () => {
      if (shownDocuments.get(frameId) === html) done(true)
    }
    const timer = window.setTimeout(() => done(false), timeoutMs)
    set.add(check)
  })
}

/** Re-read after the runtime registers, renders HTML, or loads font faces.
 *  Store updates can precede the frame's throttled render. */
export function onFrameChange(frameId: string, cb: () => void): () => void {
  return subscribe(changeListeners, frameId, cb)
}

/** Re-read when the text selected inside an edited element changes: the
 *  Design panel's text fields show and edit the selected run. */
export function onTextSelection(frameId: string, cb: () => void): () => void {
  return subscribe(selectionListeners, frameId, cb)
}

function subscribe(listeners: Map<string, Set<() => void>>, frameId: string, cb: () => void): () => void {
  listen()
  const set = listeners.get(frameId) ?? new Set()
  set.add(cb)
  listeners.set(frameId, set)
  return () => {
    set.delete(cb)
    if (set.size === 0) listeners.delete(frameId)
  }
}

/** Post `{ type, ...payload }` to the frame and resolve with its reply, or
 *  null when the frame is not registered or never answers. */
export function requestFrame(
  frameId: string,
  type: `doop:${string}`,
  payload: Record<string, unknown>,
  timeoutMs = REPLY_TIMEOUT_MS,
): Promise<Record<string, unknown> | null> {
  const win = windows.get(frameId)
  if (!win) return Promise.resolve(null)
  listen()
  nextReq += 1
  const reqId = nextReq
  return new Promise((resolve) => {
    pending.set(reqId, { win, replyType: `${type}-result`, resolve })
    win.postMessage({ ...payload, type, reqId }, '*')
    /* a frame that unloads mid-request would leave the promise hanging */
    window.setTimeout(() => {
      if (pending.delete(reqId)) resolve(null)
    }, timeoutMs)
  })
}

/* a snapshot reads every canvas and blob image; a big one takes longer than
   a hit test */
const SNAPSHOT_TIMEOUT_MS = 15_000

export interface FrameSnapshot {
  /** the live document with what an image export needs captured in (canvas
   *  pixels, picked image sources, CSSOM rules); null when the runtime
   *  could not read it all (a tainted canvas) */
  html: string | null
}

/** The frame's document as the runtime shows it, or null when the frame
 *  is not mounted. A mounted frame that does not answer in time counts as
 *  one that could not be read, never as unmounted: its saved HTML would
 *  render without what the runtime shows. */
export async function snapshotFrame(frameId: string): Promise<FrameSnapshot | null> {
  if (!windows.has(frameId)) return null
  const reply = await requestFrame(frameId, 'doop:snapshot', {}, SNAPSHOT_TIMEOUT_MS)
  return { html: typeof reply?.html === 'string' ? reply.html : null }
}

/* the runtime's replies carry the element summary under `info` */
function infoOf(reply: Record<string, unknown> | null): ElementInfo | null {
  return reply && typeof reply.info === 'object' ? (reply.info as ElementInfo | null) : null
}

/** What ⌥ measures from the picked elements: their boxes (the primary's
 *  first), the box around the primary, and what sits at the design point when
 *  that is none of them. */
export interface ElementMeasure {
  rects: ElementInfo['rect'][]
  parent: ElementInfo['rect']
  over: ElementInfo['rect'] | null
  /** what is behind the first picked element */
  backdrop: Backdrop
}

/** Null when the selector no longer resolves or the frame is not mounted. */
export async function measureElement(
  frameId: string,
  selector: string,
  at: { x: number; y: number },
  selected: string[],
): Promise<ElementMeasure | null> {
  const reply = await requestFrame(frameId, 'doop:measure', { selector, x: at.x, y: at.y, selected })
  return (reply?.measure as ElementMeasure | null | undefined) ?? null
}

/** What a layer added to the frame's body stands on; null when it cannot be known. */
export async function frameBackdrop(frameId: string): Promise<Backdrop> {
  const reply = await requestFrame(frameId, 'doop:behind', {})
  return (reply?.backdrop as Backdrop | undefined) ?? null
}

/** Computed properties of the element, or null when the selector no longer resolves. */
export async function inspectElement(frameId: string, selector: string): Promise<ElementInfo | null> {
  return infoOf(await requestFrame(frameId, 'doop:inspect', { selector }))
}

/** The lint snapshot the frame's live document yields, or null when the
 *  frame is not mounted or the collector failed. A value under a hand is not
 *  in the document that is scored, so the snapshot waits until it is let go. */
export async function slopSnapshotOf(frameId: string) {
  await looksAsSaved(frameId)
  const reply = await requestFrame(frameId, 'doop:slop-snapshot', {})
  return reply && reply.snapshot && typeof reply.snapshot === 'object'
    ? (reply.snapshot as import('../../shared/slopRules').SlopSnapshot)
    : null
}

/** Write inline styles onto the element. The runtime saves the edited
 *  document through the frame's normal edit path and answers with the
 *  element's fresh properties. */
/** `uniformText` makes the patch's type the whole layer's: the inline runs
 *  under it drop their own values, and <b> / <i> / <u> runs their formatting. */
export async function styleElement(
  frameId: string,
  selector: string,
  styles: StylePatch,
  { uniformText = false }: { uniformText?: boolean } = {},
): Promise<ElementInfo | null> {
  return infoOf(await requestFrame(frameId, 'doop:style', { selector, styles, uniformText }))
}

/** Replace image content through the same live edit/undo path as styles. */
export async function replaceElementImage(
  frameId: string,
  selector: string,
  image: NonNullable<ElementInfo['image']>,
  url: string,
): Promise<ElementInfo | null> {
  return infoOf(await requestFrame(frameId, 'doop:replace-image', { selector, image, url }))
}

/** One element with interactions, as the frame runtime reports it. */
export interface ScannedHotspot {
  selector: string
  rect: ElementInfo['rect']
  interactions: Interaction[]
}

/** Every element of the live document that carries prototype interactions,
 *  including ones a script created; empty when the frame is not mounted. */
export async function scanHotspots(frameId: string): Promise<ScannedHotspot[]> {
  const reply = await requestFrame(frameId, 'doop:proto-scan', {})
  return Array.isArray(reply?.items) ? (reply.items as ScannedHotspot[]) : []
}

/** Preview a whole scrub locally, then save once or restore its original CSS.
 *  `followers` (a `begin` only) are the rest of a multi-pick: a `move` of the
 *  element carries them by the same delta, and a cancel puts them back too. */
export async function styleGesture(
  frameId: string,
  selector: string,
  phase: 'begin' | 'commit' | 'cancel',
  followers: string[] = [],
): Promise<ElementInfo | null> {
  return infoOf(await requestFrame(frameId, 'doop:style-gesture', { selector, phase, followers }))
}

/** Toggle a text format over whole layers, as ⌘B does with a text layer
 *  selected. Resolves with the layers' selectors afterwards (a paragraph
 *  turned list changes tag), or null when the frame did not format. */
export async function formatElementText(
  frameId: string,
  selectors: string[],
  command: TextFormatCommand,
): Promise<string[] | null> {
  const reply = await requestFrame(frameId, 'doop:text-format', { selectors, command })
  return Array.isArray(reply?.selectors) ? (reply.selectors as string[]) : null
}

/** The element's computed values for `properties`, or null when the selector
 *  no longer resolves or the frame is not mounted. `fromTextRun` reads them
 *  off the element's first text run instead, where a bold or italic run's
 *  formatting shows. */
export async function computedStyles(
  frameId: string,
  selector: string,
  properties: readonly string[],
  { fromTextRun = false }: { fromTextRun?: boolean } = {},
): Promise<Record<string, string> | null> {
  const reply = await requestFrame(frameId, 'doop:computed', { selector, properties: [...properties], fromTextRun })
  return reply && reply.values && typeof reply.values === 'object' ? (reply.values as Record<string, string>) : null
}

/** Inline styles for one element of the saved document; a value may end in `!important`. */
export interface ElementStyles {
  selector: string
  styles: Record<string, string>
}

/** The box that holds the picked elements with nothing moved on the screen, tried on the
 *  live document (`frameGroupRuntime.ts`). */
export type GroupPlan =
  /** nothing is placed freely: the box is an ordinary one, in the flow of the page */
  | { kind: 'flow' }
  /** no box leaves the page as it is */
  | { kind: 'none' }
  | {
      /** all of them placed freely, or some of them */
      kind: 'free' | 'mixed'
      /** where the box goes: in the place of its first element, or of its last */
      at: 'first' | 'last'
      style: string
      styles: ElementStyles[]
    }

/** `layout` is what the box needs to lay out what follows in the page as its parent does;
 *  null when no box can. Null when the frame is not mounted. */
export async function planGroup(
  frameId: string,
  selectors: string[],
  layout: string | null,
): Promise<GroupPlan | null> {
  const reply = await requestFrame(frameId, 'doop:group-plan', { selectors, layout })
  return (reply?.plan as GroupPlan | undefined) ?? null
}

/** What each element of these boxes needs to stay where one sees it once its box is gone.
 *  Null when the frame is not mounted, does not answer or no longer has them. */
export async function planUngroup(frameId: string, selectors: string[]): Promise<ElementStyles[] | null> {
  const reply = await requestFrame(frameId, 'doop:ungroup-plan', { selectors })
  return (reply?.styles as ElementStyles[] | null | undefined) ?? null
}

/** ⌘Y: draw every mounted frame (and any frame mounted later, through
 *  `outlinesOn`) as outlines. Nothing is saved. */
export function setOutlines(on: boolean) {
  outlines = on
  for (const win of windows.values()) win.postMessage({ type: 'doop:outlines', on }, '*')
}
export function outlinesOn() {
  return outlines
}

/** The text of each slider's variable, by variable. */
export type SliderTexts = Readonly<Record<string, string>>

/** Show these values over the ones the frame holds, and nothing else: what is
 *  not in `values` shows as saved again. Nothing of it can be saved. */
export function setFrameTunes(frameId: string, values: SliderTexts) {
  if (Object.keys(values).length) tunes.set(frameId, values)
  else tunes.delete(frameId)
  windows.get(frameId)?.postMessage({ type: 'doop:tune', values }, '*')
  if (tunes.has(frameId)) return
  untuned.get(frameId)?.forEach((go) => go())
  untuned.delete(frameId)
}

/** Resolves once the frame shows no value that it does not have: at once, but for a pull. */
function looksAsSaved(frameId: string): Promise<void> {
  if (!tunes.has(frameId)) return Promise.resolve()
  return new Promise((resolve) => {
    untuned.set(frameId, (untuned.get(frameId) ?? new Set()).add(resolve))
  })
}

/** Put the sliders of `html` in the live document, and nothing else of it. The
 *  answer's `ok` is false when one of them is not there. `heard` are variables
 *  whose value the scripts hear again even when it is the one that showed.
 *  `only` names one variable. */
export function sendFrameSliders(frameId: string, html: string, heard: string[] = [], only?: string) {
  const sliders = sliderStyles(html).filter(({ variable }) => only === undefined || variable === only)
  return requestFrame(frameId, 'doop:sliders', { sliders, heard })
}

/** The thing that a slider moves, in its frame's px: the first element drawn that names it. */
export interface FrameGrip {
  /** its middle; null when there is no such element to see */
  at: { x: number; y: number } | null
  box: ElementInfo['rect'] | null
  /** why it has no square: not drawn, its middle past an edge or a box that cuts it, or no number of that name */
  why: '' | 'hidden' | 'cut' | 'unknown'
  /** what is behind it */
  backdrop: Backdrop
}
/** By variable. */
export type FrameGrips = Readonly<Record<string, FrameGrip>>

const isPoint = (at: unknown): at is { x: number; y: number } => {
  const { x, y } = (at ?? {}) as { x?: unknown; y?: unknown }
  return Number.isFinite(x) && Number.isFinite(y)
}

/** A script in the frame can send these too, so a place that is none is left out. */
function readGrips(reply: { grips?: unknown } | null): FrameGrips {
  const entries = Object.entries((reply?.grips ?? {}) as Record<string, FrameGrip | null>)
  return Object.fromEntries(
    entries
      .filter((entry): entry is [string, FrameGrip] => !!entry[1])
      .map(([name, grip]) => [name, isPoint(grip.at) ? grip : { ...grip, at: null }]),
  )
}

/** Follow the things that these sliders move: `onMove` hears where they are as soon as the frame is there to
 *  ask, then each time one has moved, until the answer is called. A frame that never answers has none. One
 *  follower for a frame. */
export function followGrips(frameId: string, names: string[], onMove: (grips: FrameGrips) => void): () => void {
  const follower: GripFollower = { names, onMove }
  gripFollowers.set(frameId, follower)
  if (windows.has(frameId)) askGrips(frameId, follower)
  return () => {
    if (gripFollowers.get(frameId) !== follower) return
    gripFollowers.delete(frameId)
    windows.get(frameId)?.postMessage({ type: 'doop:grips', names: [] }, '*')
  }
}

function askGrips(frameId: string, follower: GripFollower) {
  void requestFrame(frameId, 'doop:grips', { names: follower.names }).then((reply) => {
    if (gripFollowers.get(frameId) === follower) follower.onMove(readGrips(reply))
  })
}

/** Where a thing is for one value of its slider, in its frame's px. */
export interface GripPlace {
  value: string
  x: number
  y: number
}
/** The box of a thing as one sees it, turned about its middle. */
export interface GripShape {
  x: number
  y: number
  width: number
  height: number
  /** degrees clockwise */
  turn: number
  /** across and down, from the top left, clockwise */
  corners: [number, number][]
}
export interface GripTrial {
  /** the first one is where it is now. Fewer than asked for when the frame is slow, or does not draw it at a value */
  places: GripPlace[]
  /** where the agent had left it, when `left` was one of the values */
  outline: GripShape | null
  /** how long the frame took */
  ms: number
}

/** What the page waits for a slow frame, before it pulls the thing without a path. */
const TRIAL_TIMEOUT_MS = 1_500

/** Where the thing that a slider moves can go. The frame shows each value and measures the thing before it
 *  paints, then shows the value of now again. Nothing is saved, and nobody else sees it. */
export async function tryGrip(
  frameId: string,
  name: string,
  values: string[],
  left: string | null,
): Promise<GripTrial | null> {
  const reply = await requestFrame(frameId, 'doop:grip-path', { name, values, left }, TRIAL_TIMEOUT_MS)
  const path = reply?.path as GripTrial | null | undefined
  return path ? { ...path, places: path.places.filter(isPoint) } : null
}

/** Motion Studio: show a frame at film time `t` — its element tracks' values
 *  as `css`, `--t` on its root and a `doop:seek` event; `t` null ends the
 *  preview and puts the frame back as saved. */
export function setFrameMotion(frameId: string, t: number | null, css: string) {
  windows.get(frameId)?.postMessage({ type: 'doop:motion', t: t ?? undefined, css: t === null ? '' : css }, '*')
}
