import { canvasPages } from '../../shared/pages'
import type { AgentTask, Presence } from '../../shared/types'
import type { Run } from '../../shared/runs'
import { useT } from '../lib/i18n'
import { usePageCanvas } from '../lib/pages'
import { cardsWaiting } from '../lib/runs'
import { useStore } from '../lib/store'
import { DraftSketch } from './FrameRunLabel'
import { HeldLine, HolderSquares } from './HolderMarks'
import { EditIcon } from './ui/icons'
import { RowMark } from './ui/row-mark'

/* the size and the gap a frame gets when its agent gives none (store.createFrame) */
const WIDTH = 640
const HEIGHT = 480
const GAP = 80

/** The card an agent took and has not touched a frame for yet. */
function cardInHand(agent: Presence, tasks: readonly AgentTask[], waiting: ReadonlyMap<string, unknown>) {
  if (agent.kind !== 'agent' || !agent.status || agent.activeFrameId) return undefined
  return tasks.find(
    (task) =>
      task.queuedBy && task.agentName === agent.name && !task.endedAt && !task.failedAt && !waiting.has(task.id),
  )
}

/** "drafting · 3/5" after the agent's name, the first word alone on a small one,
 *  then a glyph. DIA-123 draws this place again. */
function GhostLabel({ run }: { run: Run | undefined }) {
  const t = useT()
  const { index, total } = run?.progress ?? {}
  const step = index && total ? { index, total } : undefined
  const word = t('editor.frameDrafting')
  return (
    <span className="flex shrink-0 text-caption text-ink">
      <span className="sr-only">{step ? t('editor.frameDraftingStep', step) : word}</span>
      <span aria-hidden className="@max-[230px]/title:hidden">
        {step ? `${word} · ${step.index}/${step.total}` : word}
      </span>
      <span aria-hidden className="hidden @max-[230px]/title:inline @max-[88px]/title:hidden">
        {word}
      </span>
      <EditIcon className="hidden size-3 self-center @max-[88px]/title:block" />
    </span>
  )
}

/**
 * Placeholder artboards for agents that claimed a card but have not touched a
 * frame yet, so the reading and thinking before the first design shows on the
 * canvas too. One sits at the server's auto-placement spot, where the work
 * will land, and looks like the empty frame its agent is about to fill, under
 * the agent's name. Purely presentational: nothing persists, and it yields the
 * moment the agent touches a real frame.
 */
export function GhostFrames() {
  const canvas = usePageCanvas()
  const activePageId = useStore((s) => s.activePageId)
  const presences = useStore((s) => s.presences)
  const tasks = useStore((s) => s.tasks)
  const runs = useStore((s) => s.runs)
  if (!canvas || activePageId !== canvasPages(canvas)[0]!.id) return null
  const waiting = cardsWaiting(runs)
  const working = Object.values(presences).flatMap((agent) => {
    const card = cardInHand(agent, tasks, waiting)
    return card ? [{ agent, run: runs.find((run) => run.taskId === card.id) }] : []
  })
  /* mirror store.createFrame's auto-placement: right of the right-most frame */
  const rightmost = canvas.frames.reduce((mx, f) => Math.max(mx, f.x + f.width), 0)
  const baseX = canvas.frames.length ? rightmost + GAP : 120
  return (
    <>
      {working.map(({ agent, run }, i) => (
        <div
          key={agent.clientId}
          data-ghost-frame=""
          className="pointer-events-none absolute"
          style={{ left: baseX + i * (WIDTH + GAP), top: 120, width: WIDTH, height: HEIGHT }}
        >
          {/* the title row of a frame (FrameView): in screen px, as wide as the frame on screen */}
          <div
            className="@container/title absolute bottom-full left-0 flex origin-bottom-left select-none items-center gap-1.5 overflow-hidden whitespace-nowrap text-body text-ink-3"
            style={{
              width: 'calc(100% * var(--zoom, 1))',
              transform: 'scale(calc(1 / var(--zoom, 1))) translateY(-6px)',
            }}
          >
            <RowMark who="agent" />
            <span className="@max-[112px]/title:hidden">{agent.name}</span>
            <GhostLabel run={run} />
          </div>
          <DraftSketch width={WIDTH} height={HEIGHT} moving />
          <HeldLine className="rounded-frame" />
          <HolderSquares who="agent" />
        </div>
      ))}
    </>
  )
}
