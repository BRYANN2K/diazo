import { useState } from 'react'
import { posthog } from '../lib/posthog'
import { effortLabel, effortSteps } from '../lib/effortLabels'
import { loadRunners, useAgentRunners, useRunnerPick } from '../lib/runnerPick'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { knownModelName, resolveRunnerPick, type AgentRunner } from '../../shared/agentRunner'
import { toRunEffort, type RunEffort } from '../../shared/runs'
import { useT } from '@/lib/i18n'
import { DuelDialog } from './DuelDialog'
import { DiazoAgentMark } from './Logo'
import { CompareRow, MenuRule, modelName, ModelMenu } from './ModelMenu'
import { AlertIcon, ModelIcon } from './ui/icons'
import { Pressable } from './ui/pressable'
import { Skeleton } from './ui/skeleton'
import { StepSlider } from './ui/step-slider'

/**
 * Where the next task goes and how hard it thinks, as one chip beside the
 * composer's send button: "Sonnet 5.5 · Medium". Its menu (`ModelMenu`) holds
 * the person's favourites, every connection they have, the effort of the model
 * picked and, on a canvas, the way into a duel.
 *
 * The pick rides on the card and follows the person (src/lib/runnerPick.ts);
 * comments, @mentions and automations keep running on the Settings default.
 * The effort shown is the notch the picked model really runs at, which is what
 * the card carries.
 */
export function ModelPicker({
  disabled = false,
  compare = true,
  brief = '',
  onDuelStarted,
}: {
  disabled?: boolean
  /** offer the duel; it needs a canvas the person may edit, so it shows only there */
  compare?: boolean
  /** what the duel's brief starts from: the composer's draft */
  brief?: string
  onDuelStarted?: () => void
}) {
  const t = useT()
  const answer = useAgentRunners()
  const { stored, failed, problem, setPick, toggleFavorite } = useRunnerPick()
  const canvasId = useStore((s) => (compare && canEditOpenCanvas(s) ? s.canvas?.id : undefined))
  const [duelOn, setDuelOn] = useState<string>()
  const resolved = resolveRunnerPick(answer, stored)
  const steps = effortSteps(resolved?.notches ?? [], t)

  function choose(runner: AgentRunner, model: string) {
    /* the effort the person chose goes along, whatever this model makes of it:
       the next one may take it again */
    const effort = toRunEffort(stored?.effort)
    setPick({ provider: runner.provider, model, ...(effort ? { effort } : {}) })
    posthog.capture('agent_runner_picked', { provider: runner.provider, model, via: 'composer' })
  }

  function chooseEffort(effort: RunEffort) {
    if (!resolved) return
    setPick({ ...resolved.pick, effort })
    posthog.capture('agent_effort_changed', { effort, provider: resolved.runner.provider, via: 'composer' })
  }

  /* before the server answers, this browser's copy of the pick is what a card
     would carry, so the chip reads it */
  const early = !answer && !failed ? stored : null
  const model = resolved
    ? modelName(resolved.runner, resolved.pick.model ?? '')
    : early?.model
      ? knownModelName(early.provider, early.model)
      : ''
  const effortId = resolved ? resolved.pick.effort : model ? toRunEffort(early?.effort) : undefined
  const effort = effortId && effortLabel(effortId, undefined, t)
  const label = model
    ? effort
      ? t('modelMenu.chipEffort', { model, effort })
      : t('modelMenu.chip', { model })
    : answer
      ? t('modelMenu.chip', { model: 'Diazo Agent' })
      : failed
        ? t('modelMenu.loadFailed')
        : t('modelMenu.loading')

  return (
    <>
      <ModelMenu
        runners={answer?.runners ?? null}
        failed={failed}
        onRetry={() => void loadRunners()}
        value={resolved?.pick}
        onModel={choose}
        favorites={{ list: answer?.favorites, toggle: toggleFavorite }}
        problem={problem}
        trigger={
          /* the chip gives way in a narrow foot: the model's name truncates
             down to a letter, the effort and the send button keep their size */
          <Pressable
            layout="inline"
            focus="none"
            data-model-chip=""
            disabled={disabled || (!answer && !failed)}
            aria-label={label}
            title={
              problem === 'pick'
                ? t('modelMenu.pickFailed')
                : model
                  ? [model, effort].filter(Boolean).join(' · ')
                  : label
            }
            className="h-7 min-w-[52px] flex-initial gap-1.5 rounded-pill bg-well px-2.5 text-body text-ink-2 transition-colors duration-fast hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-signal disabled:pointer-events-none disabled:opacity-60 data-[state=open]:text-ink pointer-coarse:h-9"
          >
            {problem === 'pick' || failed ? (
              <AlertIcon size={13} className="flex-none text-danger" />
            ) : model || !answer ? (
              <ModelIcon size={13} className="flex-none text-ink-3" />
            ) : (
              /* no connection behind it: the Diazo Agent's own face */
              <DiazoAgentMark size={13} className="block flex-none" />
            )}
            {model || answer || failed ? (
              <span className="flex min-w-0 whitespace-pre">
                <span className="truncate">{model || (answer ? 'Diazo Agent' : t('modelMenu.unread'))}</span>
                {effort && <span className="flex-none">{` · ${effort}`}</span>}
              </span>
            ) : (
              <Skeleton className="h-2.5 w-28" />
            )}
          </Pressable>
        }
        footer={(close) => (
          <>
            <MenuRule />
            <div data-row="" className="px-2.5 pb-1">
              <StepSlider
                variant="rail"
                label={t('modelMenu.effort')}
                steps={steps}
                value={resolved?.pick.effort}
                onValueChange={(id) => {
                  const notch = toRunEffort(id)
                  if (notch) chooseEffort(notch)
                }}
                ends={[t('modelMenu.faster'), t('modelMenu.smarter')]}
                note={
                  steps.length === 0
                    ? t('modelMenu.noEffort', { model })
                    : steps.length === 1 && effort
                      ? t('modelMenu.oneEffort', { model, effort })
                      : undefined
                }
              />
            </div>
            {canvasId && (
              <>
                <MenuRule />
                <CompareRow
                  onClick={() => {
                    close()
                    setDuelOn(canvasId)
                  }}
                />
              </>
            )}
          </>
        )}
      />
      {duelOn && (
        <DuelDialog
          canvasId={duelOn}
          brief={brief}
          onClose={() => setDuelOn(undefined)}
          onStarted={() => onDuelStarted?.()}
        />
      )}
    </>
  )
}
