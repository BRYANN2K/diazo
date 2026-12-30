import { canvasPages } from '../../shared/pages'
import type { AgentTask, Presence } from '../../shared/types'
import { useT } from '../lib/i18n'
import { usePageCanvas } from '../lib/pages'
import { cardsWaiting } from '../lib/runs'
import { useStore } from '../lib/store'
import { DashedLine } from './DashedLine'
import { Tag } from './ui/tag'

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

/* A page to come, in the px of a 518 px wide frame: its bar, a picture, and
   beside it a title, two lines and a button. [x, y, width, height, radius] */
const BLOCKS = [
  [24, 15, 44, 8, 2],
  [412, 15, 30, 8, 2],
  [454, 11, 40, 16, 3],
  [24, 60, 228, 188, 5],
  [284, 78, 92, 8, 2],
  [284, 98, 196, 18, 3],
  [284, 122, 150, 18, 3],
  [284, 156, 196, 8, 2],
  [284, 170, 176, 8, 2],
  [284, 196, 72, 24, 5],
] as const

/** What stands inside until the agent starts: plain grey blocks, still. */
function PageToCome() {
  return (
    <svg aria-hidden viewBox="0 0 518 388.5" className="absolute inset-0 size-full bg-paper">
      {BLOCKS.map(([x, y, width, height, rx]) => (
        <rect key={`${x} ${y}`} className="fill-fill-2" {...{ x, y, width, height, rx }} />
      ))}
    </svg>
  )
}

/**
 * Placeholder artboards for agents that claimed a card but have not touched a
 * frame yet, so the reading and thinking before the first design shows on the
 * canvas too. One sits at the server's auto-placement spot, where the work
 * will land: a dashed line without squares, since nobody draws there yet, under
 * the agent's name and "Works here next". Purely presentational: nothing
 * persists, and it yields the moment the agent touches a real frame.
 */
export function GhostFrames() {
  const t = useT()
  const canvas = usePageCanvas()
  const activePageId = useStore((s) => s.activePageId)
  const presences = useStore((s) => s.presences)
  const tasks = useStore((s) => s.tasks)
  const runs = useStore((s) => s.runs)
  if (!canvas || activePageId !== canvasPages(canvas)[0]!.id) return null
  const waiting = cardsWaiting(runs)
  const next = Object.values(presences).filter((agent) => cardInHand(agent, tasks, waiting))
  /* mirror store.createFrame's auto-placement: right of the right-most frame */
  const rightmost = canvas.frames.reduce((mx, f) => Math.max(mx, f.x + f.width), 0)
  const baseX = canvas.frames.length ? rightmost + GAP : 120
  return (
    <>
      {next.map((agent, i) => (
        <div
          key={agent.clientId}
          data-ghost-frame=""
          className="pointer-events-none absolute"
          style={{ left: baseX + i * (WIDTH + GAP), top: 120, width: WIDTH, height: HEIGHT }}
        >
          {/* the title row of a frame (FrameView): in screen px, as wide as the frame on screen. Words with
              no room left beside the name go to a second line, whole and out of sight */}
          <div
            data-ghost-title=""
            className="absolute bottom-full left-0 flex h-4.5 origin-bottom-left select-none flex-wrap items-center gap-x-2 overflow-hidden whitespace-nowrap text-body text-ink-3"
            style={{
              width: 'calc(100% * var(--zoom, 1))',
              transform: 'scale(calc(1 / var(--zoom, 1))) translateY(-5px)',
            }}
          >
            <Tag tone="agent" className="max-w-full">
              <span className="truncate">{agent.name}</span>
            </Tag>
            <span>{t('editor.frameNext')}</span>
          </div>
          <PageToCome />
          <DashedLine data-ghost-line="" stroke="var(--trace)" gap="var(--trace-gap)" dash={[4, 4]} />
        </div>
      ))}
    </>
  )
}
