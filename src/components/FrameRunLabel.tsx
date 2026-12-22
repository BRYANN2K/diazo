import { useT, type Translate } from '../lib/i18n'
import { frameNote, type FrameNote } from '../lib/frameRuns'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { cn } from '@/lib/utils'
import { EditIcon, HelpIcon, PlusIcon } from './ui/icons'

/* How a frame looks while an agent has to do with it is decided in this file:
   the label below, and what FrameView puts on the frame's edge and name. */

/** The edge of a frame being drawn: a 1px beam in the agent's cyan travels
 *  round it over a faint ring (it holds still under reduced motion). */
export const DRAFTING_EDGE =
  "agent-beam before:z-[3] after:pointer-events-none after:absolute after:-inset-px after:z-[3] after:border after:border-agent/35 after:content-['']"

/** The name of a frame with a label: on a small frame it leaves the label its place. */
export const LABELLED_NAME = '@max-[112px]/title:hidden'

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

/**
 * What an agent is doing with the frame, after its name: "drafting, 3 of 5",
 * "changed by Diazo", "new, by Diazo", "waiting for your answer". The title
 * row is as wide as the frame on screen, so a zoomed-out canvas gets the first
 * word alone, then a glyph. Cyan is the agent at work, and nothing else.
 */
export function FrameRunLabel({ frameId }: { frameId: string }) {
  const t = useT()
  const note = useStore((s) => frameNote(s, frameId))
  const canAnswer = useStore(canEditOpenCanvas)
  if (!note) return null
  const words = wordsOf(t, note, canAnswer)
  const Glyph = GLYPH[note.kind]
  return (
    <span
      data-frame-note={note.kind}
      title={note.kind === 'drafting' ? t('stage.isDesigning', { name: note.agent }) : words}
      className={cn(
        'flex max-w-[26ch] shrink-0 gap-1 tabular-nums',
        note.kind === 'drafting' ? 'text-life' : 'text-ink-3',
      )}
    >
      <span className="sr-only">{words}</span>
      <span aria-hidden className="@max-[112px]/title:hidden">
        ·
      </span>
      <span aria-hidden className="truncate @max-[200px]/title:hidden">
        {words}
      </span>
      <span aria-hidden className="hidden @max-[200px]/title:inline @max-[64px]/title:hidden">
        {t(SHORT[note.kind])}
      </span>
      <Glyph className="hidden size-3 self-center @max-[64px]/title:block" />
    </span>
  )
}
