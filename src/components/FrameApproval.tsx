import { useState } from 'react'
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

/** A status's colour, the one place a workspace's own colour is drawn. */
function StatusDot({ status }: { status: FrameStatus }) {
  return <Dot size="md" style={{ color: status.color }} data-status-dot={status.id} />
}

/** The frame's status as the dot before its name on the canvas: the status's
 *  colour, or the agent's life with a glow while one is drafting it. */
export function FrameStatusDot({ frame, drafting = false }: { frame: Frame; drafting?: boolean }) {
  const statuses = useFrameStatuses()
  const status = frameStatusOf(frame.approval, statuses)
  if (drafting)
    return <Dot size="sm" className="bg-life shadow-[0_0_8px_var(--life)]" data-status-dot="drafting" aria-hidden />
  return <Dot size="sm" style={{ color: status.color }} data-status-dot={status.id} aria-hidden />
}

/** The frame's status as a tag, shown once it has left the first draft status. */
export function FrameApprovalBadge({ frame, compact = false }: { frame: Frame; compact?: boolean }) {
  const t = useT()
  const statuses = useFrameStatuses()
  const approval = frame.approval
  if (!approval) return null
  const status = frameStatusOf(approval, statuses)
  const reopened = isReopened(approval)
  const signedOff = isSignOff(status.category)
  const label = reopened ? t('stage.needsReview') : statusName(t, status)
  return (
    <Badge
      tone={reopened ? 'banned' : signedOff ? 'success' : 'outline'}
      className="shrink-0"
      title={`${label} · ${statusLine(t, approval)}`}
      aria-label={label}
      data-status={status.id}
    >
      {reopened ? (
        <ClockIcon className="size-3" aria-hidden />
      ) : signedOff ? (
        <CheckIcon className="size-3" aria-hidden />
      ) : (
        <StatusDot status={status} />
      )}
      {!compact && label}
    </Badge>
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
        <SelectTrigger size="sm" className="min-w-0 max-w-48" aria-label={t('stage.status')} aria-busy={saving}>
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
