import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { frameDesignPoint, frameWorldPoint, rotateVector, turnedDropRect } from '../../shared/frameRotation'
import { createPortal } from 'react-dom'
import type { Frame } from '../../shared/types'
import { backdropTone, type Backdrop } from '../lib/backdrop'
import { isCanvasElement } from '../lib/drawing'
import { elementPath } from '../lib/layers'
import {
  drawingDropFrame,
  drawingPreview,
  movableDrawing,
  moveDrawing,
  placeDrawing,
  type DrawingHit,
  type DrawingRect,
} from '../lib/drawingMove'
import {
  editElementGeometry,
  elementMoveTarget,
  frameShows,
  noteFrameDocument,
  hasFrameWindow,
  requestFrame,
  styleGesture,
  type ElementInfo,
  type LayoutDrop,
} from '../lib/frameBridge'
import { gesture } from '../lib/gesture'
import { FRAME_DOCUMENTS_TAKE_ZOOM_AS_DENSITY, counterZoom } from '../lib/layoutZoom'
import { visibleGuides } from '../lib/guides'
import { snapFrame } from '../lib/snap'
import { replayWithKeys, snapBypassHeld, swallowAltKeyupOnce } from '../lib/keys'
import { useT } from '../lib/i18n'
import {
  copyLayerOut,
  dropLayer,
  dropLayerCopy,
  layerCopyDocument,
  saveFrameHtml,
  styledCopy,
  type WorldRect,
} from '../lib/layerEdits'
import { currentPageCanvas } from '../lib/pages'
import { pickedByHand } from '../lib/rightView'
import { pickedSelectors, useStore } from '../lib/store'

interface Preview {
  rect: DrawingRect
  html: string
  target: Frame | null
  world: Element
  /** the gesture drawing it, so a finished drag cannot clear the next one's */
  owner: object
  /** the drawing in its frame, hidden once this copy has painted */
  selector: string
}

/* the copy an ⌥ drag leaves at the origin while ⌥ is held, a document of its own */
interface OriginCopy {
  owner: object
  world: Element
  rect: DrawingRect
  document: string
}

type Press = ReactPointerEvent<HTMLDivElement>
type Fallback = (press: Press, move: PointerEvent | null, released: boolean) => void

export interface ElementMoveHit {
  selector: string
  tag: string
  text: string
  snippet: string
  rect: DrawingRect
  sizable?: boolean
  locked?: boolean
  /** the parent box and siblings, in design px, for snapping */
  snapRects?: DrawingRect[]
  /** what is behind it in its frame */
  backdrop?: Backdrop
}

/** Hit testing happens inside the iframe. Buffer pointer events while it
 * answers so even a fast drag follows the visible element under the press. */
export function useElementMove(frame: Frame, layoutZoom: number) {
  const t = useT()
  const over = (backdrop: Backdrop | undefined, box?: DrawingRect) =>
    backdropTone(backdrop, { seeThrough: isCanvasElement(frame.html), box, frame })
  const [preview, setPreview] = useState<Preview | null>(null)
  const [originCopy, setOriginCopy] = useState<OriginCopy | null>(null)
  /* the gesture under way: its element's outline, grips and size badge stay
     hidden until it lands, so only the element itself shows */
  const [movingOwner, setMovingOwner] = useState<object | null>(null)
  const [layoutDrop, setLayoutDrop] = useState<{
    drop: LayoutDrop
    world: Element
    origin: { x: number; y: number }
  } | null>(null)
  const cleanup = useRef<(() => void) | null>(null)
  const hiddenBy = useRef<object | null>(null)
  const ended = useRef(new WeakSet<object>())
  const finishing = useRef<Promise<void>>(Promise.resolve())
  const lastClick = useRef<{ selector: string; at: number; x: number; y: number } | null>(null)
  useEffect(() => () => cleanup.current?.(), [])

  /* the drawing follows the pointer as a copy over the canvas (it may leave
     its frame, which clips), so the original is hidden while the copy shows */
  function hideDrawing(owner: object, selector: string) {
    if (ended.current.has(owner)) return
    hiddenBy.current = owner
    void requestFrame(frame.id, 'doop:drawing-moving', { selector })
  }
  function endPreview(owner: object) {
    ended.current.add(owner)
    setPreview((current) => (current?.owner === owner ? null : current))
    setMovingOwner((current) => (current === owner ? null : current))
    if (hiddenBy.current !== owner) return
    hiddenBy.current = null
    void requestFrame(frame.id, 'doop:drawing-moving', { selector: null })
  }

  function start(
    e: Press,
    fallback: Fallback,
    onDoubleClick: (selector: string) => void,
    onLayerHit: (hit: ElementMoveHit) => void,
  ): boolean {
    const s = useStore.getState()
    /* ⌥-drag with a layer of this frame picked copies the layer, not the
       frame. The chord is read live through the drag: while ⌥ is held a copy
       shows at the origin, and ⌥ at release makes the copy land where the
       drag ended — the original keeps its id, so its comments and links stay
       put */
    const duplicating = e.altKey && s.selectedElement?.frameId === frame.id
    /* a frame without a live document (off screen, see lib/frameCulling.ts) has no
       element to pick up: the press is the frame's own */
    if ((e.altKey && !duplicating) || !e.isPrimary || !frame.html || !hasFrameWindow(frame.id)) return false
    if (!e.shiftKey && s.selectedIds.includes(frame.id) && s.selectedIds.length > 1) return false
    const standalone = isCanvasElement(frame.html)
    /* a standalone element is moved like a frame — live under the pointer,
       snapping to guides, one undo step — by the frame drag, which hands a
       drop over a frame on to moveDrawing; there is no layer inside it to
       move on its own */
    if (standalone) return false
    const surface = e.currentTarget
    const stage = surface.closest('.stage')
    const world = stage?.querySelector('.world')
    if (!stage || !world) return false
    const toWorld = (clientX: number, clientY: number) => {
      const box = stage.getBoundingClientRect()
      const vp = useStore.getState().viewport
      return { x: (clientX - box.left - vp.x) / vp.zoom, y: (clientY - box.top - vp.y) / vp.zoom }
    }
    const origin = toWorld(e.clientX, e.clientY)
    /* where the document sits inside the frame, in design px: the frame's
       border. Read off the iframe's centre, which a turned frame's bounds
       still share, rather than its top-left, which a turn moves */
    const iframe = surface.querySelector('iframe')
    const contentOffset = (() => {
      if (!iframe) return { x: 0, y: 0 }
      const b = iframe.getBoundingClientRect()
      const centre = frameDesignPoint(toWorld(b.left + b.width / 2, b.top + b.height / 2), frame)
      return { x: centre.x - iframe.offsetWidth / 2, y: centre.y - iframe.offsetHeight / 2 }
    })()
    /* the document's top-left corner on the canvas, for the layout drop marks */
    const contentOrigin = frameWorldPoint(contentOffset, frame)
    const press: Press = {
      ...e,
      currentTarget: surface,
      preventDefault: () => e.preventDefault(),
      stopPropagation: () => e.stopPropagation(),
    }
    e.preventDefault()
    e.stopPropagation()
    cleanup.current?.()
    const pageId = s.activePageId
    const owner = {}
    const pointerId = e.pointerId
    const startX = e.clientX
    const startY = e.clientY
    let closed = false
    let moved = false
    let lastMove: PointerEvent | null = null
    let released: PointerEvent | null = null
    let hit: DrawingHit | null = null
    let bounds: DrawingRect | null = null
    let rect: DrawingRect | null = null
    let html = ''
    let target: Frame | null = null
    let layer: ElementMoveHit | null = null
    /* the rest of a multi-pick that holds the layer pressed: they travel with
       it, as one gesture and one undo step */
    let followers: string[] = []
    let layerReady: Promise<ElementInfo | null> | null = null
    let layerPoint: { x: number; y: number; pointerX: number; pointerY: number } | null = null
    let layerWork: Promise<void> = Promise.resolve()
    let inFlight = false
    let picked = false
    /* ⌥ read live through the gesture: it starts as the press's chord and
       follows every pointermove and key event after it. Several picked
       layers move together; only a single layer's drag copies */
    let altHeld = duplicating
    let altSeen = duplicating
    const copying = () => altHeld && !followers.length
    /* the copy markup, worked out once: what a committed duplicate lands */
    let copy: { selector: string; html: string } | null = null
    /* the copy's document beside the original, worked out once */
    const planCopy = () => {
      if (copy || !layer) return copy
      const duplicated = styledCopy(frame.html, layer.selector)
      if (duplicated) copy = duplicated
      return copy
    }
    /* an ⌥ copy dragged past its frame's edge rides over the canvas as a
       floating preview (the frame would clip it) and lands where it is let
       go: in the frame under the pointer, else on the canvas */
    let dropOut: { rect: WorldRect; into: Frame | null } | null = null
    /* the original was put back at its origin for the drag's leg outside */
    let restoredOutside = false
    /* the layer's box on the canvas, around the spot its centre has in its
       (maybe turned) frame and unturned: a copy leaving the frame leaves
       the frame's turn behind */
    let canvasBox: DrawingRect | null = null
    const outsideBox = (hitLayer: ElementMoveHit): DrawingRect => {
      if (canvasBox) return canvasBox
      const { width, height } = hitLayer.rect
      const centre = frameWorldPoint(
        { x: contentOffset.x + hitLayer.rect.x + width / 2, y: contentOffset.y + hitLayer.rect.y + height / 2 },
        frame,
      )
      canvasBox = { x: centre.x - width / 2, y: centre.y - height / 2, width, height }
      return canvasBox
    }
    let outsidePreview: string | null = null
    /* the frame and, once the hit test names the element, its parent and
       siblings, in world px */
    let snapTargets: DrawingRect[] = [frame]
    const toSnapTargets = (rects: DrawingRect[] | undefined) => [
      frame,
      ...(rects ?? []).map((r) => ({ ...r, x: frame.x + r.x, y: frame.y + r.y })),
    ]

    /* while ⌥ is held a copy of the dragged layer shows at its origin, a
       floating copy of its own — the document itself is never touched for
       it, so it comes and goes with the chord without disturbing the
       gesture. A drawing dragged as one is simply shown again where it was */
    let dupOverlay = false
    let drawingShown = false
    function syncDupOverlay() {
      if (hit && !layer) {
        const show = altHeld && moved && !closed
        if (show && !drawingShown && hiddenBy.current === owner) {
          drawingShown = true
          hiddenBy.current = null
          void requestFrame(frame.id, 'doop:drawing-moving', { selector: null })
        } else if (!show && drawingShown && !closed) {
          drawingShown = false
          hideDrawing(owner, hit.selector)
        }
        return
      }
      const want = copying() && !!layer && !!bounds && moved && !dropOut && !closed
      if (want && !dupOverlay) {
        const doc = layerCopyDocument(frame.html, layer!.selector)
        if (!doc) return
        dupOverlay = true
        setOriginCopy({ owner, world: world!, rect: bounds!, document: doc })
      } else if (!want && dupOverlay) {
        dupOverlay = false
        setOriginCopy((current) => (current?.owner === owner ? null : current))
      }
    }
    function setAlt(held: boolean) {
      if (held) altSeen = true
      if (held === altHeld) return
      altHeld = held
      syncDupOverlay()
    }

    function pickHit() {
      if (picked) return
      picked = true
      useStore.getState().select(frame.id)
      if (layer) {
        /* a drag of one of several picked layers keeps the pick, the pressed
           layer now its primary */
        if (followers.length) useStore.getState().pickElements(frame.id, [...followers, layer.selector])
        else useStore.getState().pickElement({ frameId: frame.id, selector: layer.selector })
        onLayerHit(layer)
      } else if (hit && !standalone) useStore.getState().pickElement({ frameId: frame.id, selector: hit.selector })
    }

    function sourceUnchanged(next = useStore.getState()) {
      const live = next.canvas?.frames.find((f) => f.id === frame.id)
      return (
        next.canvas?.id === frame.canvasId &&
        next.activePageId === pageId &&
        next.tool === 'select' &&
        !next.panMode &&
        !!live &&
        !live.locked &&
        !live.hidden &&
        live.html === frame.html &&
        live.x === frame.x &&
        live.y === frame.y &&
        live.width === frame.width &&
        live.height === frame.height
      )
    }

    function updateLayer(info: ElementInfo | null) {
      const state = useStore.getState()
      const live = state.canvas?.frames.find((f) => f.id === frame.id)
      if (info && layer && live?.html === frame.html && state.selectedElement?.selector === layer.selector)
        onLayerHit({ ...layer, rect: info.rect })
    }
    /* the frame's live document replaced by `html`, as the runtime shows it */
    async function showHtml(html: string): Promise<boolean> {
      return !!(await requestFrame(frame.id, 'doop:html', { html }))
    }
    /** Put the saved document back in the iframe when a temporary copy
     *  document was shown and the gesture aborted without saving: if the
     *  store's HTML never changed, FrameView will not push it again on its
     *  own, so leaving the temporary copy in place would block later drags */
    async function restoreSavedDocument() {
      const live = useStore.getState().canvas?.frames.find((f) => f.id === frame.id)
      if (!live || live.html !== frame.html) return
      noteFrameDocument(frame.id, null)
      if (await showHtml(live.html)) {
        const current = useStore.getState().canvas?.frames.find((f) => f.id === frame.id)
        if (current?.html === live.html) noteFrameDocument(frame.id, live.html)
      }
    }
    /** Put a copy of the layer right after it in the live document only: the
     *  store keeps the original until the gesture commits, so the copy and
     *  its move land as one undo step, and a cancelled drag leaves nothing */
    async function insertCopy(): Promise<string | null> {
      const planned = planCopy()
      if (!planned) return null
      noteFrameDocument(frame.id, null)
      if (!(await showHtml(planned.html))) {
        await restoreSavedDocument()
        return null
      }
      noteFrameDocument(frame.id, planned.html)
      return planned.selector
    }
    /* back over its own frame, the copy shows in the document again */
    function leaveOutside() {
      dropOut = null
      setPreview((current) => (current?.owner === owner ? null : current))
      if (hiddenBy.current !== owner) return
      hiddenBy.current = null
      void requestFrame(frame.id, 'doop:drawing-moving', { selector: null })
    }
    /* where the pressed layer may go: a layout drop (a new place in the
       flow) is for one layer alone, so several picked layers always move
       freely, by translation */
    const moveTarget = (selector: string, pointerX: number, pointerY: number) =>
      followers.length
        ? Promise.resolve({ free: true, drop: null })
        : elementMoveTarget(frame.id, selector, pointerX, pointerY)
    function previewLayer() {
      if (closed || !layer || !layerPoint || inFlight) return
      if (!layerReady) {
        const selector = layer.selector
        layerReady = finishing.current.then(async () => {
          if (!sourceUnchanged()) return null
          return styleGesture(frame.id, selector, 'begin', followers)
        })
      }
      inFlight = true
      const point = layerPoint
      layerWork = layerReady.then(async (info) => {
        if (closed) return
        if (!info) return cancel()
        const selector = layer!.selector
        updateLayer(await editElementGeometry(frame.id, selector, { kind: 'move', x: point.x, y: point.y }))
        if (closed) return
        const result = await moveTarget(selector, point.pointerX, point.pointerY)
        if (closed) return
        if (layerPoint === point)
          setLayoutDrop(result?.drop && !dropOut ? { drop: result.drop, world: world!, origin: contentOrigin } : null)
        inFlight = false
        if (layerPoint !== point) previewLayer()
      })
    }

    /** `landed` holds the moved copy in place until the save it waits on shows */
    function cancel(commit = false, landed?: Promise<void>) {
      if (closed) return
      closed = true
      unsubscribe()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      window.removeEventListener('blur', onBlur)
      surface.removeEventListener('lostpointercapture', onLostCapture)
      if (surface.hasPointerCapture(pointerId)) surface.releasePointerCapture(pointerId)
      cleanup.current = null
      if (altSeen) swallowAltKeyupOnce()
      if (landed) void landed.then(() => endPreview(owner))
      else endPreview(owner)
      dupOverlay = false
      setOriginCopy((current) => (current?.owner === owner ? null : current))
      setLayoutDrop(null)
      useStore.getState().setSnapGuides([])
      // Finish after the asynchronous begin, even if a flick or Escape beat it.
      if (layerReady && layer) {
        const pressed = layer.selector
        const final = layerPoint
        const dupAtRelease = commit && copying()
        finishing.current = layerReady.then(async (info) => {
          if (!info) return
          const selector = layer!.selector
          // Drain a preview before restoring styles or saving. A slow hit-test
          // must never repaint after Escape, or commit the previous pointer slot.
          await layerWork
          const result =
            commit && final && sourceUnchanged()
              ? await moveTarget(selector, final.pointerX, final.pointerY)
              : undefined
          /* ⌥ at the release: the original stays where it was and a copy of
             it lands where the drag ended — the gesture's move of the original
             is called off and the copy is the only thing written */
          if (dupAtRelease && final && sourceUnchanged() && result) {
            const planned = planCopy()
            updateLayer(await styleGesture(frame.id, selector, 'cancel'))
            if (!planned || !sourceUnchanged()) return
            const pickCopy = () => useStore.getState().pickElement({ frameId: frame.id, selector: planned.selector })
            if (result.free) {
              /* let go where it started: the copy sits on its original, which
                 is the copy's document as it is, and a gesture with nothing to
                 move would save nothing */
              if (final.x === layer!.rect.x && final.y === layer!.rect.y) {
                saveFrameHtml(frame, planned.html)
                pickCopy()
                return
              }
              if (!(await insertCopy())) return
              if (!sourceUnchanged()) {
                await restoreSavedDocument()
                return
              }
              /* the copy taken where the drag ended, inside a gesture of its
                 own so the commit is the one undo step */
              await styleGesture(frame.id, planned.selector, 'begin', [])
              await editElementGeometry(frame.id, planned.selector, { kind: 'move', x: final.x, y: final.y })
              if (!sourceUnchanged()) {
                await styleGesture(frame.id, planned.selector, 'cancel')
                await restoreSavedDocument()
                return
              }
              const done = await styleGesture(frame.id, planned.selector, 'commit')
              pickCopy()
              updateLayer(done)
              return
            }
            if (result.drop) {
              /* a flow drop is hit-tested again only once the copy really
                 takes room in the document: the room a copy vacates for itself
                 shifts everything below it, and dropLayerCopy reads a target
                 found in the document that holds the copy */
              if (!(await insertCopy())) return
              if (!sourceUnchanged()) {
                await restoreSavedDocument()
                return
              }
              const again = await elementMoveTarget(frame.id, planned.selector, final.pointerX, final.pointerY)
              const onto = again?.drop ?? result.drop
              if (!sourceUnchanged() || !dropLayerCopy(frame, pressed, onto.target, onto.styles))
                await restoreSavedDocument()
              return
            }
          }
          if (commit && final && sourceUnchanged() && result?.free) {
            updateLayer(await editElementGeometry(frame.id, selector, { kind: 'move', x: final.x, y: final.y }))
            const saves = sourceUnchanged()
            updateLayer(await styleGesture(frame.id, selector, saves ? 'commit' : 'cancel'))
          } else {
            updateLayer(await styleGesture(frame.id, selector, 'cancel'))
            if (commit && !!result?.drop && sourceUnchanged())
              dropLayer(frame, selector, result.drop.target, result.drop.styles)
          }
        })
      }
    }
    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || closed) return
      /* the press is over once released, even while its hit test is still
         out: the pointer travelling on to the next press must not turn a slow
         click into a drag that moves (and saves) the element it clicked */
      if (released && ev !== released) return
      lastMove = ev
      if (gesture.pinching) return cancel()
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return
      moved = true
      if (!bounds) return
      pickHit()
      setMovingOwner(owner)
      setAlt(ev.altKey)
      syncDupOverlay()
      const point = toWorld(ev.clientX, ev.clientY)
      let locked: 'x' | 'y' | null = null
      /* Shift holds an axis, except while the ⌥ duplicate chord is held */
      if (ev.shiftKey && !altHeld) {
        locked = Math.abs(point.x - origin.x) >= Math.abs(point.y - origin.y) ? 'y' : 'x'
        point[locked] = origin[locked]
      }
      const local = frameDesignPoint(point, frame)
      const outside =
        copying() && !!layer && (local.x < 0 || local.y < 0 || local.x > frame.width || local.y > frame.height)
      const start = outside && layer ? outsideBox(layer) : bounds
      rect = { ...start, x: start.x + point.x - origin.x, y: start.y + point.y - origin.y }
      /* off its frame, the copy lines up with the frames on the page */
      const targets = outside ? (currentPageCanvas()?.frames.filter((f) => !f.hidden) ?? []) : snapTargets
      /* edges and center pull onto the ruler guides (Ctrl — on a Mac too, as
         in Figma — held mid-drag moves freely; ⌥ is the duplicate chord now,
         so the bypass is no longer its); an axis Shift holds still stays
         held */
      const snapped = snapBypassHeld(ev)
        ? null
        : snapFrame('move', rect, targets, useStore.getState().viewport.zoom, visibleGuides())
      if (snapped) {
        rect = { ...rect, x: locked === 'x' ? rect.x : snapped.x, y: locked === 'y' ? rect.y : snapped.y }
        const drawnOn = outside ? undefined : over((layer ?? hit)?.backdrop)
        useStore
          .getState()
          .setSnapGuides(
            snapped.guides
              .filter((g) => (g.axis === 'v' ? 'x' : 'y') !== locked)
              .map((g) => ({ ...g, backdrop: drawnOn })),
          )
      } else useStore.getState().setSnapGuides([])
      if (layer && outside) {
        const planned = planCopy()
        outsidePreview ??= layerCopyDocument(frame.html, layer.selector)
        if (!planned || !outsidePreview) return
        /* the original back at its origin, where it shows as the copy left
           behind; the drag's own position comes back when it re-enters */
        if (!restoredOutside) {
          restoredOutside = true
          /* nothing to put back when the drag never moved inside its frame —
             and no gesture to ride either, without which the edit would save
             itself out from under the drag */
          const queue = layerReady ? layerWork : null
          if (queue) {
            const restore = layer.selector
            const at = layer.rect
            layerWork = queue.then(async () => {
              if (!closed) await editElementGeometry(frame.id, restore, { kind: 'move', x: at.x, y: at.y })
            })
          }
        }
        /* the copy goes into the document even when the drag left the frame
           at once, held at the original's spot, so the preview hides the copy
           and never a layer its path names in the original's document */
        if (!layerPoint) {
          const at = frameDesignPoint(origin, frame)
          layerPoint = {
            x: layer.rect.x,
            y: layer.rect.y,
            pointerX: at.x - contentOffset.x,
            pointerY: at.y - contentOffset.y,
          }
          previewLayer()
        }
        dropOut = { rect, into: drawingDropFrame(point, frame.id) }
        setLayoutDrop(null)
        setPreview({
          rect,
          html: outsidePreview,
          target: dropOut.into,
          world: world!,
          owner,
          selector: planned.selector,
        })
        return
      }
      if (dropOut) {
        restoredOutside = false
        leaveOutside()
      }
      if (layer) {
        /* the layer's place in its document: where it was, plus the drag's
           travel turned back by the frame's rotation; the pointer likewise */
        const travel = rotateVector({ x: rect.x - bounds.x, y: rect.y - bounds.y }, -(frame.rotation ?? 0))
        const pointer = frameDesignPoint(point, frame)
        layerPoint = {
          x: layer.rect.x + travel.x,
          y: layer.rect.y + travel.y,
          pointerX: pointer.x - contentOffset.x,
          pointerY: pointer.y - contentOffset.y,
        }
        previewLayer()
        return
      }
      target = drawingDropFrame(point, standalone ? frame.id : undefined)
      /* staying in its own frame is a plain move: only a new frame is marked */
      const into = target?.id === frame.id ? null : target
      setPreview({ rect, html, target: into, world: world!, owner, selector: hit!.selector })
    }
    /* a standalone shape left on the canvas moves its own frame by the
       drag's world travel; a drawing written into a frame's document goes
       through the turns of the frame it left and the frame it lands in */
    const dropRect = (start: DrawingRect, moved: DrawingRect) =>
      standalone && !target ? moved : turnedDropRect(start, moved, frame, target ?? undefined)
    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || closed) return
      released = ev
      onMove(ev)
      if (closed) return
      if (!hit && !layer) return
      const complete = moved && !gesture.pinching && !closed
      if (layer && dropOut && complete) {
        if (!altHeld) {
          /* ⌥ went before the release: no copy leaves the frame after all */
          cancel()
          return
        }
        /* let go off its frame: the copy lands there, the source is left as
           it was; the preview holds until the copy shows */
        const out = dropOut
        cancel(
          false,
          copyLayerOut(frame, layer.selector, out.rect, out.into ?? undefined).then(() => undefined),
        )
        return
      }
      /* what is dragged without being picked first is picked once it is let go; a copy is
         picked by the app */
      const pressed = layer?.selector ?? hit!.selector
      const wasPicked = standalone ? s.selectedIds.includes(frame.id) : pickedHere.includes(pressed)
      if (complete && !altHeld && !wasPicked) pickedByHand()
      const landed =
        !layer && hit && complete && rect && bounds
          ? altHeld
            ? copyDrawing(bounds, rect)
            : moveDrawing(frame, hit.selector, dropRect(bounds, rect), target?.id, hit)
          : undefined
      cancel(complete && !!layer, landed?.then(shown))
      // A Shift press remains a selection toggle until it actually drags.
      if (!complete && press.shiftKey) {
        lastClick.current = null
        fallback(press, null, true)
        return
      }
      if (layer) {
        // Keep clicks and double-click text editing on the existing probe path.
        if (!complete) fallback(press, null, true)
        return
      }
      if (!hit) return
      const previous = lastClick.current
      lastClick.current = complete ? null : { selector: hit.selector, at: ev.timeStamp, x: ev.clientX, y: ev.clientY }
      if (
        !complete &&
        !gesture.pinching &&
        previous?.selector === hit.selector &&
        ev.timeStamp - previous.at < 400 &&
        Math.hypot(ev.clientX - previous.x, ev.clientY - previous.y) < 4
      ) {
        lastClick.current = null
        onDoubleClick?.(hit.selector)
      }
    }
    /* ⌥ held at the release: the drawing stays where it was and a copy lands
       where the move would have put it — into another frame, or onto the
       canvas, or at its new spot in its own frame */
    async function copyDrawing(start: DrawingRect, moved: DrawingRect): Promise<string | undefined> {
      const into = target ?? undefined
      return (await copyLayerOut(frame, hit!.selector, turnedDropRect(start, moved, frame, into), into))
        ? into?.id
        : undefined
    }
    /** until the source, and the frame it went into, show what was saved */
    async function shown(into: string | undefined) {
      const frames = useStore.getState().canvas?.frames ?? []
      await Promise.all(
        [frame.id, into].map((id) => {
          const live = id ? frames.find((f) => f.id === id) : undefined
          return live ? frameShows(live.id, live.html) : undefined
        }),
      )
    }
    function onCancel(ev: PointerEvent) {
      if (ev.pointerId === pointerId) cancel()
    }
    function onLostCapture(ev: PointerEvent) {
      if (!released) onCancel(ev)
    }
    function onKey(ev: KeyboardEvent) {
      /* Ctrl pressed or let go mid-drag frees or snaps the layer at once,
         its guide going or coming back with it, as in Figma */
      if (ev.key === 'Control') {
        if (!ev.repeat && moved && lastMove && !released) onMove(replayWithKeys(lastMove, ev))
        return
      }
      if (ev.key === 'Alt') {
        /* a release heard for itself: without this the menu bar takes it */
        ev.preventDefault()
        setAlt(ev.type === 'keydown')
        return
      }
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopImmediatePropagation()
      cancel()
    }
    function onBlur() {
      cancel()
    }
    const unsubscribe = useStore.subscribe((next) => {
      if (!sourceUnchanged(next)) cancel()
    })
    surface.setPointerCapture(pointerId)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    window.addEventListener('blur', onBlur)
    surface.addEventListener('lostpointercapture', onLostCapture)
    cleanup.current = cancel
    const selected = s.selectedElement?.frameId === frame.id ? s.selectedElement.selector : undefined
    /* every picked layer of this frame: a press on one of them, or inside one,
       moves them all (an ⌥ copy is of the pressed layer alone) */
    const pickedHere = selected ? pickedSelectors(s) : []
    /* hit-test the document this gesture checks against, not the one the
       frame still shows while a newer version is on its way in */
    const drawingHit = finishing.current.then(async () => {
      if (!(await frameShows(frame.id, frame.html))) return undefined
      /* a copy is made of a layer, a drawing included, by the layer move */
      return frame.html.includes('data-doop-drawing') && !duplicating
        ? requestFrame(frame.id, 'doop:drawing-hit', {
            ...frameDesignPoint(origin, frame),
            standalone,
            selected: pickedHere.length > 1 ? pickedHere : selected,
          })
        : null
    })
    void drawingHit.then(async (reply) => {
      if (closed) return
      if (reply === undefined) return cancel()
      hit = (reply?.hit ?? null) as DrawingHit | null
      if (!hit) {
        const response = await requestFrame(frame.id, 'doop:move-hit', {
          ...frameDesignPoint(origin, frame),
          selected: pickedHere.length > 1 ? pickedHere : selected,
        })
        if (closed) return
        layer = (response?.hit ?? null) as ElementMoveHit | null
        if (layer) {
          const pressed = layer.selector
          followers = duplicating || !pickedHere.includes(pressed) ? [] : pickedHere.filter((x) => x !== pressed)
          bounds = { ...layer.rect, x: frame.x + layer.rect.x, y: frame.y + layer.rect.y }
          snapTargets = toSnapTargets(layer.snapRects)
          if (!press.shiftKey) pickHit()
          syncDupOverlay()
          if (lastMove) onMove(lastMove)
          if (released) onUp(released)
          return
        }
        cancel()
        fallback(press, lastMove, !!released)
        return
      }
      const live = useStore.getState().canvas?.frames.find((f) => f.id === frame.id)
      const el = live?.html === frame.html ? movableDrawing(live, standalone ? undefined : hit.selector) : null
      if (!el) return cancel()
      bounds = { ...hit.rect, x: frame.x + hit.rect.x, y: frame.y + hit.rect.y }
      snapTargets = toSnapTargets(hit.snapRects)
      rect = bounds
      const path = elementPath(el)
      placeDrawing(el, bounds, undefined, hit.geometry)
      html = drawingPreview(live!.html, path, el)
      if (!press.shiftKey) pickHit()
      if (lastMove) onMove(lastMove)
      if (released) onUp(released)
    })
    return true
  }

  return {
    start,
    moving: movingOwner !== null,
    preview: (
      <>
        {layoutDrop &&
          createPortal(
            <div
              className="pointer-events-none absolute inset-0 z-40"
              style={{ left: layoutDrop.origin.x, top: layoutDrop.origin.y }}
            >
              {layoutDrop.drop.reparent && (
                <div
                  data-element-drop-target
                  data-backdrop={over(layoutDrop.drop.containerBackdrop, layoutDrop.drop.container)}
                  className="trace-line absolute"
                  style={{
                    left: layoutDrop.drop.container.x,
                    top: layoutDrop.drop.container.y,
                    width: layoutDrop.drop.container.width,
                    height: layoutDrop.drop.container.height,
                  }}
                />
              )}
              <div
                data-element-drop-indicator
                data-backdrop={over(layoutDrop.drop.backdrop)}
                className="absolute bg-trace"
                style={{
                  left: layoutDrop.drop.line.x,
                  top: layoutDrop.drop.line.y,
                  width: layoutDrop.drop.line.width || 'calc(2px / var(--zoom, 1))',
                  height: layoutDrop.drop.line.height || 'calc(2px / var(--zoom, 1))',
                }}
              />
            </div>,
            layoutDrop.world,
          )}
        {preview &&
          createPortal(
            <div className="pointer-events-none absolute inset-0 z-40">
              {preview.target && (
                <div
                  data-drawing-drop-target={preview.target.id}
                  className="trace-line absolute [--trace-width:2px]"
                  style={{
                    left: preview.target.x,
                    top: preview.target.y,
                    width: preview.target.width,
                    height: preview.target.height,
                  }}
                />
              )}
              <div
                className="absolute"
                style={{
                  left: preview.rect.x,
                  top: preview.rect.y,
                  width: preview.rect.width,
                  height: preview.rect.height,
                }}
              >
                {/* treats the world's layout zoom as FrameView's iframe does (pixel
                    density in Chromium, undone elsewhere), so the drawing lays out
                    at the width it has in its frame and stays as sharp */}
                <iframe
                  title={t('stage.movingDrawing')}
                  sandbox=""
                  srcDoc={preview.html}
                  onLoad={() => hideDrawing(preview.owner, preview.selector)}
                  className="block border-0 bg-transparent"
                  style={{
                    width: preview.rect.width,
                    height: preview.rect.height,
                    ...(FRAME_DOCUMENTS_TAKE_ZOOM_AS_DENSITY
                      ? null
                      : { zoom: counterZoom(layoutZoom), transform: `scale(${layoutZoom})` }),
                    transformOrigin: '0 0',
                  }}
                />
              </div>
            </div>,
            preview.world,
          )}
        {originCopy &&
          createPortal(
            <div className="pointer-events-none absolute inset-0 z-30">
              <div
                data-origin-copy=""
                className="absolute"
                style={{
                  left: originCopy.rect.x,
                  top: originCopy.rect.y,
                  width: originCopy.rect.width,
                  height: originCopy.rect.height,
                }}
              >
                <iframe
                  title={t('stage.copyOrigin')}
                  sandbox=""
                  srcDoc={originCopy.document}
                  className="block border-0 bg-transparent"
                  style={{
                    width: originCopy.rect.width,
                    height: originCopy.rect.height,
                    ...(FRAME_DOCUMENTS_TAKE_ZOOM_AS_DENSITY
                      ? null
                      : { zoom: counterZoom(layoutZoom), transform: `scale(${layoutZoom})` }),
                    transformOrigin: '0 0',
                  }}
                />
              </div>
            </div>,
            originCopy.world,
          )}
      </>
    ),
  }
}
