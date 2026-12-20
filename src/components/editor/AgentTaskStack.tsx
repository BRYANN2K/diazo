import { useEffect, useState, type ReactNode } from 'react'
import type { AgentTask } from '../../../shared/types'
import { approvalCategory } from '../../../shared/frameStatuses'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { api } from '../../lib/api'
import { taskFrameId } from '../../lib/taskFrame'
import { timeAgo } from '../../lib/time'
import { isResidentLimit } from '../TeamAllowance'
import { useT } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { JellyGlyph } from '../abyss/JellyGlyph'
import { Button } from '../ui/button'
import { Pressable } from '../ui/pressable'
import { IconButton } from '../ui/icon-button'
import { CheckIcon, ClockIcon, XIcon } from '../ui/icons'

/* The agent's work, stacked just above the bar (Abyss rule 3): a glass card
   per task that needs a look, two at most, then "n more", which opens the
   whole list in Ask. A card is working (the jelly, step x of y, the time, Stop),
   ready for review (Review), done, or failed (Retry). Done cards leave on
   their own after a while; a failed one stays until it is dismissed. */

/** cards shown before "n more" */
const SHOWN = 2
/** a finished task keeps its card this long */
const DONE_FOR_MS = 2 * 60_000
/** a task whose frame waits for review keeps its card this long */
const REVIEW_FOR_MS = 60 * 60_000
/** a failure keeps its card this long, unless dismissed */
const FAILED_FOR_MS = 60 * 60_000

export type TaskCardKind = 'working' | 'review' | 'done' | 'failed'

export interface TaskCard {
  task: AgentTask
  kind: TaskCardKind
  frameId?: string
  frameName?: string
}

type State = ReturnType<typeof useStore.getState>

/** The cards the stack would show, most pressing first: working, then ready
 *  for review, then failed, then done; one card per frame for the finished. */
export function taskCards(s: State, now: number, dismissed: ReadonlySet<string> = new Set()): TaskCard[] {
  const frames = s.canvas?.frames ?? []
  const cards: TaskCard[] = []
  const seenFrames = new Set<string>()
  /* the store keeps the newest task first */
  for (const task of s.tasks) {
    if (!task.agentName || dismissed.has(task.id)) continue
    const frameId = taskFrameId(task, s)
    const frame = frameId ? frames.find((f) => f.id === frameId) : undefined
    const base = { task, frameId, frameName: frame?.name }
    if (!task.endedAt && !task.failedAt) {
      cards.push({ ...base, kind: 'working' })
      continue
    }
    if (frameId && seenFrames.has(frameId)) continue
    if (frameId) seenFrames.add(frameId)
    if (task.failedAt) {
      if (now - task.failedAt < FAILED_FOR_MS) cards.push({ ...base, kind: 'failed' })
      continue
    }
    const ended = task.endedAt ?? now
    if (frame && approvalCategory(frame.approval) === 'review' && now - ended < REVIEW_FOR_MS)
      cards.push({ ...base, kind: 'review' })
    else if (now - ended < DONE_FOR_MS) cards.push({ ...base, kind: 'done' })
  }
  const rank: Record<TaskCardKind, number> = { working: 0, review: 1, failed: 2, done: 3 }
  return cards.sort((a, b) => rank[a.kind] - rank[b.kind])
}

/** m:ss, or h:mm:ss past the hour: how long a running task has been at it. */
export function elapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** A clock for the cards: ticks every second while something runs, else every 15. */
function useNow(fast: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), fast ? 1000 : 15_000)
    return () => window.clearInterval(timer)
  }, [fast])
  return now
}

function goToFrame(frameId: string | undefined) {
  if (!frameId) return
  const s = useStore.getState()
  s.select(frameId)
  s.requestFlyTo(frameId)
}

function reportLimit(err: unknown) {
  if (isResidentLimit(err)) useStore.getState().setLimitWall(true)
  else console.error(err)
}

export function AgentTaskStack({ onShowAll, className }: { onShowAll: () => void; className?: string }) {
  const t = useT()
  /* the store slices the cards read (tasks, frames, where agents are)
     re-render the stack; the cards are cheap to derive on each one */
  const tasks = useStore((s) => s.tasks)
  const canvas = useStore((s) => s.canvas)
  const presences = useStore((s) => s.presences)
  const streams = useStore((s) => s.streams)
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set())
  const running = tasks.some((task) => task.agentName && !task.endedAt && !task.failedAt)
  const now = useNow(running)
  const cards = taskCards({ ...useStore.getState(), tasks, canvas, presences, streams }, now, dismissed)
  if (!cards.length) return null
  const shown = cards.slice(0, SHOWN)
  const more = cards.length - shown.length
  const dismiss = (id: string) => setDismissed((prev) => new Set(prev).add(id))
  return (
    <section
      aria-label={t('editor.tasksLabel')}
      data-agent-tasks=""
      className={cn('pointer-events-none flex w-[min(440px,calc(100vw-16px))] flex-col gap-2', className)}
    >
      {more > 0 && (
        <Pressable
          layout="inline"
          focus="ring"
          data-tasks-more=""
          title={t('editor.taskMoreTitle')}
          onClick={onShowAll}
          className="glass press pointer-events-auto h-6 gap-1.5 self-center rounded-pill px-2.5 font-mono text-caption text-ink-2 hover:text-ink"
        >
          <ClockIcon className="size-3" />
          {t('editor.taskMore', { count: more })}
        </Pressable>
      )}
      {shown.map((card) => (
        <TaskCardView key={card.task.id} card={card} now={now} onDismiss={() => dismiss(card.task.id)} />
      ))}
    </section>
  )
}

function TaskCardView({ card, now, onDismiss }: { card: TaskCard; now: number; onDismiss: () => void }) {
  const t = useT()
  const canvasId = useStore((s) => s.canvas?.id)
  const canEdit = useStore(canEditOpenCanvas)
  const { task, kind, frameId } = card
  const owned = !!task.queuedBy && !!canvasId && canEdit
  const steps = task.pipeline && task.pipeline.length > 1 ? task.pipeline.length : 0
  const step = Math.min(steps, (task.stage ?? 0) + 1)
  const start = task.runStartedAt ?? task.startedAt

  const title =
    kind === 'review'
      ? t('editor.taskReady', { frame: card.frameName ?? task.status })
      : kind === 'failed'
        ? (task.failureReason ?? task.status)
        : task.status
  const meta: string[] = [task.agentName]
  if (kind === 'working') {
    if (steps) meta.push(t('editor.taskStep', { step, total: steps }))
    meta.push(elapsed(now - start))
  } else {
    const at = task.failedAt ?? task.endedAt
    if (at) meta.push(timeAgo(at))
  }

  let tile: ReactNode
  let action: ReactNode = null
  if (kind === 'working') {
    tile = <JellyGlyph size={32} label={t('editor.taskWorking', { name: task.agentName })} />
    if (owned)
      action = (
        <Button
          variant="bare"
          size="sm"
          className="press h-7 gap-1.5 rounded-pill px-2.5 text-body text-ink-2"
          onClick={(e) => {
            e.stopPropagation()
            api.stopCard(canvasId, task.id).catch(console.error)
          }}
        >
          <span aria-hidden className="size-2 bg-current" />
          {t('editor.taskStop')}
        </Button>
      )
  } else if (kind === 'review') {
    tile = (
      <span className="grid size-9 place-items-center rounded-control bg-signal-wash">
        <span className="size-2.5 rounded-pill bg-signal shadow-[0_0_0_4px_var(--signal-wash)]" />
      </span>
    )
    action = (
      <Button
        variant="bare"
        size="sm"
        className="press h-8 rounded-pill bg-well px-3.5 text-body text-action-ink hover:bg-well hover:text-action-ink"
        onClick={(e) => {
          e.stopPropagation()
          goToFrame(frameId)
        }}
      >
        {t('editor.taskReview')}
      </Button>
    )
  } else if (kind === 'done') {
    tile = (
      <span className="grid size-9 place-items-center rounded-control bg-ok-wash text-ok">
        <CheckIcon className="size-4" />
      </span>
    )
  } else {
    tile = (
      <span className="grid size-9 place-items-center rounded-control bg-danger-wash text-danger">
        <span aria-hidden className="font-mono text-body font-semibold">
          !
        </span>
      </span>
    )
    if (owned)
      action = (
        <Button
          variant="bare"
          size="sm"
          className="press h-8 rounded-pill bg-well px-3.5 text-body text-ink hover:bg-well"
          onClick={(e) => {
            e.stopPropagation()
            api.retryCard(canvasId, task.id).catch(reportLimit)
          }}
        >
          {t('editor.taskRetry')}
        </Button>
      )
  }

  return (
    <div
      data-task-card={kind}
      className="glass pointer-events-auto relative flex animate-enter items-center gap-3 overflow-hidden rounded-card p-2.5"
    >
      <Pressable
        layout="inline"
        focus="ring"
        disabled={!frameId}
        onClick={() => goToFrame(frameId)}
        className="min-w-0 flex-1 cursor-pointer gap-3 rounded-row text-left disabled:cursor-default"
      >
        <span className="flex flex-none">{tile}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="truncate text-heading font-medium text-ink" title={title}>
            {title}
          </b>
          <span className="truncate font-mono text-caption text-ink-3">
            {kind === 'done' ? `${t('editor.taskDone')} · ` : kind === 'failed' ? `${t('editor.taskFailed')} · ` : ''}
            {meta.join(' · ')}
          </span>
        </span>
      </Pressable>
      {action}
      {(kind === 'done' || kind === 'failed') && (
        <IconButton size="sm" shape="round" aria-label={t('editor.taskDismiss')} onClick={onDismiss}>
          <XIcon />
        </IconButton>
      )}
      {kind === 'working' && steps > 0 && (
        <span
          aria-hidden
          className="absolute bottom-0 left-0 h-0.5 bg-[linear-gradient(90deg,transparent,var(--life))] transition-[width] duration-slow ease-abyss"
          style={{ width: `${Math.round((step / steps) * 100)}%` }}
        />
      )}
    </div>
  )
}
