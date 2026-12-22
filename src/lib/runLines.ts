/**
 * A run's events as lines a person reads (docs/runs.md, the event types): a
 * step is one line from its start to its end, the model's words are one line
 * per turn, and an event that only repeats the line before it adds none.
 */
import { formatTokens } from '../../shared/agentRuns'
import { progressOf, type Run, type RunEvent, type RunState } from '../../shared/runs'
import type { Translate } from './i18n'

export type RunLineIcon =
  | RunState
  | 'opened'
  | 'started'
  | 'step'
  | 'read'
  | 'edit'
  | 'create'
  | 'delete'
  | 'check'
  | 'search'
  | 'note'
  | 'say'
  | 'plan'
  | 'question'
  | 'answer'
  | 'line'

export interface RunLine {
  /** the seq of the event it starts with */
  key: number
  at: number
  icon: RunLineIcon
  text: string
  /** a second, quieter line: why a step failed, what a plan is for */
  detail?: string
  /** the figure at the end of the line */
  note?: string
  /** the tokens of the model turn it belongs to */
  tokens?: string
  /** the frame it wrote */
  frame?: { id: string; name?: string }
  /** the agent is on it now */
  live?: true
  failed?: true
  /** where the run came to stand */
  mark?: true
  /** the tool of a tool call's line */
  tool?: string
}

const TOOL_ICONS: readonly (readonly [RegExp, RunLineIcon])[] = [
  [/^(get|read|view|inspect|screenshot|list)_|^repo_(read|list)/, 'read'],
  [/^(create|generate|import|insert|duplicate)_/, 'create'],
  [/^(edit|set|update|begin|append|commit|sync)_/, 'edit'],
  [/^delete_/, 'delete'],
  [/^(lint|check|resolve|compare)_/, 'check'],
  [/^(find|search)_|^repo_search/, 'search'],
]

function toolIcon(tool: string): RunLineIcon {
  if (tool === 'set_status') return 'note'
  return TOOL_ICONS.find(([names]) => names.test(tool))?.[1] ?? 'edit'
}

/** The tools whose step only leads to the question or the plan after it. */
const ASKING = new Set(['ask_in_chat', 'ask_question', 'propose_plan'])

const WRITES = new Set<RunLineIcon>(['edit', 'create'])

/** The words before the question they end on, so it is said once. */
function wordsBefore(text: string, question: string): string {
  let rest = text.trimEnd()
  while (question && rest.endsWith(question)) rest = rest.slice(0, -question.length).trimEnd()
  return rest
}

class Lines {
  readonly lines: RunLine[] = []
  private readonly steps = new Map<string, RunLine>()
  private readonly touched = new Set<string>()
  private previous: RunEvent | undefined
  /** a turn's tokens that came before any line of it */
  private tokens: string | undefined
  /** an answer or a hand-over said the next move already */
  private carried = false

  constructor(
    private readonly run: Run,
    private readonly t: Translate,
  ) {}

  add(event: RunEvent) {
    this.tell(event)
    this.previous = event
  }

  private get last(): RunLine | undefined {
    return this.lines.at(-1)
  }

  private push(event: RunEvent, line: Omit<RunLine, 'key' | 'at'>): RunLine {
    const made: RunLine = { key: event.seq, at: event.at, ...line }
    if (this.tokens && (line.tool || line.icon === 'say')) {
      made.tokens = this.tokens
      this.tokens = undefined
    }
    this.lines.push(made)
    return made
  }

  private tell(event: RunEvent) {
    const { t } = this
    switch (event.type) {
      case 'state':
        return this.moved(event)
      case 'text': {
        const { delta } = event.payload
        if (this.previous?.type === 'text' && this.last?.icon === 'say') this.last.text += delta
        else if (delta.trim()) this.push(event, { icon: 'say', text: delta.trimStart() })
        return
      }
      case 'step_start': {
        const { stepId, tool, summary, frameId } = event.payload
        const icon = toolIcon(tool)
        const line = this.push(event, { icon, text: summary, tool, live: true })
        if (frameId && WRITES.has(icon)) line.frame = { id: frameId }
        this.steps.set(stepId, line)
        return
      }
      case 'step_end': {
        const { stepId, ok, detail } = event.payload
        const line = this.steps.get(stepId)
        if (!line) return
        this.steps.delete(stepId)
        delete line.live
        if (ok) return
        line.failed = true
        line.note = t('runs.stepFailed')
        if (detail) line.detail = detail
        return
      }
      case 'steps': {
        const on = progressOf(event.payload)
        if (on) this.push(event, { icon: 'step', text: t('runs.eventStep', { ...on }) })
        return
      }
      case 'frame_touched': {
        const { frameId, name, created } = event.payload
        this.touched.add(frameId)
        const wrote = this.last
        /* the step that wrote it is the line above */
        if (wrote?.tool && WRITES.has(wrote.icon) && (!wrote.frame || wrote.frame.id === frameId)) {
          wrote.frame = { id: frameId, name }
          return
        }
        this.push(event, {
          icon: created ? 'create' : 'edit',
          text: t(created ? 'runs.eventCreated' : 'runs.eventChanged', {
            frame: name ?? t('runs.frames', { count: 1 }),
          }),
          frame: { id: frameId, name },
        })
        return
      }
      case 'plan': {
        this.dropAsking()
        const { summary, screens } = event.payload
        this.push(event, {
          icon: 'plan',
          text: t('runs.eventPlan'),
          ...(summary ? { detail: summary } : {}),
          ...(screens.length ? { note: t('runs.eventScreens', { count: screens.length }) } : {}),
        })
        return
      }
      case 'question': {
        this.dropAsking()
        const { text, why } = event.payload
        if (this.last?.icon === 'say') {
          this.last.text = wordsBefore(this.last.text, text)
          if (!this.last.text) this.lines.pop()
        }
        this.push(event, { icon: 'question', text: t('runs.eventAsks', { text }), ...(why ? { detail: why } : {}) })
        return
      }
      case 'answer': {
        const { by, text } = event.payload
        this.carried = true
        this.push(event, {
          icon: 'answer',
          text: by ? t('runs.eventAnswered', { name: by, text }) : t('runs.eventAnsweredNobody', { text }),
        })
        return
      }
      case 'review_decision': {
        const { by, name, decision, deleted, frameId } = event.payload
        const words = deleted ? 'runs.eventDeleted' : decision === 'keep' ? 'runs.eventKept' : 'runs.eventReverted'
        this.push(event, {
          icon: deleted ? 'delete' : decision === 'keep' ? 'check' : 'edit',
          text: t(words, { name: by, frame: name }),
          ...(deleted ? {} : { frame: { id: frameId, name } }),
        })
        return
      }
      case 'usage': {
        const { tokensIn, tokensOut } = event.payload
        const words = t('runs.tokensValue', { in: formatTokens(tokensIn), out: formatTokens(tokensOut) })
        /* the turn's words come just before its usage, its steps just after */
        if (this.last?.icon === 'say' && this.previous?.type === 'text' && !this.last.tokens) this.last.tokens = words
        else this.tokens = words
        return
      }
      case 'error':
        this.push(event, { icon: 'failed', text: event.payload.reason, failed: true })
        return
    }
  }

  /** The step that asked says less than the question it put. */
  private dropAsking() {
    if (this.last?.tool && ASKING.has(this.last.tool)) this.lines.pop()
  }

  private closeSteps(cut: boolean) {
    for (const line of this.steps.values()) {
      delete line.live
      if (cut) line.note = this.t('runs.stepCut')
    }
    this.steps.clear()
  }

  private moved(event: Extract<RunEvent, { type: 'state' }>) {
    const { t, run } = this
    const { from, to, by, reason, resumed } = event.payload
    const mark = (text: string, more: Partial<RunLine> = {}) =>
      this.push(event, { icon: to, text, mark: true, ...more })
    const quiet = (icon: RunLineIcon, text: string, detail?: string) =>
      this.push(event, { icon, text, ...(detail ? { detail } : {}) })
    if (from === 'running') this.closeSteps(to === 'failed' || to === 'stopped' || to === 'queued')
    if (from === null) return this.opened(event)
    switch (to) {
      case 'queued':
        if (from === 'needs_input') return
        if (resumed) quiet('line', t('runs.eventResumed'), reason)
        else if (from === 'failed' || from === 'stopped')
          quiet('line', by ? t('runs.eventRetried', { name: by }) : t('runs.eventRetriedNobody'))
        else quiet('line', t(reason ? 'runs.eventBack' : 'runs.eventHandedOn'), reason)
        return
      case 'running':
        /* the line before said it: an answer, or an outside agent's opening */
        if (this.carried) this.carried = false
        else quiet('started', by ? t('runs.eventTaken', { agent: by }) : t('runs.eventStarted'))
        return
      case 'needs_input':
        if (this.last?.icon !== 'question' && this.last?.icon !== 'plan') mark(t('runs.needsInput'))
        return
      case 'needs_review':
        mark(t('runs.needsReview'), {
          note: t('runs.eventFramesChanged', { count: this.touched.size || run.frameIds.length }),
        })
        return
      case 'done':
        mark(t('runs.done'))
        return
      case 'failed': {
        /* the error's own line said why; the state takes its place */
        if (this.last?.icon === 'failed' && !this.last.mark && this.last.text === reason) this.lines.pop()
        mark(t('runs.failed'), { failed: true, ...(reason ? { detail: reason } : {}) })
        return
      }
      case 'stopped':
        mark(by ? t('runs.stoppedBy', { name: by }) : t('runs.stopped'))
    }
  }

  private opened(event: RunEvent) {
    const { t, run } = this
    const name = run.owner.name.trim()
    if (run.kind === 'external') {
      this.carried = true
      const agent = run.agent || t('runs.outsideAgent')
      this.push(event, {
        icon: 'opened',
        text: name && name !== agent ? t('runs.eventOpened', { agent, name }) : t('runs.eventOpenedAlone', { agent }),
        note: t('runs.eventMcp'),
      })
    } else
      this.push(event, { icon: 'opened', text: name ? t('runs.eventAsked', { name }) : t('runs.eventAskedNobody') })
  }
}

/** The timeline of a run, first event first. */
export function runLines(events: readonly RunEvent[], run: Run, t: Translate): RunLine[] {
  const lines = new Lines(run, t)
  for (const event of events) lines.add(event)
  return lines.lines
}
