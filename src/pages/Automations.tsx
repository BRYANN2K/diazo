import { useEffect, useState } from 'react'
import type { CanvasMeta } from '../../shared/types'
import { roleById, roleHandle } from '../../shared/agents'
import {
  AUTOMATION_EXAMPLES,
  incompleteReason,
  type Automation,
  type AutomationExample,
  type Step,
} from '../../shared/automations'
import { api } from '../lib/api'
import { navigate } from '../App'
import { posthog } from '../lib/posthog'
import { AppRail, railLayout } from '../components/AppRail'
import {
  ClockTile,
  MetaTile,
  PullMark,
  RunDot,
  StepChain,
  exampleBlurb,
  exampleName,
  formatRunTime,
  otherZone,
  scheduleText,
} from '../components/AutomateShell'
import { FrameThumb } from '../components/FramePreview'
import { RoleMark } from '../components/RoleMark'
import { Button } from '../components/ui/button'
import { EmptyState } from '../components/ui/empty-state'
import { IconButton } from '../components/ui/icon-button'
import { GridIcon, PlusIcon } from '../components/ui/icons'
import { Pressable } from '../components/ui/pressable'
import { Skeleton } from '../components/ui/skeleton'
import { Switch } from '../components/ui/switch'
import { Toast } from '../components/ui/toast'
import { ConfirmDialog } from '../components/ui/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import { MoreHorizontalIcon, TrashIcon } from '../components/ui/icons'
import { DashLayout, DashMain } from '../components/ui/dash'
import { PageBody, PageHeader } from '../components/ui/page'
import { cn } from '@/lib/utils'
import { useT, type Translate } from '@/lib/i18n'

/** The browser's zone — what "Monday 09:00" means to the person setting it up. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** "every Monday 09:00" — the schedule as the list rows say it */
function everyLine(t: Translate, a: Automation): string {
  if (a.trigger.type === 'approval') return t('automations.whenApprovedLower')
  return scheduleText(t, a.schedule, true)
}

/**
 * Automations overview. Every automation the user owns as one row — on/off,
 * what it does, where, when it last ran and when it runs next. With nothing
 * set up yet the page leads with examples, since a blank list says nothing
 * about what the feature is for.
 */
export function Automations() {
  const t = useT()
  const [items, setItems] = useState<Automation[] | null>(null)
  const [canvases, setCanvases] = useState<CanvasMeta[]>([])
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState<Automation | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    api.listAutomations().then(setItems).catch(console.error)
    api.listCanvases().then(setCanvases).catch(console.error)
  }, [])

  function showToast(message: string) {
    setToast(message)
    window.setTimeout(() => setToast(null), 2400)
  }

  async function create(example?: AutomationExample) {
    if (busy) return
    setBusy(true)
    try {
      const tz = localTimeZone()
      const created = example
        ? await api.createAutomation({
            name: example.name,
            trigger: example.trigger === 'approval' ? { type: 'approval', canvasId: '' } : { type: 'schedule' },
            schedule: { ...example.schedule, tz },
            steps: example.steps.map((s, i) => ({ ...s, id: `s${i + 1}`, canvasId: '' }) as Step),
          })
        : await api.createAutomation({
            name: 'Untitled automation',
            schedule: { kind: 'weekly', weekday: 1, hour: 9, minute: 0, tz },
            steps: [],
          })
      posthog.capture('automation_created', { example: example?.id ?? null })
      navigate(`/automations/${created.id}`)
    } catch (error) {
      console.error(error)
      showToast(t('automations.createFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function toggle(a: Automation, enabled: boolean) {
    setItems((list) => list?.map((x) => (x.id === a.id ? { ...x, enabled } : x)) ?? null)
    try {
      const saved = await api.updateAutomation(a.id, { enabled })
      setItems((list) => list?.map((x) => (x.id === a.id ? saved : x)) ?? null)
    } catch (error) {
      console.error(error)
      setItems((list) => list?.map((x) => (x.id === a.id ? a : x)) ?? null)
      showToast(t('automations.saveFailed'))
    }
  }

  async function destroy(a: Automation) {
    try {
      await api.deleteAutomation(a.id)
      posthog.capture('automation_deleted')
      setItems((list) => list?.filter((x) => x.id !== a.id) ?? null)
    } catch (error) {
      console.error(error)
      showToast(t('automations.deleteFailed'))
    }
  }

  const canvasById = (id: string) => canvases.find((c) => c.id === id)
  const empty = items !== null && items.length === 0

  return (
    <DashLayout className={railLayout}>
      <AppRail active="automations" canvases={canvases} />
      <DashMain className="overflow-y-auto">
        <PageHeader
          title={t('rail.automations')}
          actions={
            <Button variant="action" size="lg" className="gap-2 pl-3" disabled={busy} onClick={() => create()}>
              <PlusIcon size={16} /> {t('automations.newAutomation')}
            </Button>
          }
        />

        <PageBody className="pt-3">
          {items === null ? (
            <div className="flex flex-col gap-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} index={i} shape="row" />
              ))}
            </div>
          ) : empty ? (
            <>
              <EmptyState
                variant="dashed"
                illustration={
                  <>
                    <ClockTile size={36} />
                    <span className="h-px w-[22px] bg-line" aria-hidden />
                    <MetaTile size={36} className="shadow-ring" />
                    <span className="h-px w-[22px] bg-line" aria-hidden />
                    <span className="grid size-9 place-items-center rounded-control bg-fill-2 text-ink">
                      <GridIcon />
                    </span>
                  </>
                }
                title={t('automations.emptyTitle')}
                description={t('automations.emptyDescription')}
                action={
                  <Button variant="clear" size="lg" disabled={busy} onClick={() => create()}>
                    {t('automations.newAutomationPlus')}
                  </Button>
                }
              />
              <Examples onUse={create} busy={busy} />
            </>
          ) : (
            <div>
              <div className="hidden grid-cols-[52px_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_36px] items-center gap-3 pb-2.5 text-caption text-ink-3 md:grid">
                <span />
                <span>{t('automations.columnAutomation')}</span>
                <span>{t('automations.columnCanvas')}</span>
                <span>{t('automations.columnLastRun')}</span>
                <span>{t('automations.columnNextRun')}</span>
                <span />
              </div>
              {items.map((a) => {
                const first = a.steps[0]
                const agent = first?.type === 'agent' && first.roles.length === 1 ? roleById(first.roles[0]) : undefined
                const canvasIds = [...new Set(a.steps.map((s) => s.canvasId).filter(Boolean))]
                const canvas = canvasIds[0] ? canvasById(canvasIds[0]) : undefined
                const zone = a.trigger.type === 'schedule' ? otherZone(a.schedule.tz) : undefined
                return (
                  /* the rule is on the outer box, so it stays straight under the
                     rounded fill of the row */
                  <div key={a.id} className="border-t border-line-soft py-0.5">
                    <div
                      className="-mx-2.5 grid min-h-[52px] cursor-pointer grid-cols-[52px_minmax(0,1fr)_36px] items-center gap-3 rounded-row px-2.5 py-2 transition-colors duration-fast hover:bg-well hover:duration-instant md:grid-cols-[52px_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_36px]"
                      onClick={() => navigate(`/automations/${a.id}`)}
                    >
                      {/* a click anywhere on the row opens the automation, and its name is
                        the keyboard's way in; flipping the switch must not open it */}
                      <Switch
                        checked={a.enabled}
                        onCheckedChange={(on) => toggle(a, on)}
                        aria-label={t('automations.toggleNamed', { name: a.name })}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      />
                      <div className="flex min-w-0 items-center gap-2.5">
                        {first?.type === 'pull' ? (
                          <MetaTile size={24} className="shadow-ring" />
                        ) : first?.type === 'slack' || first?.type === 'linear' ? (
                          <PullMark provider={first.type} size={24} />
                        ) : first?.type === 'agent' ? (
                          <span className="grid size-6 flex-none place-items-center rounded-tag bg-fill-2">
                            <RoleMark role={roleById(first.roles[0])} size={14} />
                          </span>
                        ) : (
                          <ClockTile size={24} />
                        )}
                        <span className="min-w-0 truncate text-body text-ink-3">
                          <Pressable
                            layout="inline"
                            focus="ring"
                            className="inline font-medium text-ink"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate(`/automations/${a.id}`)
                            }}
                          >
                            {a.name}
                          </Pressable>
                          {agent && <> · @{roleHandle(agent)}</>}
                          {zone ? (
                            /* a line of its own, which wraps: an hour without its zone would mislead */
                            <span className="block text-caption whitespace-normal">
                              {t('automations.scheduleInZone', { when: scheduleText(t, a.schedule), zone })}
                            </span>
                          ) : (
                            <> · {everyLine(t, a)}</>
                          )}
                        </span>
                      </div>
                      <span className="hidden min-w-0 items-center gap-2.5 text-body text-ink-2 md:flex">
                        {canvasIds.length ? (
                          <>
                            <FrameThumb size="xs" frameId={canvas?.previewFrameId} />
                            <span className="truncate">
                              {canvas?.name ?? t('automations.canvasFallback')}
                              {canvasIds.length > 1 ? ` +${canvasIds.length - 1}` : ''}
                            </span>
                          </>
                        ) : (
                          <span className="text-ink-3">{t('automations.pickCanvas')}</span>
                        )}
                      </span>
                      <span className="hidden min-w-0 items-center gap-2 text-body text-ink-2 md:flex">
                        {a.lastRun ? (
                          <>
                            <RunDot status={a.lastRun.status} />
                            <span className="truncate">
                              {a.lastRun.status === 'running'
                                ? t('automations.running')
                                : a.lastRun.status === 'failed'
                                  ? t('automations.failed')
                                  : formatRunTime(a.lastRun.startedAt)}
                              {a.lastRun.status === 'ok' && a.lastRun.summary ? ` · ${a.lastRun.summary}` : ''}
                            </span>
                            {a.lastRun.status === 'failed' && (
                              <b
                                className="font-medium text-danger"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  navigate(
                                    a.lastRun?.failure === 'reconnect' ? '/integrations' : `/automations/${a.id}`,
                                  )
                                }}
                              >
                                {a.lastRun.failure === 'reconnect' ? t('automations.reconnect') : t('automations.fix')}
                              </b>
                            )}
                          </>
                        ) : (
                          <span className="text-ink-3">{t('automations.never')}</span>
                        )}
                      </span>
                      <span className={cn('hidden text-body md:block', a.nextRunAt ? 'text-ink-2' : 'text-ink-3')}>
                        {a.nextRunAt
                          ? formatRunTime(a.nextRunAt, a.schedule.tz)
                          : !a.enabled
                            ? t('automations.paused')
                            : a.trigger.type === 'approval' && !incompleteReason(a.steps, a.trigger)
                              ? t('automations.onApproval')
                              : t('automations.finishSetup')}
                      </span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconButton
                            aria-label={t('automations.actionsFor', { name: a.name })}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreHorizontalIcon className="size-4" />
                          </IconButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent width="sm" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenuItem tone="danger" onSelect={() => setRemove(a)}>
                            <TrashIcon className="size-4" /> {t('common.delete')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </PageBody>
      </DashMain>
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(open) => !open && setRemove(null)}
        title={t('automations.deleteTitle', { name: remove?.name ?? t('automations.automationFallback') })}
        description={t('automations.deleteDescription')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={() => {
          if (remove) void destroy(remove)
          setRemove(null)
        }}
      />
      {toast && <Toast>{toast}</Toast>}
    </DashLayout>
  )
}

/** The example cards: a chain of marks, a name, one line, the schedule and
 *  "Use". The editor's empty slot shows the same set as compact rows. */
export function Examples({ onUse, busy }: { onUse: (example: AutomationExample) => void; busy?: boolean }) {
  const t = useT()
  return (
    <section className="mt-10">
      <h2 className="text-heading font-medium text-ink">{t('automations.startFromExample')}</h2>
      <div className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        {AUTOMATION_EXAMPLES.map((e) => (
          <div key={e.id} className="border-t border-line-soft py-0.5">
            <Pressable
              focus="ring"
              className="group -mx-2.5 flex w-[calc(100%+20px)] items-start gap-3.5 rounded-row px-2.5 py-3 transition-colors duration-fast hover:bg-well hover:duration-instant"
              onClick={() => !busy && onUse(e)}
            >
              <StepChain steps={e.steps} size={24} approval={e.trigger === 'approval'} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-body font-medium text-ink">{exampleName(t, e)}</span>
                <span className="text-body text-ink-2">{exampleBlurb(t, e)}</span>
                <span className="mt-1 text-caption text-ink-3">
                  {e.trigger === 'approval' ? t('automations.whenApproved') : scheduleText(t, e.schedule)}
                </span>
              </span>
              <span className="flex-none self-center text-body font-medium text-ink-2 group-hover:text-ink">
                {t('automations.use')}
              </span>
            </Pressable>
          </div>
        ))}
      </div>
    </section>
  )
}
