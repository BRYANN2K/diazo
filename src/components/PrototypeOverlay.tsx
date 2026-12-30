import {
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ComponentType,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { Frame } from '../../shared/types'
import { canvasPages, framePageId } from '../../shared/pages'
import { DEFAULT_PROTO_DURATION, targetsFrame, type Interaction } from '../../shared/prototype'
import { useStore } from '../lib/store'
import { usePageCanvas } from '../lib/pages'
import { inspectElement, onFrameChange, scanHotspots, type ScannedHotspot } from '../lib/frameBridge'
import { elementInteractions, saveInteractions } from '../lib/prototype'
import { isLayerLocked } from '../lib/layerEdits'
import { FlowStartIcon, FrameIcon, TargetIcon, WebIcon, XIcon, type IconProps } from './ui/icons'
import { t as translate, useT, type PlainMessageKey } from '@/lib/i18n'

/** What a link without a connector says beside its hotspot: a glyph for the
 *  kind of jump where one says it better than a word (never an arrow, Abyss
 *  rule 4), and the place it lands — a name or URL from the design as
 *  `text`, or a word of the editor's own as a `message` translated on render. */
type LinkLabel = { icon?: ComponentType<IconProps> } & ({ text: string } | { message: PlainMessageKey })

type Rect = { x: number; y: number; width: number; height: number }
type Noodle = { d: string; end: { x: number; y: number } }

/* the connector from a hotspot's right (or left) edge into the target frame's
   near side, bent like Figma's prototype noodles, and the point it ends on;
   world coordinates */
function connector(from: Rect, to: Rect): Noodle {
  const toRight = to.x + to.width / 2 >= from.x + from.width / 2
  const sx = toRight ? from.x + from.width : from.x
  const sy = from.y + from.height / 2
  const tx = toRight ? to.x : to.x + to.width
  const ty = to.y + Math.min(80, to.height / 2)
  const bend = Math.max(60, Math.abs(tx - sx) / 3) * (toRight ? 1 : -1)
  return { d: `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`, end: { x: tx, y: ty } }
}

function worldRect(frame: Frame, rect: Rect): Rect {
  /* clamp into the frame: a hotspot scrolled out of view still anchors on it */
  const x = Math.min(Math.max(rect.x, 0), Math.max(frame.width - 4, 0))
  const y = Math.min(Math.max(rect.y, 0), Math.max(frame.height - 4, 0))
  return {
    x: frame.x + x,
    y: frame.y + y,
    width: Math.max(4, Math.min(rect.width, frame.width - x)),
    height: Math.max(4, Math.min(rect.height, frame.height - y)),
  }
}

function contains(f: Frame, x: number, y: number) {
  return x >= f.x && x <= f.x + f.width && y >= f.y && y <= f.y + f.height
}

/** Prototype mode on the stage: every interaction's connector from its
 *  hotspot to the frame it opens, a flag on the page's flow start, and — on
 *  the picked element — a handle to drag onto a frame to wire a navigation. */
export function PrototypeOverlay() {
  const on = useStore((s) => s.prototypeMode)
  const canvas = usePageCanvas()
  const activePageId = useStore((s) => s.activePageId)
  if (!on || !canvas) return null
  const pageId = activePageId ?? canvasPages(canvas)[0]?.id
  const startFrameId = canvasPages(canvas).find((p) => p.id === pageId)?.startFrameId
  return <Connectors frames={canvas.frames.filter((f) => !f.hidden)} startFrameId={startFrameId} />
}

function Connectors({ frames, startFrameId }: { frames: Frame[]; startFrameId?: string }) {
  const [scans, setScans] = useState<Record<string, ScannedHotspot[]>>({})
  const zoom = useStore((s) => s.viewport.zoom)
  const picked = useStore((s) => s.selectedElement)
  const fullCanvas = useStore((s) => s.canvas)
  const t = useT()

  /* the live documents report their hotspots (script-made ones included);
     each re-reads whenever its frame renders */
  const idsKey = frames.map((f) => f.id).join(' ')
  useEffect(() => {
    let live = true
    const read = (id: string) =>
      scanHotspots(id)
        .then((items) => live && setScans((all) => ({ ...all, [id]: items })))
        .catch(console.error)
    const offs = idsKey
      .split(' ')
      .filter(Boolean)
      .map((id) => {
        void read(id)
        return onFrameChange(id, () => void read(id))
      })
    return () => {
      live = false
      offs.forEach((off) => off())
    }
  }, [idsKey])

  const byId = useMemo(() => new Map((fullCanvas?.frames ?? []).map((f) => [f.id, f])), [fullCanvas])
  const onPage = useMemo(() => new Map(frames.map((f) => [f.id, f])), [frames])

  const links = useMemo(() => {
    const out: { key: string; box: Rect; path: Noodle | null; label: LinkLabel | null; picked: boolean }[] = []
    for (const frame of frames) {
      for (const [n, spot] of (scans[frame.id] ?? []).entries()) {
        const box = worldRect(frame, spot.rect)
        const isPicked = picked?.frameId === frame.id && picked.selector === spot.selector
        for (const [m, interaction] of spot.interactions.entries()) {
          const key = `${frame.id}:${n}:${m}`
          if (!targetsFrame(interaction)) {
            out.push({ key, box, path: null, label: describe(interaction), picked: isPicked })
            continue
          }
          const target = onPage.get(interaction.target)
          if (target) out.push({ key, box, path: connector(box, target), label: null, picked: isPicked })
          else {
            const elsewhere = byId.get(interaction.target)
            const page =
              elsewhere && fullCanvas
                ? canvasPages(fullCanvas).find((p) => p.id === framePageId(fullCanvas, elsewhere))
                : undefined
            out.push({
              key,
              box,
              path: null,
              label: elsewhere
                ? { icon: FrameIcon, text: `${elsewhere.name}${page ? ` (${page.name})` : ''}` }
                : { icon: FrameIcon, message: 'panels.protoMissingFrame' },
              picked: isPicked,
            })
          }
        }
      }
    }
    /* the yellow line lies over the others */
    return out.sort((a, b) => Number(a.picked) - Number(b.picked))
  }, [frames, scans, onPage, byId, fullCanvas, picked])

  const start = startFrameId ? onPage.get(startFrameId) : undefined
  const sourceFrame = picked ? onPage.get(picked.frameId) : undefined
  const stroke = 1.5 / zoom

  return (
    <>
      <svg
        className="pointer-events-none absolute top-0 left-0 z-[6] overflow-visible text-overlay"
        width={1}
        height={1}
        data-prototype-overlay=""
      >
        <defs>
          <marker id="proto-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 9 5 L 0 9 z" fill="currentColor" />
          </marker>
        </defs>
        {links.map((link) =>
          link.picked && link.path ? (
            <PulledLine key={link.key} line={link.path} zoom={zoom} data-proto-connector="" />
          ) : (
            <g key={link.key} opacity={link.picked || !picked ? 1 : 0.55}>
              <rect
                x={link.box.x}
                y={link.box.y}
                width={link.box.width}
                height={link.box.height}
                rx={3 / zoom}
                fill="currentColor"
                fillOpacity={0.08}
                stroke="currentColor"
                strokeWidth={stroke}
              />
              {link.path && (
                <path
                  d={link.path.d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={stroke}
                  markerEnd="url(#proto-arrow)"
                  data-proto-connector=""
                />
              )}
              {link.label?.icon && (
                <link.label.icon
                  x={link.box.x + link.box.width + 6 / zoom}
                  y={link.box.y + link.box.height / 2 - 5.5 / zoom}
                  width={11 / zoom}
                  height={11 / zoom}
                />
              )}
              {link.label && (
                <text
                  x={link.box.x + link.box.width + (link.label.icon ? 20 : 6) / zoom}
                  y={link.box.y + link.box.height / 2}
                  dominantBaseline="middle"
                  fill="currentColor"
                  fontSize={12 / zoom}
                  stroke="var(--surface)"
                  strokeWidth={3 / zoom}
                  paintOrder="stroke"
                >
                  {'message' in link.label ? t(link.label.message) : link.label.text}
                </text>
              )}
            </g>
          ),
        )}
      </svg>
      {start && (
        <div
          className="pointer-events-none absolute z-[7] flex origin-bottom-left items-center gap-1 rounded-tag bg-overlay-tag px-1.5 py-0.5 font-label text-caption text-on-overlay"
          style={{ left: start.x, top: start.y, transform: `translateY(-100%) translateY(-6px) scale(${1 / zoom})` }}
          data-flow-start={start.id}
        >
          <FlowStartIcon size={12} /> {t('panels.protoStart')}
        </div>
      )}
      {sourceFrame && picked && !isLayerLocked(sourceFrame, picked.selector) && (
        <ConnectHandle
          key={`${picked.frameId}:${picked.selector}`}
          frame={sourceFrame}
          selector={picked.selector}
          frames={frames}
        />
      )}
    </>
  )
}

function describe(i: Interaction): LinkLabel | null {
  switch (i.action) {
    case 'back':
      return { message: 'common.back' }
    case 'close-overlay':
      return { icon: XIcon, message: 'panels.protoCloseOverlay' }
    case 'scroll-to':
      return { icon: TargetIcon, text: i.target ?? '' }
    case 'url':
      return { icon: WebIcon, text: i.target ?? '' }
    default:
      return null
  }
}

/* the square and the line, in screen px: the edge is in the 9 of the square, and
   outside the 3 of the line */
const SQUARE = 9
const LINE = 3
const EDGE = 1
/* what one can grab round the square */
const GRAB = 14

/** The line one pulls from the square, and the link of what is picked: yellow with a black
 *  edge on any page, and the same square at its end. */
function PulledLine({ line: { d, end }, zoom, ...marks }: { line: Noodle; zoom: number } & ComponentProps<'g'>) {
  const px = 1 / zoom
  const square = (size: number) => ({
    x: end.x - (size * px) / 2,
    y: end.y - (size * px) / 2,
    width: size * px,
    height: size * px,
  })
  return (
    <g fill="none" className="forced-color-adjust-none" data-proto-line="" {...marks}>
      <path d={d} stroke="var(--on-mark)" strokeWidth={(LINE + 2 * EDGE) * px} />
      <path d={d} stroke="var(--you)" strokeWidth={LINE * px} />
      <rect {...square(SQUARE)} fill="var(--on-mark)" data-proto-end="" />
      <rect {...square(SQUARE - 2 * EDGE)} fill="var(--you)" />
    </g>
  )
}

/** The square on the picked element's right edge: drag it onto another frame
 *  to add a click → navigate interaction, as one undo step. */
function ConnectHandle({ frame, selector, frames }: { frame: Frame; selector: string; frames: Frame[] }) {
  const [rect, setRect] = useState<Rect | null>(null)
  const [drag, setDrag] = useState<{ x: number; y: number; over: Frame | null } | null>(null)
  const zoom = useStore((s) => s.viewport.zoom)
  const t = useT()

  useEffect(() => {
    let live = true
    const read = () =>
      inspectElement(frame.id, selector)
        .then((info) => live && setRect(info ? info.rect : null))
        .catch(console.error)
    void read()
    const off = onFrameChange(frame.id, () => void read())
    return () => {
      live = false
      off()
    }
  }, [frame.id, selector, frame.updatedAt])

  if (!rect) return null
  const box = worldRect(frame, rect)
  const hx = box.x + box.width
  const hy = box.y + box.height / 2

  function toWorld(clientX: number, clientY: number) {
    const stage = document.querySelector('.stage')?.getBoundingClientRect()
    const vp = useStore.getState().viewport
    return { x: (clientX - (stage?.left ?? 0) - vp.x) / vp.zoom, y: (clientY - (stage?.top ?? 0) - vp.y) / vp.zoom }
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toWorld(e.clientX, e.clientY)
    setDrag({ ...p, over: null })
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag) return
    const p = toWorld(e.clientX, e.clientY)
    const over = frames.find((f) => f.id !== frame.id && contains(f, p.x, p.y)) ?? null
    setDrag({ ...p, over })
  }
  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag) return
    e.stopPropagation()
    const target = drag.over
    setDrag(null)
    if (!target) return
    const live = useStore.getState().canvas?.frames.find((f) => f.id === frame.id) ?? frame
    const list = elementInteractions(live.html, selector)
    if (!list) return useStore.getState().pushNotice(translate('panels.protoScriptElement'))
    const next: Interaction = {
      trigger: 'click',
      action: 'navigate',
      target: target.id,
      transition: 'instant',
      duration: DEFAULT_PROTO_DURATION,
    }
    const kept = list.filter((i) => !(i.trigger === 'click' && targetsFrame(i)))
    if (saveInteractions(live, selector, [...kept, next]))
      useStore.getState().pushNotice(translate('panels.protoLinked', { name: target.name }))
  }

  const size = GRAB / zoom
  return (
    <>
      {drag && (
        <>
          {drag.over && (
            <div
              className="trace-line pointer-events-none absolute z-[8]"
              style={{
                left: drag.over.x,
                top: drag.over.y,
                width: drag.over.width,
                height: drag.over.height,
                transform: drag.over.rotation ? `rotate(${drag.over.rotation}deg)` : undefined,
              }}
              data-proto-over={drag.over.id}
            />
          )}
          <svg className="pointer-events-none absolute top-0 left-0 z-[8] overflow-visible" width={1} height={1}>
            <PulledLine line={connector(box, { x: drag.x, y: drag.y, width: 0, height: 0 })} zoom={zoom} />
          </svg>
        </>
      )}
      <div
        className="absolute z-[8] flex cursor-crosshair items-center justify-center"
        style={{ left: hx - size / 2, top: hy - size / 2, width: size, height: size }}
        title={t('panels.protoHandle')}
        aria-label={t('panels.protoHandle')}
        data-proto-handle=""
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        <span
          className="flex-none bg-you forced-color-adjust-none"
          style={{
            width: SQUARE / zoom,
            height: SQUARE / zoom,
            /* a shadow, not a border: a browser rounds the width of a border before the zoom */
            boxShadow: `inset 0 0 0 ${EDGE / zoom}px var(--on-mark)`,
          }}
          data-proto-square=""
        />
      </div>
    </>
  )
}
