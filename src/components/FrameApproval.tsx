import { Fragment, useState } from 'react'
import type { Frame } from '../../shared/types'
import {
  CHANGES_REQUESTED_ID,
  DEFAULT_FRAME_STATUSES,
  FRAME_STATUS_CATEGORIES,
  frameStatusOf,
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
import { Button } from './ui/button'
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
import { ChevronDownIcon, ClockIcon } from './ui/icons'
import { StatusShape, type StatusShapeKind } from './ui/status-shape'
import { Tooltip } from './ui/tooltip'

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

/* a status given this year needs no year */
function dayOf(at: number): string {
  const date = new Date(at)
  const thisYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString(getLocale(), {
    month: 'short',
    day: 'numeric',
    ...(thisYear ? {} : { year: 'numeric' }),
  })
}

/** Who gave the frame its status (and through which agent), and when: "Approved
 *  by Inès on Dec 12"; for a sign-off that an edit reopened, who had approved it. */
function statusLine(t: Translate, approval: NonNullable<Frame['approval']>, status: FrameStatus): string {
  const name = approval.approvedVia
    ? t('stage.approverVia', { name: approval.approvedBy, agent: approval.approvedVia })
    : approval.approvedBy
  const vars = { name, date: dayOf(approval.approvedAt) }
  if (isReopened(approval)) return t('stage.approvedChangedSince', vars)
  const label = statusName(t, status)
  return label === t('stage.statusNameApproved')
    ? t('stage.approvedByOn', vars)
    : t('stage.statusSetByOn', { ...vars, status: label })
}

interface StatusLook {
  kind: StatusShapeKind
  color: string
}

/* The shape of the statuses every workspace starts with, and their colour until
   the workspace gives them another one. */
const DEFAULT_LOOK = new Map<string, StatusLook>([
  ['draft', { kind: 'ring', color: 'var(--ink-3)' }],
  [CHANGES_REQUESTED_ID, { kind: 'disc', color: 'var(--fix)' }],
  ['review', { kind: 'half', color: 'var(--ink)' }],
  ['approved', { kind: 'tick', color: 'var(--ink)' }],
  ['done', { kind: 'square', color: 'var(--ink)' }],
])

const CATEGORY_SHAPE: Record<FrameStatusCategory, StatusShapeKind> = {
  draft: 'ring',
  review: 'half',
  approved: 'tick',
  done: 'square',
}

/** What a status is drawn with. The five default ones keep their shape under
 *  another name or another colour; one that a workspace made has the shape of
 *  its category, in the colour it was given. */
export function statusLook(status: FrameStatus): StatusLook {
  const preset = DEFAULT_FRAME_STATUSES.find((d) => d.id === status.id && d.category === status.category)
  const look = preset && DEFAULT_LOOK.get(preset.id)
  if (!look) return { kind: CATEGORY_SHAPE[status.category], color: status.color }
  return preset.color === status.color ? look : { ...look, color: status.color }
}

/** The mark of a status: its shape, or a clock once an edit reopened a sign-off. */
function StatusMark({ status, reopened = false }: { status: FrameStatus; reopened?: boolean }) {
  if (reopened) return <ClockIcon className="size-3 flex-none text-ink" aria-hidden data-look-again="" />
  return <StatusShape {...statusLook(status)} data-status-shape={status.id} />
}

/** Where a frame stands, at the end of its title line and of its row in Layers:
 *  the shape of its status, with the words under the pointer. A frame changed
 *  after its approval has a clock, and "Look again" beside it with `words`. */
export function FrameStatusMark({
  frame,
  words = false,
  ...props
}: { frame: Frame; words?: boolean } & Omit<React.ComponentProps<'span'>, 'children'>) {
  const t = useT()
  const statuses = useFrameStatuses()
  const { approval } = frame
  const status = frameStatusOf(approval, statuses)
  const reopened = isReopened(approval)
  const label = reopened ? t('stage.lookAgain') : statusName(t, status)
  const written = reopened && words
  return (
    <Tooltip label={approval ? statusLine(t, approval, status) : label} side="bottom" align="end">
      <span
        data-status={status.id}
        role={written ? undefined : 'img'}
        aria-label={written ? undefined : label}
        className="flex flex-none items-center gap-1.5 text-caption text-ink"
        {...props}
      >
        <StatusMark status={status} reopened={reopened} />
        {written && label}
      </span>
    </Tooltip>
  )
}

/** The frame's status in the Inspector: a chip with the status's
 *  shape, whose menu holds every status of the canvas by category, who set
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
  const name = reopened ? t('stage.lookAgain') : statusName(t, current)
  const setBy = frame.approval ? statusLine(t, frame.approval, current) : undefined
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
            <StatusMark status={current} reopened={reopened} />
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
                  <StatusMark status={status} />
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
