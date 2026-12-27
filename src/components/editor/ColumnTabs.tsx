import type { KeyboardEvent, ReactNode } from 'react'
import { useHasLibraries } from '../../lib/findLibrary'
import { useT } from '../../lib/i18n'
import type { AssetsPart, LeftTab } from '../../lib/leftTabs'
import { useStore } from '../../lib/store'
import { ComponentsPanel } from '../ComponentsPanel'
import { LibraryPanel } from '../library/LibraryPanel'
import { TokensSection } from '../TokensPanel'
import { PanelBody } from '../ui/panel'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'

/** The arrows, Home and End change the tab. The canvas listens on window, and
 *  would move what is picked, or go to another page, with the same press. */
export function keepTabKeys(e: KeyboardEvent) {
  if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') e.stopPropagation()
}

/** The tabs of the left column, and what they hold. The strips stay in place:
 *  each list scrolls under them. `end` closes the row of the tabs. */
export function ColumnTabs({ guest, layers, end }: { guest: boolean; layers: ReactNode; end?: ReactNode }) {
  const t = useT()
  const tab = useStore((s) => s.leftTab)
  const setTab = useStore((s) => s.setLeftTab)
  return (
    <Tabs value={tab} onValueChange={(next) => setTab(next as LeftTab)} className="min-h-0 flex-1 flex-col gap-0">
      <div className="mx-2.5 mb-3 flex flex-none items-center">
        <TabsList variant="plain" aria-label={t('panels.tabsLabel')} onKeyDown={keepTabKeys}>
          <TabsTrigger value="layers">{t('panels.tabLayers')}</TabsTrigger>
          <TabsTrigger value="assets">{t('panels.tabAssets')}</TabsTrigger>
        </TabsList>
        {end}
      </div>
      {/* kept while the other tab is open, so that its rows, its scroll and its
          search are where they were */}
      <TabsContent
        value="layers"
        forceMount
        tabIndex={-1}
        className="flex min-h-0 flex-col pt-0.5 data-[state=inactive]:hidden"
      >
        {layers}
      </TabsContent>
      <TabsContent value="assets" tabIndex={-1} className="flex min-h-0 flex-col">
        <Assets guest={guest} />
      </TabsContent>
    </Tabs>
  )
}

/** The components, the tokens and the libraries. Libraries comes last, once it is
 *  known that there is one, so the two others never move. */
function Assets({ guest }: { guest: boolean }) {
  const t = useT()
  const hasLibraries = useHasLibraries(guest)
  const last = useStore((s) => s.assetsPart)
  const setPart = useStore((s) => s.setAssetsPart)
  /* while nobody knows yet, a remembered Libraries waits rather than show another part first */
  const part: AssetsPart = last === 'library' && hasLibraries === false ? 'components' : last
  return (
    <Tabs value={part} onValueChange={(next) => setPart(next as AssetsPart)} className="min-h-0 flex-1 flex-col gap-0">
      <TabsList
        variant="line"
        aria-label={t('panels.tabAssets')}
        className="mx-2.5 mb-2.5 flex-none"
        onKeyDown={keepTabKeys}
      >
        <TabsTrigger value="components">{t('panels.layersViewComponents')}</TabsTrigger>
        <TabsTrigger value="tokens">{t('panels.assetsTokens')}</TabsTrigger>
        {hasLibraries && <TabsTrigger value="library">{t('panels.layersViewLibraries')}</TabsTrigger>}
      </TabsList>
      <TabsContent value="components" tabIndex={-1} className={PART}>
        <ComponentsPanel />
      </TabsContent>
      <TabsContent value="tokens" tabIndex={-1} className={PART}>
        <PanelBody className="flex flex-col pb-2">
          <TokensSection />
        </PanelBody>
      </TabsContent>
      {hasLibraries && (
        <TabsContent value="library" tabIndex={-1} className={PART}>
          <LibraryPanel />
        </TabsContent>
      )}
    </Tabs>
  )
}

/* the three hold what they hold in a phone's sheet, 2px further in: 10px, as the rows of Layers */
const PART = 'flex min-h-0 flex-col px-0.5'
