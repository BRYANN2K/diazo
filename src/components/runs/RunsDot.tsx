import { needsSomeone, useRunList } from '../../lib/runList'
import { useT } from '../../lib/i18n'

/** On the Runs tab: something waits for a person. Its room is kept, so the
 *  tabs beside it do not move when it comes and goes. */
export function RunsDot({ canvasId }: { canvasId: string }) {
  const t = useT()
  const { snapshot } = useRunList(canvasId)
  const needs = needsSomeone(snapshot)
  return (
    <span data-runs-dot={needs ? 'on' : 'off'} className="ml-1.5 grid size-1.5 flex-none place-items-center">
      {needs && (
        <span role="img" aria-label={t('runs.tabNeeds')} className="size-1.5 animate-enter rounded-pill bg-warn" />
      )}
    </span>
  )
}
