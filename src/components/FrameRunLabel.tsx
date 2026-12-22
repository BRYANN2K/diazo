import type { CSSProperties } from 'react'
import { useT, type Translate } from '../lib/i18n'
import { awaitsDesign, frameNote, type FrameNote } from '../lib/frameRuns'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { cn } from '@/lib/utils'
import type { Frame } from '../../shared/types'
import { AsciiJellyfish } from './abyss/AsciiJellyfish'
import { EditIcon, HelpIcon, PlusIcon } from './ui/icons'

/* How a frame looks while an agent has to do with it is decided in this file:
   the label after its name, the edge of a frame being drawn, and the sketch
   that stands in for a design to come. */

/** The name of a frame with a label: on a small frame it leaves the label its place. */
export const LABELLED_NAME = '@max-[112px]/title:hidden'

/** The title row of a frame being drawn: the glow of its dot is not cut at the frame's edge. */
export const DRAFTING_TITLE = 'overflow-clip [overflow-clip-margin:8px]'

const GLYPH = { drafting: EditIcon, changed: EditIcon, created: PlusIcon, waiting: HelpIcon } as const

const SHORT = {
  drafting: 'editor.frameDrafting',
  changed: 'editor.frameChanged',
  created: 'editor.frameCreated',
  waiting: 'editor.frameWaiting',
} as const

function wordsOf(t: Translate, note: FrameNote, canAnswer: boolean): string {
  switch (note.kind) {
    case 'drafting':
      return note.step ? t('editor.frameDraftingStep', note.step) : t('editor.frameDrafting')
    case 'waiting':
      return canAnswer ? t('editor.frameWaitingAnswer') : t('editor.frameWaitingAnyAnswer')
    case 'created':
      return t('editor.frameCreatedBy', { name: note.agent })
    case 'changed':
      return t('editor.frameChangedBy', { name: note.agent })
  }
}

/** The same for the eye, where a step takes as few characters as it can: "drafting · 3/5". */
function shownOf(t: Translate, note: FrameNote, canAnswer: boolean): string {
  if (note.kind !== 'drafting' || !note.step) return wordsOf(t, note, canAnswer)
  return `${t('editor.frameDrafting')} · ${note.step.index}/${note.step.total}`
}

/**
 * What an agent is doing with a frame, after its name: "drafting · 3/5",
 * "changed by Diazo", "new, by Diazo", "waiting for your answer". The title
 * row is as wide as the frame on screen, so a zoomed-out canvas gets the first
 * word alone, then a glyph. Cyan is the agent at work, and nothing else.
 */
export function RunLabel({ note }: { note: FrameNote }) {
  const t = useT()
  const canAnswer = useStore(canEditOpenCanvas)
  const words = wordsOf(t, note, canAnswer)
  const Glyph = GLYPH[note.kind]
  return (
    <span
      data-frame-note={note.kind}
      title={note.kind === 'drafting' ? t('stage.isDesigning', { name: note.agent }) : words}
      className={cn(
        'flex max-w-[26ch] shrink-0 font-mono text-caption',
        note.kind === 'drafting' ? 'text-life' : 'text-ink-3',
      )}
    >
      <span className="sr-only">{words}</span>
      <span aria-hidden className="truncate @max-[230px]/title:hidden">
        {shownOf(t, note, canAnswer)}
      </span>
      <span aria-hidden className="hidden @max-[230px]/title:inline @max-[88px]/title:hidden">
        {t(SHORT[note.kind])}
      </span>
      <Glyph className="hidden size-3 self-center @max-[88px]/title:block" />
    </span>
  )
}

export function FrameRunLabel({ frameId }: { frameId: string }) {
  const note = useStore((s) => frameNote(s, frameId))
  return note ? <RunLabel note={note} /> : null
}

/**
 * The edge of a frame being drawn: a ring of one screen pixel and a soft glow,
 * the same at every zoom, and a beam that travels round the ring (it holds
 * still under reduced motion). The `dark` island is for the light theme, whose
 * ring keeps the bright cyan.
 */
export function DraftingEdge({ style }: { style?: CSSProperties }) {
  return (
    <div
      aria-hidden
      data-drafting-edge=""
      className={cn(
        'dark pointer-events-none absolute inset-0 rounded-frame',
        'shadow-[0_0_0_calc(1px/var(--zoom,1))_color-mix(in_srgb,var(--life)_35%,transparent),0_0_calc(40px/var(--zoom,1))_calc(-8px/var(--zoom,1))_color-mix(in_srgb,var(--life)_25%,transparent)]',
        'agent-beam before:-inset-[calc(1px/var(--zoom,1))] before:p-[calc(1px/var(--zoom,1))]',
      )}
      style={style}
    />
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
                className="dark absolute inset-0 rounded-tag"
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

/** What a frame wears over its artwork while an agent draws it: the edge, and
 *  the sketch until its first design arrives. */
export function FrameDraft({ frame, style }: { frame: Frame; style?: CSSProperties }) {
  const drafting = useStore((s) => frameNote(s, frame.id)?.kind === 'drafting')
  const empty = !frame.html && !frame.htmlDeferred
  const toFill = useStore((s) => empty && awaitsDesign(s, frame.id))
  return (
    <>
      {toFill && <DraftSketch width={frame.width} height={frame.height} moving={drafting} style={style} />}
      {drafting && <DraftingEdge style={style} />}
    </>
  )
}
