import { Fragment, useState } from 'react'
import type { Frame } from '../../shared/types'
import {
  DEFAULT_FRAME_STATUSES,
  FRAME_STATUS_CATEGORIES,
  frameStatusOf,
  isApproved,
  isReopened,
  isSignOff,
  type FrameStatus,
  type FrameStatusCategory,
} from '../../shared/frameStatuses'
import { setFramesStatus, useFrameStatuses } from '../lib/frameApproval'
import { useStore } from '../lib/store'
import { getLocale, useT, type PlainMessageKey, type Translate } from '../lib/i18n'
import { useFrameSaves } from '../lib/frameSaves'
import { cn } from '@/lib/utils'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dot } from './ui/dot'
import {
  DropdownMenu,
  DropdownMenuCaption,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { CheckIcon, ChevronDownIcon, ClockIcon } from './ui/icons'
import { Tooltip } from './ui/tooltip'
import { RowMark } from './ui/row-mark'

const CATEGORY_LABEL: Record<FrameStatusCategory, PlainMessageKey> = {
  draft: 'stage.statusCategoryDraft',
  review: 'stage.statusCategoryReview',
  approved: 'stage.statusCategoryApproved',
  done: 'stage.statusCategoryDone',
}

/* the default statuses read in the viewer's language; a workspace's own names as written */
const DEFAULT_NAME = new Map<string, PlainMessageKey>([
  ['draft', 'stage.statusNameDraft'],
  ['changes', 'stage.statusNameChanges'],
  ['review', 'stage.statusNameReview'],
  ['approved', 'stage.statusNameApproved'],
  ['done', 'stage.statusNameDone'],
])

function statusName(t: Translate, status: FrameStatus): string {
  const key = DEFAULT_NAME.get(status.id)
  const isDefault = DEFAULT_FRAME_STATUSES.some((d) => d.id === status.id && d.name === status.name)
  return key && isDefault ? t(key) : status.name
}

/** Who set the frame's status (and through which agent), and when; for a
 *  sign-off an edit reopened, who had approved it. */
function statusLine(t: Translate, approval: NonNullable<Frame['approval']>): string {
  const name = approval.approvedVia
    ? t('stage.approverVia', { name: approval.approvedBy, agent: approval.approvedVia })
    : approval.approvedBy
  const vars = { name, date: new Date(approval.approvedAt).toLocaleString(getLocale()) }
  if (isReopened(approval)) return t('stage.previouslyApprovedByOn', vars)
  return isApproved(approval) ? t('stage.approvedByOn', vars) : t('stage.statusSetByOn', vars)
}

/* The default statuses have a colour in each theme (--status-*) until DIA-91
   gives each one a shape. */
const DEFAULT_MARK = new Map<string, string>([
  ['draft', 'var(--status-draft)'],
  ['changes', 'var(--status-changes)'],
  ['review', 'var(--status-review)'],
  ['approved', 'var(--status-approved)'],
  ['done', 'var(--status-done)'],
])

/** The colour of a status's dot. Its name is written in ink. A colour a
 *  workspace picked is drawn as it is. */
function statusColor(status: FrameStatus): string {
  const isDefault = DEFAULT_FRAME_STATUSES.some((d) => d.id === status.id && d.color === status.color)
  return (isDefault && DEFAULT_MARK.get(status.id)) || status.color
}

/** A status's colour, the one place a workspace's own colour is drawn. */
function StatusDot({ status }: { status: FrameStatus }) {
  return <Dot size="md" style={{ color: statusColor(status) }} data-status-dot={status.id} />
}

/** The frame's status as the dot before its name on the canvas: the status's
 *  colour, or the agent's life while one is drafting it. */
export function FrameStatusDot({ frame, drafting = false }: { frame: Frame; drafting?: boolean }) {
  const statuses = useFrameStatuses()
  const status = frameStatusOf(frame.approval, statuses)
  if (drafting) return <RowMark who="agent" data-status-dot="drafting" />
  return <Dot size="sm" style={{ color: statusColor(status) }} data-status-dot={status.id} aria-hidden />
}

/** The frame's status as a tag after its name, shown once it has left the
 *  first draft status: the name in ink on a fill. The dot is already
 *  before the frame's name (FrameStatusDot), so the tag does not repeat it. */
export function FrameApprovalBadge({ frame }: { frame: Frame }) {
  const t = useT()
  const statuses = useFrameStatuses()
  const approval = frame.approval
  if (!approval) return null
  const status = frameStatusOf(approval, statuses)
  const reopened = isReopened(approval)
  const label = reopened ? t('stage.needsReview') : statusName(t, status)
  return (
    <Badge
      className="shrink-0 text-ink"
      title={`${label} · ${statusLine(t, approval)}`}
      aria-label={label}
      data-status={status.id}
    >
      {reopened ? (
        <ClockIcon className="size-3" aria-hidden />
      ) : isSignOff(status.category) ? (
        <CheckIcon className="size-3" aria-hidden />
      ) : null}
      {label}
    </Badge>
  )
}

/** The frame's status at the end of its layer row: a dot, or a clock once an
 *  edit reopened a sign-off. While an agent works on the frame, `agent` is its
 *  name and the dot is the agent's life. */
export function FrameStatusMark({ frame, agent }: { frame: Frame; agent?: string }) {
  const t = useT()
  const statuses = useFrameStatuses()
  const approval = frame.approval
  if (agent)
    return (
      <span
        role="img"
        aria-label={t('panels.layersDesigning')}
        title={`${agent} · ${t('panels.layersDesigning')}`}
        data-status="drafting"
        className="grid size-3 flex-none items-center justify-items-end"
      >
        <RowMark who="agent" />
      </span>
    )
  if (!approval) return null
  const status = frameStatusOf(approval, statuses)
  const reopened = isReopened(approval)
  const label = reopened ? t('stage.needsReview') : statusName(t, status)
  return (
    <span
      role="img"
      aria-label={label}
      title={`${label} · ${statusLine(t, approval)}`}
      data-status={status.id}
      className="grid size-3 flex-none items-center justify-items-end"
    >
      {reopened ? (
        <ClockIcon className="size-3 text-ink" aria-hidden />
      ) : (
        <Dot size="sm" style={{ color: statusColor(status) }} />
      )}
    </span>
  )
}

/** The frame's status in the Inspector: a chip with the status's
 *  dot, whose menu holds every status of the canvas by category, who set
 *  this one, and why a sign-off has to wait. An edit that reopened a sign-off
 *  shows as its own state on the chip; any status then answers it, the review
 *  one it already sits in included. */
export function FrameApprovalControl({
  frame,
  hasUnsavedChanges = false,
}: {
  frame: Frame
  hasUnsavedChanges?: boolean
}) {
  const t = useT()
  const statuses = useFrameStatuses()
  const [saving, setSaving] = useState(false)
  const streaming = useStore((s) => !!s.streams[frame.id])
  const pendingSave = useFrameSaves((s) => !!s.pending[frame.id])
  const awaitingChanges = streaming || pendingSave || hasUnsavedChanges
  const current = frameStatusOf(frame.approval, statuses)
  const reopened = isReopened(frame.approval)
  const name = reopened ? t('stage.needsReview') : statusName(t, current)
  const setBy = frame.approval ? statusLine(t, frame.approval) : undefined
  const groups = FRAME_STATUS_CATEGORIES.map((category) => ({
    category,
    items: statuses.filter((s) => s.category === category),
  })).filter((g) => g.items.length)

  async function pick(status: FrameStatus) {
    if (status.id === current.id && !reopened) return
    setSaving(true)
    try {
      await setFramesStatus([frame], status)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DropdownMenu>
      <Tooltip label={setBy} side="bottom" align="start">
        <DropdownMenuTrigger asChild>
          <Button
            variant="bare"
            className={cn(
              'h-7 max-w-full min-w-0 gap-1.5 rounded-row px-2.5 font-normal max-md:h-10',
              'bg-fill-2 text-ink hover:bg-fill-3',
            )}
            disabled={saving}
            aria-busy={saving}
            aria-label={`${t('stage.status')}: ${name}`}
            data-frame-status={current.id}
          >
            {reopened ? (
              <ClockIcon className="size-3" aria-hidden />
            ) : (
              <Dot size="sm" style={{ color: statusColor(current) }} />
            )}
            <span className="min-w-0 truncate">{name}</span>
            <ChevronDownIcon className="size-3" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        width="lg"
        /* the canvas listens on window: a letter that finds a row in the menu
           must not pick a tool as well, nor Esc drop the selection */
        onKeyDown={(e) => e.stopPropagation()}
        onEscapeKeyDown={(e) => e.stopPropagation()}
      >
        <DropdownMenuRadioGroup value={reopened ? '' : current.id}>
          {groups.map((group, index) => (
            <Fragment key={group.category}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuCaption>{t(CATEGORY_LABEL[group.category])}</DropdownMenuCaption>
              {group.items.map((status) => (
                <DropdownMenuRadioItem
                  key={status.id}
                  value={status.id}
                  disabled={isSignOff(status.category) && awaitingChanges && status.id !== current.id}
                  onSelect={() => void pick(status)}
                >
                  <StatusDot status={status} />
                  <span className="min-w-0 truncate">{statusName(t, status)}</span>
                </DropdownMenuRadioItem>
              ))}
            </Fragment>
          ))}
        </DropdownMenuRadioGroup>
        {(setBy || awaitingChanges) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="px-2.5 pt-1 pb-1.5 text-caption text-balance text-ink-3">
              {setBy && <p>{setBy}</p>}
              {awaitingChanges && <p>{t('stage.approvalWait')}</p>}
            </DropdownMenuLabel>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
