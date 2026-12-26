import type { KeyboardEvent, ReactNode } from 'react'
import { useHasLibraries } from '../../lib/findLibrary'
import { useT } from '../../lib/i18n'
import { isTypingTarget } from '../../lib/keys'
import type { AssetsPart, LeftTab } from '../../lib/leftTabs'
import { useStore } from '../../lib/store'
import { ComponentsPanel } from '../ComponentsPanel'
import { LibraryPanel } from '../library/LibraryPanel'
import { TokensSection } from '../TokensPanel'
import { PanelBody } from '../ui/panel'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'

/** The arrows, Home and End change the tab. The canvas listens on window, and
 *  would move what is picked, or go to another page, with the same press. */
function keepTabKeys(e: KeyboardEvent) {
  if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') e.stopPropagation()
}

/** What they do on the canvas, to what is picked there or to the page on show,
 *  is not meant by somebody who reads a thread or walks a list. */
const CANVAS_KEYS = /^(Backspace|Delete|Enter|Tab|Home|End|Page(Up|Down)|Arrow(Up|Down|Left|Right))$/

/** The keys pressed in Ask. The canvas listens on window: here they scroll and
 *  press as anywhere, and the keys of the tools go on to it. Esc, once nothing in
 *  Ask had a use for it, gives the canvas the keyboard and lets go of nothing. */
function keepAskKeys(e: KeyboardEvent) {
  const deletes = e.key === 'Backspace' || e.key === 'Delete'
  const chord = (e.metaKey || e.ctrlKey) && !deletes
  /* a menu or a dialog that Ask opened is not in the tab: its keys are its own */
  if (!e.currentTarget.contains(e.target as Node)) {
    if (!chord) e.stopPropagation()
    return
  }
  if (e.key === 'Escape') {
    e.stopPropagation()
    if (e.defaultPrevented || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    return
  }
  if (isTypingTarget(e.target) || chord || !CANVAS_KEYS.test(e.key)) return
  e.stopPropagation()
  /* some engines go back a page on ⌫ */
  if (deletes) e.preventDefault()
}

/** The tabs of the left column, and what they hold. The strips stay in place:
 *  each list scrolls under them. */
export function ColumnTabs({
  guest,
  tab,
  ask,
  layers,
}: {
  /** somebody with a link and no account: the room's conversation is not sent to them */
  guest: boolean
  tab: LeftTab
  ask: ReactNode
  layers: ReactNode
}) {
  const t = useT()
  const setTab = useStore((s) => s.setLeftTab)
  return (
    <Tabs
      value={tab}
      onValueChange={(next) => setTab(next as LeftTab, { guest })}
      className="min-h-0 flex-1 flex-col gap-0"
    >
      <TabsList
        variant="plain"
        aria-label={t('panels.tabsLabel')}
        className="mx-2.5 mb-3 flex-none"
        onKeyDown={keepTabKeys}
      >
        {!guest && <TabsTrigger value="ask">{t('panels.tabAsk')}</TabsTrigger>}
        <TabsTrigger value="layers">{t('panels.tabLayers')}</TabsTrigger>
        <TabsTrigger value="assets">{t('panels.tabAssets')}</TabsTrigger>
      </TabsList>
      {/* these two are kept while another tab is open: a scroll, a search, open
          rows, an answer half typed or a filter are where they were */}
      {!guest && (
        <TabsContent
          value="ask"
          forceMount
          tabIndex={-1}
          className="flex min-h-0 flex-col data-[state=inactive]:hidden"
          onKeyDown={keepAskKeys}
        >
          {ask}
        </TabsContent>
      )}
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
