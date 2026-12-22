import { memo, useState, type ComponentType } from 'react'
import { isRunState } from '../../../shared/runs'
import { useT } from '../../lib/i18n'
import type { RunLine, RunLineIcon } from '../../lib/runLines'
import { goToFrames } from '../../lib/goToFrames'
import { fullDate, secondWords, type FrameNames } from '../../lib/runWords'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import {
  AlertIcon,
  CheckIcon,
  CirclePlusIcon,
  ClockIcon,
  CommentIcon,
  EditIcon,
  EyeIcon,
  FrameIcon,
  HelpIcon,
  ListIcon,
  MessageSquareIcon,
  OrderedListIcon,
  PlayIcon,
  SearchIcon,
  TargetIcon,
  TrashIcon,
  type IconProps,
} from '../ui/icons'
import { RunStateMark } from './RunMark'

const ICONS: Partial<Record<RunLineIcon, ComponentType<IconProps>>> = {
  opened: TargetIcon,
  started: PlayIcon,
  step: OrderedListIcon,
  read: EyeIcon,
  edit: EditIcon,
  create: CirclePlusIcon,
  delete: TrashIcon,
  check: CheckIcon,
  search: SearchIcon,
  note: ListIcon,
  say: MessageSquareIcon,
  plan: ListIcon,
  question: HelpIcon,
  answer: CommentIcon,
  line: ClockIcon,
}

/** Words past this many characters fold behind "Show more". */
const FOLD_AT = 280

function LineIcon({ line }: { line: RunLine }) {
  if (line.live)
    return (
      <span
        className="size-1.5 animate-[agent-pulse_1.6s_ease-in-out_infinite] rounded-pill bg-life"
        data-run-live=""
      />
    )
  if (isRunState(line.icon) && line.mark) return <RunStateMark state={line.icon} />
  const Icon = line.failed ? AlertIcon : (ICONS[line.icon] ?? AlertIcon)
  return (
    <Icon
      className={cn(
        'size-3.5 text-ink-3',
        line.icon === 'question' && 'text-caution-ink',
        line.failed && 'text-danger',
      )}
    />
  )
}

/** The frame a line wrote: flies to it, or says it is no longer there. */
function FrameChip({ frame, names }: { frame: NonNullable<RunLine['frame']>; names: FrameNames }) {
  const t = useT()
  const name = names.get(frame.id)
  const label = (
    <>
      <FrameIcon className="size-3 flex-none text-ink-3" />
      <span className="truncate">{name ?? frame.name ?? t('runs.deletedFrame')}</span>
    </>
  )
  const shape = '-my-0.5 h-6 max-w-[min(40cqw,13rem)] min-w-0 gap-1.5 rounded-tag px-2 text-meta font-normal'
  if (!name)
    return (
      <span title={t('runs.frameGone')} data-run-frame-gone="" className={cn(shape, 'flex items-center text-ink-3')}>
        {label}
      </span>
    )
  return (
    <Button
      variant="bare"
      size="sm"
      data-run-frame-chip={frame.id}
      title={t('runs.goTo', { frame: name })}
      aria-label={t('runs.goTo', { frame: name })}
      className={cn(shape, 'shrink bg-well hover:bg-[color-mix(in_srgb,var(--well)_70%,var(--ink-3))]')}
      onClick={() => goToFrames([frame.id])}
    >
      {label}
    </Button>
  )
}

/** The model's own words: folded when long, its newest ones while it writes. */
function Words({ text, writing }: { text: string; writing: boolean }) {
  const t = useT()
  const [whole, setWhole] = useState(false)
  const long = text.length > FOLD_AT
  const shown = !long || whole ? text : writing ? `…${text.slice(-FOLD_AT)}` : text
  return (
    <>
      <span
        className={cn('break-words whitespace-pre-wrap', long && !whole && 'line-clamp-4', writing && 'text-ink')}
        data-run-words=""
      >
        {shown.trimEnd()}
      </span>
      {long && !writing && (
        <Button
          variant="bare"
          size="inline"
          aria-expanded={whole}
          className="self-start text-meta font-normal text-ink-3 hover:text-ink"
          onClick={() => setWhole((v) => !v)}
        >
          {t(whole ? 'runs.showLess' : 'runs.showMore')}
        </Button>
      )}
    </>
  )
}

const Line = memo(
  function Line({ line, names, writing }: { line: RunLine; names: FrameNames; writing: boolean }) {
    const t = useT()
    return (
      <li
        data-run-line={line.icon}
        className={cn(
          'relative flex min-h-8 flex-none items-start gap-2 py-1.5 text-body/5 [contain-intrinsic-size:auto_32px] [content-visibility:auto]',
          /* the thread between the marks */
          'before:absolute before:top-0 before:left-[calc(4rem+7px)] before:h-1 before:w-px before:bg-line first:before:hidden',
          'after:absolute after:top-[26px] after:bottom-0 after:left-[calc(4rem+7px)] after:w-px after:bg-line last:after:hidden',
        )}
      >
        <time
          dateTime={new Date(line.at).toISOString()}
          title={fullDate(line.at)}
          className="w-14 flex-none text-meta/5 text-ink-3 tabular-nums"
        >
          {secondWords(line.at)}
        </time>
        <span aria-hidden className="grid h-5 w-4 flex-none place-items-center">
          <LineIcon line={line} />
        </span>
        {/* the figure and the frame go under the words where the panel is too narrow for both */}
        <span className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2 gap-y-1">
          <span className="flex min-w-0 flex-1 basis-32 flex-col">
            {line.icon === 'say' ? (
              <Words text={line.text} writing={writing} />
            ) : (
              <span
                className={cn(
                  'min-w-0 break-words text-ink-2',
                  (line.live || line.mark || line.icon === 'step') && 'text-ink',
                )}
              >
                {line.text}
                {line.live && <span className="sr-only"> · {t('runs.stepLive')}</span>}
              </span>
            )}
            {line.detail && (
              <span title={line.detail} className="line-clamp-3 min-w-0 text-meta break-words text-ink-3">
                {line.detail}
              </span>
            )}
          </span>
          {(line.note || line.tokens || line.frame) && (
            <span className="flex max-w-full min-w-0 items-start gap-2">
              {(line.note || line.tokens) && (
                <span className="flex-none text-meta/5 text-ink-3 tabular-nums">
                  {line.note}
                  {!line.note && <span className="hidden @min-[460px]:inline">{line.tokens}</span>}
                </span>
              )}
              {line.frame && <FrameChip frame={line.frame} names={names} />}
            </span>
          )}
        </span>
      </li>
    )
  },
  (a, b) => a.names === b.names && a.writing === b.writing && sameLine(a.line, b.line),
)

/** Lines are derived anew on each event; most say what they said. */
function sameLine(a: RunLine, b: RunLine): boolean {
  return (
    a.key === b.key &&
    a.text === b.text &&
    a.icon === b.icon &&
    a.detail === b.detail &&
    a.note === b.note &&
    a.tokens === b.tokens &&
    a.live === b.live &&
    a.failed === b.failed &&
    a.frame?.id === b.frame?.id &&
    a.frame?.name === b.frame?.name
  )
}

/** The run's timeline, a line per event in a person's words. */
export function RunEvents({
  lines,
  names,
  writing,
}: {
  lines: readonly RunLine[]
  names: FrameNames
  /** the run works: its last words are still coming */
  writing: boolean
}) {
  const t = useT()
  return (
    <ol aria-label={t('runs.timeline')} className="m-0 flex list-none flex-col p-0">
      {lines.map((line, i) => (
        <Line
          key={line.key}
          line={line}
          names={names}
          writing={writing && i === lines.length - 1 && line.icon === 'say'}
        />
      ))}
    </ol>
  )
}
