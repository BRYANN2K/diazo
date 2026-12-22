import { useState, type CSSProperties } from 'react'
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
import { setFramesApproval, setFramesStatus, useFrameStatuses } from '../lib/frameApproval'
import { useStore } from '../lib/store'
import { getLocale, useT, type PlainMessageKey, type Translate } from '../lib/i18n'
import { useFrameSaves } from '../lib/frameSaves'
import { cn } from '@/lib/utils'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dot } from './ui/dot'
import { CheckIcon, ClockIcon } from './ui/icons'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './ui/select'
import { Switch } from './ui/switch'
import { Tooltip } from './ui/tooltip'

const CATEGORY_LABEL: Record<FrameStatusCategory, PlainMessageKey> = {
  draft: 'stage.statusCategoryDraft',
  review: 'stage.statusCategoryReview',
  approved: 'stage.statusCategoryApproved',
  done: 'stage.statusCategoryDone',
}

const CATEGORY_HINT: Record<FrameStatusCategory, PlainMessageKey> = {
  draft: 'stage.statusHintDraft',
  review: 'stage.statusHintReview',
  approved: 'stage.approvalReady',
  done: 'stage.statusHintDone',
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

/* The default statuses speak in the theme's own marks, so "Changes requested"
   is the red of a fix and "Approved" the green of a keep, in both themes. */
const DEFAULT_MARK = new Map<string, { color: string; ink: string }>([
  ['draft', { color: 'var(--ink-3)', ink: 'var(--ink-2)' }],
  ['changes', { color: 'var(--fix)', ink: 'var(--danger)' }],
  ['review', { color: 'var(--warn)', ink: 'var(--caution-ink)' }],
  ['approved', { color: 'var(--keep)', ink: 'var(--ok)' }],
  ['done', { color: 'var(--signal)', ink: 'var(--action-ink)' }],
])

/** The colour a status is drawn in, and the one its name is written in on a
 *  tint of it. A colour a workspace picked is drawn as it is, its name in ink:
 *  nothing says that colour can carry text. */
function statusMark(status: FrameStatus): { color: string; ink: string } {
  const isDefault = DEFAULT_FRAME_STATUSES.some((d) => d.id === status.id && d.color === status.color)
  return (isDefault && DEFAULT_MARK.get(status.id)) || { color: status.color, ink: 'var(--ink)' }
}

/* the tint both the name's tag and the Inspector's picker sit on */
const statusTint =
  'bg-[color-mix(in_srgb,var(--status)_13%,transparent)] text-(--status-ink) shadow-none [--status-ink:var(--ink)]'

function statusVars(status: FrameStatus): CSSProperties {
  const mark = statusMark(status)
  return { '--status': mark.color, '--status-ink': mark.ink } as CSSProperties
}

/** A status's colour, the one place a workspace's own colour is drawn. */
function StatusDot({ status }: { status: FrameStatus }) {
  return <Dot size="md" style={{ color: statusMark(status).color }} data-status-dot={status.id} />
}

/** The frame's status as the dot before its name on the canvas: the status's
 *  colour, or the agent's life with a glow while one is drafting it. */
export function FrameStatusDot({ frame, drafting = false }: { frame: Frame; drafting?: boolean }) {
  const statuses = useFrameStatuses()
  const status = frameStatusOf(frame.approval, statuses)
  if (drafting)
    return <Dot size="sm" className="bg-life shadow-[0_0_8px_var(--life)]" data-status-dot="drafting" aria-hidden />
  return <Dot size="sm" style={{ color: statusMark(status).color }} data-status-dot={status.id} aria-hidden />
}

/** The frame's status as a tag after its name, shown once it has left the
 *  first draft status: the name on a tint of its colour. The dot is already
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
      tone={reopened ? 'accent' : 'default'}
      className={cn('shrink-0', !reopened && statusTint)}
      style={reopened ? undefined : statusVars(status)}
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
 *  edit reopened a sign-off. */
export function FrameStatusMark({ frame }: { frame: Frame }) {
  const t = useT()
  const statuses = useFrameStatuses()
  const approval = frame.approval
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
      className="grid size-3 flex-none place-items-center"
    >
      {reopened ? (
        <ClockIcon className="size-3 text-danger" aria-hidden />
      ) : (
        <Dot size="sm" style={{ color: statusMark(status).color }} />
      )}
    </span>
  )
}

/** The Inspector's status picker: every status of the canvas, grouped by category. */
function FrameStatusPicker({ frame, awaitingChanges }: { frame: Frame; awaitingChanges: boolean }) {
  const t = useT()
  const statuses = useFrameStatuses()
  const [saving, setSaving] = useState(false)
  const current = frameStatusOf(frame.approval, statuses)
  async function pick(id: string) {
    const status = statuses.find((s) => s.id === id)
    if (!status || status.id === current.id) return
    setSaving(true)
    try {
      await setFramesStatus([frame], status)
    } finally {
      setSaving(false)
    }
  }
  const groups = FRAME_STATUS_CATEGORIES.map((category) => ({
    category,
    items: statuses.filter((s) => s.category === category),
  })).filter((g) => g.items.length)
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-label text-ink-faint">{t('stage.status')}</span>
      <Select value={current.id} onValueChange={(id) => void pick(id)} disabled={saving}>
        <SelectTrigger
          size="sm"
          className={cn(
            'min-w-0 max-w-48 hover:bg-[color-mix(in_srgb,var(--status)_20%,transparent)] [&>svg]:text-current',
            statusTint,
          )}
          style={statusVars(current)}
          aria-label={t('stage.status')}
          aria-busy={saving}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {groups.map((group, index) => (
            <SelectGroup key={group.category}>
              {index > 0 && <SelectSeparator />}
              <div className="px-2.5 pt-1.5 pb-1 text-caption text-ink-faint">{t(CATEGORY_LABEL[group.category])}</div>
              {group.items.map((status) => (
                <SelectItem
                  key={status.id}
                  value={status.id}
                  disabled={isSignOff(status.category) && awaitingChanges && status.id !== current.id}
                >
                  <span className="flex items-center gap-2">
                    <StatusDot status={status} />
                    {statusName(t, status)}
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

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
  const ready = isApproved(frame.approval)
  const reopened = isReopened(frame.approval)
  const category = frameStatusOf(frame.approval, statuses).category
  async function save(status: 'ready_for_dev' | 'draft') {
    setSaving(true)
    try {
      await setFramesApproval([frame], status)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <FrameStatusPicker frame={frame} awaitingChanges={awaitingChanges} />
      <Tooltip label={frame.approval ? statusLine(t, frame.approval) : undefined} side="left">
        <label className="flex h-5 cursor-pointer items-center justify-between gap-2 text-label text-ink-faint">
          {t('stage.markAsApproved')}
          <Switch
            size="sm"
            className="data-[state=checked]:bg-success"
            aria-label={t('stage.markAsApproved')}
            aria-busy={saving}
            checked={ready}
            disabled={saving || (!ready && awaitingChanges)}
            onCheckedChange={(checked) => void save(checked ? 'ready_for_dev' : 'draft')}
          />
        </label>
      </Tooltip>
      {reopened && (
        <div>
          <FrameApprovalBadge frame={frame} />
        </div>
      )}
      <p className="text-caption text-ink-faint">
        {reopened
          ? t('stage.approvalChanged')
          : frame.approval
            ? t(CATEGORY_HINT[category])
            : t('stage.approvalPrompt')}
      </p>
      {saving && (
        <p role="status" className="text-caption text-ink-faint">
          {t('stage.saving')}
        </p>
      )}
      {!ready && awaitingChanges && <p className="text-caption text-ink-faint">{t('stage.approvalWait')}</p>}
      {reopened && (
        <Button
          size="inline"
          variant="bare"
          className="self-start"
          disabled={saving}
          onClick={() => void save('draft')}
        >
          {t('stage.moveToDraft')}
        </Button>
      )}
    </div>
  )
}
