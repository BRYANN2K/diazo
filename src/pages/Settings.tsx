import { useState } from 'react'
import { navigate } from '../App'
import { useT, type PlainMessageKey } from '../lib/i18n'
import { ModelAccountPanel } from '../components/ModelAccount'
import { ImageModelCard } from '../components/ImageModelCard'
import { ImageDescriptionsCard } from '../components/ImageDescriptionsCard'
import { ReferenceLibraryCard } from '../components/ReferenceLibraryCard'
import { useAllowance } from '../components/TeamAllowance'
import { AccountSettings } from '../components/AccountSettings'
import { AppearanceSettings } from '../components/AppearanceSettings'
import { GeneralSettings } from '../components/GeneralSettings'
import { AgentKeys } from '../components/AgentKeys'
import { ConnectedAgents } from '../components/ConnectedAgents'
import { Webhooks } from '../components/Webhooks'
import { FontLibrary } from '../components/FontLibrary'
import { AppRail, railLayout } from '../components/AppRail'
import { Button } from '../components/ui/button'
import { Progress } from '../components/ui/progress'
import { DashLayout, DashMain } from '../components/ui/dash'
import { PageBody, PageHeader, PageTab, PageTabs } from '../components/ui/page'

type Pane = 'general' | 'agent' | 'fonts' | 'keys' | 'webhooks' | 'account' | 'appearance'

/* each pane's tab, in the order the row lists them, and the line under it */
const panes: Record<Pane, { tab: PlainMessageKey; blurb: PlainMessageKey }> = {
  general: { tab: 'settings.generalTitle', blurb: 'settings.generalBlurb' },
  agent: { tab: 'settings.agentTitle', blurb: 'settings.agentBlurb' },
  fonts: { tab: 'settings.fontsTitle', blurb: 'settings.fontsBlurb' },
  keys: { tab: 'settings.keysTitle', blurb: 'settings.keysBlurb' },
  webhooks: { tab: 'settings.webhooksTitle', blurb: 'settings.webhooksBlurb' },
  account: { tab: 'settings.accountTab', blurb: 'settings.accountBlurb' },
  appearance: { tab: 'settings.appearanceTitle', blurb: 'settings.appearanceBlurb' },
}

const PANE_ORDER = Object.keys(panes) as Pane[]

function isPane(value: string | null): value is Pane {
  return value !== null && value in panes
}

/** ?pane= deep-links a section — the connect modal sends people to ?pane=keys. */
function initialPane(): Pane {
  const pane = new URLSearchParams(location.search).get('pane')
  return isPane(pane) ? pane : 'agent'
}

/**
 * Account settings. Today it holds one thing — which model account the Doop
 * Agent runs on once the free tasks are spent — but it is the account-level
 * home for that kind of setting, so the canvas surfaces can link here instead
 * of carrying their own copy of it.
 *
 * It wears the same shell as Home (Abyss): the slim rail with its Settings
 * glyph lit, a quiet title, and the panes as a row of text tabs over one
 * reading column. Arriving from a canvas, the header offers the way back.
 */
export function Settings() {
  /* the sub-nav switches panes rather than scrolling to an anchor — on a page
     this short an anchor jump looks like nothing happened */
  const [pane, setPane] = useState<Pane>(initialPane)
  const t = useT()
  const { allowance, refresh } = useAllowance()
  const left = allowance ? Math.max(0, allowance.limit - allowance.used) : null
  /* arriving from a canvas (the free-tier wall) should not cost you your
     place — only same-origin canvas paths are honoured */
  const from = new URLSearchParams(location.search).get('from')
  const back = from && /^\/c\/[A-Za-z0-9_-]+$/.test(from) ? from : '/'

  /* with a connection of their own the table below says what runs; the
     line only counts free tasks, or names the operator's pilot */
  const meter = allowance
    ? allowance.byoModel
      ? allowance.byoKind === 'gemini-cloud'
        ? t('settings.meterGeminiCloud')
        : null
      : allowance.limit <= 0
        ? t('settings.meterNoFreeTasks')
        : left === 0
          ? t('settings.meterUsedUp')
          : t('settings.meterLeft', { left: left ?? 0, count: allowance.limit })
    : null

  return (
    <DashLayout className={railLayout}>
      <AppRail active="settings" />
      <DashMain className="overflow-y-auto [background:var(--ground)]">
        <PageHeader
          title={t('settings.sectionLabel')}
          actions={
            back !== '/' ? (
              <Button variant="glass" className="h-9 rounded-pill px-3.5" onClick={() => navigate(back)}>
                {t('settings.backToCanvas')}
              </Button>
            ) : null
          }
        />

        <PageBody width="settings">
          <PageTabs aria-label={t('settings.sectionLabel')}>
            {PANE_ORDER.map((key) => (
              <PageTab key={key} active={pane === key} onClick={() => setPane(key)}>
                {t(panes[key].tab)}
              </PageTab>
            ))}
          </PageTabs>
          <p className="mt-6 max-w-[62em] text-body text-ink-2">{t(panes[pane].blurb)}</p>

          {pane === 'general' ? (
            <GeneralSettings />
          ) : pane === 'agent' ? (
            <>
              {/* the free-task count, while no connection of the person's own carries the agent */}
              {meter && (
                <div className="mt-3 flex flex-col items-start gap-[7px] text-caption text-ink-3 sm:flex-row sm:items-center sm:gap-2.5">
                  {allowance && allowance.limit > 0 && !allowance.byoModel && (
                    <Progress
                      className="w-[min(100%,240px)] sm:w-[180px]"
                      value={left ?? 0}
                      max={allowance.limit}
                      aria-label={t('settings.freeTasksLeftLabel')}
                    />
                  )}
                  <span>{meter}</span>
                </div>
              )}
              <ModelAccountPanel onChange={refresh} />
              <ImageModelCard />
              <ImageDescriptionsCard />
              <ReferenceLibraryCard />
            </>
          ) : pane === 'fonts' ? (
            <FontLibrary />
          ) : pane === 'keys' ? (
            <>
              <AgentKeys />
              <ConnectedAgents />
            </>
          ) : pane === 'webhooks' ? (
            <Webhooks />
          ) : pane === 'account' ? (
            <AccountSettings />
          ) : (
            <AppearanceSettings />
          )}
        </PageBody>
      </DashMain>
    </DashLayout>
  )
}
