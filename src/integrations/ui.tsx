import type { ReactNode } from 'react'
import { Button } from '../components/ui/button'
import { StatusLabel } from '../components/ui/status-label'
import { useT } from '../lib/i18n'

/** One provider's card: identity row, whatever the provider needs to say or
 *  ask in the middle, and a footer of note + actions. */
export function IntegrationCard({
  tile,
  name,
  detail,
  connected,
  footnote,
  actions,
  children,
}: {
  tile: ReactNode
  name: string
  detail: string
  connected: boolean
  footnote: string
  actions: ReactNode
  children?: ReactNode
}) {
  const t = useT()
  /* a calm row on the Integrations page (Abyss): the tile, the name and its
     line, the status in a dot and a word, the actions at the right edge; what
     the provider needs to say sits under the name, then the footnote */
  return (
    <div data-slot="integration-row" className="flex flex-col gap-2 border-t border-line-soft py-4">
      <div className="flex items-center gap-[14px] max-md:flex-wrap max-md:gap-y-2.5">
        {tile}
        <div className="min-w-0 flex-1">
          <div className="text-body font-medium text-ink">{name}</div>
          <div className="mt-0.5 truncate text-caption text-ink-3">{detail}</div>
        </div>
        <StatusLabel tone={connected ? 'done' : 'muted'} className="flex-none">
          {connected ? t('automations.connected') : t('automations.notConnected')}
        </StatusLabel>
        <div className="flex flex-none items-center gap-1.5 max-md:basis-full max-md:pl-[50px]">{actions}</div>
      </div>
      {children ? <div className="flex flex-col gap-1 pl-[50px] max-md:pl-0">{children}</div> : null}
      {footnote ? <p className="pl-[50px] text-caption text-ink-3 max-md:pl-0">{footnote}</p> : null}
    </div>
  )
}

export function DisconnectButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const t = useT()
  return (
    <Button variant="bare" size="sm" className="text-ink-2" disabled={disabled} onClick={onClick}>
      {t('automations.disconnect')}
    </Button>
  )
}
