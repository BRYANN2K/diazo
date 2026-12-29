import type { Run } from '../../../shared/runs'
import { useClock } from '../../lib/clock'
import { useT } from '../../lib/i18n'
import type { Reader } from '../../lib/runWords'
import { useStore } from '../../lib/store'
import { leftWaiting, nobodyCame, waitsSince, type NobodyCame as Said } from '../../lib/waitingAsk'
import { cn } from '../../lib/utils'
import { AgentSquare } from '../AgentLine'
import { GiveToDiazo } from '../GiveToDiazo'
import { Button } from '../ui/button'

/** What to say of a run whose agent did not come, kept current while the page is open. */
export function useNobodyCame(run: Run, meId: string | undefined): Said | undefined {
  const t = useT()
  const since = useStore((s) => waitsSince(run, s.reviews))
  /* the clock compares words, so that a run renders again only when they change */
  const said = useClock((now) => JSON.stringify(nobodyCame(run, { since, now, meId }, t) ?? null))
  return (JSON.parse(said) as Said | null) ?? undefined
}

/** "Connect it again", for the person whose agent it was, then "Give them to Diazo". An editor's. */
export function NobodyCameActions({
  run,
  is,
  meId,
  onConnect,
}: {
  run: Run
  is: Said['is']
  meId: string | undefined
  /** opens Connect AI */
  onConnect?: () => void
}) {
  const t = useT()
  /* one string, so that a comment that changes elsewhere draws nothing here */
  const left = useStore((s) => leftWaiting(run, s.comments).join(' '))
  const isHers = is === 'disconnected' && !!meId && run.asked?.account === meId
  return (
    <>
      {isHers && onConnect && (
        <Button size="sm" data-connect-again="" className="flex-none" onClick={onConnect}>
          {t('stage.connectAgain')}
        </Button>
      )}
      <GiveToDiazo canvasId={run.canvasId} from={run.agent} commentIds={left.split(' ').filter(Boolean)} />
    </>
  )
}

/** Why a run still waits, and the ways out: nothing at all while its agent has time to come. */
export function NobodyCame({
  run,
  reader,
  onConnect,
  className,
}: {
  run: Run
  reader: Reader
  onConnect?: () => void
  className?: string
}) {
  const said = useNobodyCame(run, reader.meId)
  if (!said) return null
  const { is, title, detail } = said
  const name = title.startsWith(run.agent) ? run.agent : ''
  return (
    <div data-nobody-came={is} className={cn('flex gap-2 text-body', className)}>
      <AgentSquare is="waiting" className="mt-1" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span role="status" className="max-w-full break-words text-ink-2">
          {name && <span className="font-medium text-ink">{name}</span>}
          {title.slice(name.length)}
        </span>
        <span className="max-w-full break-words text-ink">{detail}</span>
        {reader.canEdit && (
          <div className="flex max-w-full flex-wrap gap-1.5 pt-0.5">
            <NobodyCameActions run={run} is={is} meId={reader.meId} onConnect={onConnect} />
          </div>
        )}
      </div>
    </div>
  )
}
