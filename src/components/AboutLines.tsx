import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Frame } from '../../shared/types'
import { backdropTone, type Backdrop } from '../lib/backdrop'
import { isCanvasElement } from '../lib/drawing'
import { selectionBox, type Bounds, type Box } from '../lib/elementRotate'
import { thingIsAt, useComparedId } from '../lib/ideaCard'
import { useOpenAbout } from '../lib/openAbout'
import { usePageShown } from '../lib/pageShown'

/**
 * The thin line round what the open comment is about, over its frame, and the dashed one
 * where a thing moves. It is the line of whatever one points at (`trace-line`), without
 * the squares of what is picked. The document of the frame says where things are, once
 * and then each time one has moved (src/lib/frameAboutRuntime.ts). While one compares two
 * ideas there is no line, and the card has to know where the thing is.
 */

interface ThingAt {
  rect: Bounds
  rotation: number
  box: Box
  backdrop: Backdrop
}

interface GoesAt {
  x: number
  y: number
  width: number
  backdrop: Backdrop
}

interface AboutAt {
  /** null for one that is not on the page any more */
  things: (ThingAt | null)[]
  goes: GoesAt | null
}

export function AboutLines({
  frame,
  iframe,
  isReady,
}: {
  frame: Frame
  iframe: RefObject<HTMLIFrameElement | null>
  /** the document of the frame answers; a frame shown as a picture has none */
  isReady: boolean
}) {
  const about = useOpenAbout((s) => s.byFrame[frame.id])
  const asked = about && isReady && about.things.length > 0 ? about : null
  const [at, setAt] = useState<AboutAt | null>(null)
  const [seen, setSeen] = useState(asked)
  if (seen !== asked) {
    setSeen(asked)
    /* a list that changes keeps its lines until the frame answers: a comment that is
       saved names its thing in another way */
    if (!asked) setAt(null)
  }
  const key = useRef(0)
  const comparedId = useComparedId()
  /* asked again once an idea is drawn: the answer is then where the thing is in that page */
  const drawn = usePageShown((s) => (comparedId ? s.drawn[frame.id] : undefined))

  useEffect(() => {
    const doc = iframe.current?.contentWindow
    if (!asked || !doc) return
    const mine = ++key.current
    const onMessage = ({ source, data }: MessageEvent) => {
      if (source !== doc || data?.type !== 'doop:about-at' || data.key !== mine) return
      const now = data.at as AboutAt
      setAt(now)
      if (comparedId) thingIsAt({ askedId: comparedId, frameId: frame.id }, now.things[0]?.rect, drawn)
    }
    window.addEventListener('message', onMessage)
    doc.postMessage({ type: 'doop:about', about: asked, key: mine }, '*')
    return () => {
      window.removeEventListener('message', onMessage)
      doc.postMessage({ type: 'doop:about', about: null }, '*')
    }
  }, [asked, iframe, comparedId, drawn, frame.id])

  if (!about || comparedId) return null
  const tone = (backdrop: Backdrop, box?: Bounds) =>
    backdropTone(backdrop, { seeThrough: isCanvasElement(frame.html), ...(box ? { box } : {}), frame })
  return (
    <>
      {about.whole && <div data-about-line="frame" className="trace-line pointer-events-none absolute inset-0 z-[3]" />}
      {at?.things.map(
        (thing, i) =>
          thing && (
            <div
              key={i}
              data-about-line="thing"
              data-backdrop={tone(thing.backdrop, thing.rect)}
              className="trace-line pointer-events-none absolute z-[3]"
              style={selectionBox(thing.rect, thing.rotation, thing.box)}
            />
          ),
      )}
      {at?.goes && <GoesLine at={at.goes} tone={tone(at.goes.backdrop)} />}
    </>
  )
}

/** One screen pixel thick at every zoom, its middle on the middle of the space. It is
 *  drawn, not a border, whose dashes would change with the zoom. */
function GoesLine({ at: { x, y, width }, tone }: { at: GoesAt; tone: ReturnType<typeof backdropTone> }) {
  return (
    <svg
      data-about-goes=""
      data-backdrop={tone}
      aria-hidden
      className="pointer-events-none absolute z-[3] block overflow-visible"
      style={{ left: x, top: y, width, height: 1 }}
    >
      <line
        x2="100%"
        stroke="var(--trace)"
        style={{
          strokeWidth: 'calc(1px / var(--zoom, 1))',
          strokeDasharray: 'calc(4px / var(--zoom, 1)) calc(3px / var(--zoom, 1))',
        }}
      />
    </svg>
  )
}
