import type { CSSProperties } from 'react'
import { useT, type Translate } from '../lib/i18n'
import { awaitsDesign, frameNote, type FrameNote } from '../lib/frameRuns'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { cn } from '@/lib/utils'
import type { Frame } from '../../shared/types'
import { titlePart } from '../hooks/use-title-fit'
import { ROW_MARK } from '../lib/titleFit'
import { AsciiJellyfish } from './abyss/AsciiJellyfish'
import { RowMark } from './ui/row-mark'
import { Tag } from './ui/tag'

/* How a frame looks while an agent has to do with it is decided in this file:
   the words on its title line, and the sketch that stands in for a design to
   come. */

/** What an agent does with a frame, in words: "Diazo, 3 of 5", "waits for your
 *  answer", "new, by Diazo", "changed by Diazo". */
export function noteWords(t: Translate, note: FrameNote, canAnswer: boolean): string {
  switch (note.kind) {
    case 'drafting':
      return note.step ? t('editor.frameDrawingStep', { name: note.agent, ...note.step }) : note.agent
    case 'waiting':
      return canAnswer ? t('editor.frameWaitingAnswer') : t('editor.frameWaitingAnyAnswer')
    case 'created':
      return t('editor.frameCreatedBy', { name: note.agent })
    case 'changed':
      return t('editor.frameChangedBy', { name: note.agent })
  }
}

/** What an agent does with a frame, on its title line. The agent that draws it
 *  is black words on cyan, what waits for an answer is on yellow, and the rest
 *  is soft ink. `folded`, on a small frame: the square of who it is about, with
 *  the words under the pointer. */
export function RunLabel({ note, folded = false }: { note: FrameNote; folded?: boolean }) {
  const t = useT()
  const canAnswer = useStore(canEditOpenCanvas)
  const words = noteWords(t, note, canAnswer)
  const title = note.kind === 'drafting' ? t('stage.isDesigning', { name: note.agent }) : words
  const shared = { 'data-frame-note': note.kind, ...titlePart({ mark: ROW_MARK }) }
  if (folded) {
    const who = note.kind === 'waiting' ? 'you' : 'agent'
    return <RowMark who={who} role="img" aria-label={words} title={words} {...shared} />
  }
  if (note.kind === 'created' || note.kind === 'changed')
    return (
      <span className="flex-none text-caption text-ink-3" {...shared}>
        {words}
      </span>
    )
  return (
    <Tag tone={note.kind === 'waiting' ? 'you' : 'agent'} title={title} className="flex-none" {...shared}>
      {words}
    </Tag>
  )
}

/* The sketch is drawn on a page of this size, a desktop frame at 25%, and
   scaled to its frame: the picture is the same at every zoom. */
const SKETCH_WIDTH = 360
const SKETCH_HEIGHT = 225

/** Where the sketch goes in a frame: all of it, but the first screens of a
 *  very tall page and the middle of a very wide one. */
export function sketchBox(width: number, height: number) {
  const across = Math.min(width, height * 4)
  const down = Math.min(height, width * 2.2)
  const scale = Math.min(across / SKETCH_WIDTH, down / SKETCH_HEIGHT)
  return { left: (width - across) / 2, width: Math.round(across / scale), height: Math.round(down / scale), scale }
}

const BLOCK = 'relative flex-1 rounded-tag bg-fill-2'

/**
 * A page to come: its title, a line and three blocks on the theme's own
 * ground, with two small jellyfish. `moving` lets them swim; one sketch at
 * most does so at a time, however many agents are at work (AsciiJellyfish).
 */
export function DraftSketch({
  width,
  height,
  moving,
  style,
}: {
  width: number
  height: number
  moving: boolean
  style?: CSSProperties
}) {
  const box = sketchBox(width, height)
  /* sharp enough for the zoom: the next power of two, so a pinch redraws the
     jellyfish a few times rather than at every step */
  const sharpness = useStore((s) => 2 ** Math.ceil(Math.log2(box.scale * s.viewport.zoom)))
  return (
    <div
      aria-hidden
      data-draft-sketch=""
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-frame bg-paper"
      style={style}
    >
      <div
        className="absolute top-0 origin-top-left"
        style={{ left: box.left, width: box.width, height: box.height, transform: `scale(${box.scale})` }}
      >
        <AsciiJellyfish variant="sketch" box={box} scale={sharpness} still={!moving} className="absolute inset-0" />
        <div className="absolute inset-x-[18%] top-[20%] flex h-full flex-col items-center gap-2">
          <div className="h-2.5 w-[70%] bg-fill-2" style={{ borderRadius: 4 }} />
          <div className="h-1.5 w-[44%] bg-fill-2" style={{ borderRadius: 4 }} />
          <div className="mt-3.5 flex h-[42%] w-full gap-2">
            <div className={BLOCK} />
            <div className={BLOCK}>
              <div
                className="absolute inset-0 rounded-tag"
                style={{
                  boxShadow: `inset 0 0 0 calc(1px / var(--zoom, 1) / ${box.scale}) color-mix(in srgb, var(--life) 40%, transparent)`,
                }}
              />
            </div>
            <div className={cn(BLOCK, 'opacity-50')} />
          </div>
        </div>
      </div>
    </div>
  )
}

/** What a frame wears over its artwork until its first design arrives: the
 *  sketch. Its line and the agent's squares are those of any held frame. */
export function FrameDraft({ frame, style }: { frame: Frame; style?: CSSProperties }) {
  const drafting = useStore((s) => frameNote(s, frame.id)?.kind === 'drafting')
  const empty = !frame.html && !frame.htmlDeferred
  const toFill = useStore((s) => empty && awaitsDesign(s, frame.id))
  return toFill ? <DraftSketch width={frame.width} height={frame.height} moving={drafting} style={style} /> : null
}
