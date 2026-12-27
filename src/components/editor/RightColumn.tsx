import { Activity, memo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { showRightTab } from '../../lib/askOpen'
import { HEAD_H, type EditorShell } from '../../lib/editorShell'
import { useT } from '../../lib/i18n'
import { isTypingTarget } from '../../lib/keys'
import type { RightTab } from '../../lib/rightTab'
import { useRightView } from '../../lib/rightView'
import { agentsStand } from '../../lib/runs'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { ElementPanel } from '../ElementPanel'
import { Inspector } from '../Inspector'
import { PagePanel } from '../PagePanel'
import { Panel, PanelHeader } from '../ui/panel'
import { RowMark } from '../ui/row-mark'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { keepTabKeys } from './ColumnTabs'

/**
 * The one column at the right of the editor, on a computer, under the head that
 * stays (RightHead). Somebody who can edit has two tabs in it, the settings and
 * the conversation with the agent, and no cross: the button of the head folds it.
 * Somebody who cannot edit has one thing, which brings its own name and cross.
 */
export function RightColumn({
  place,
  docked,
  hidden = false,
  shown,
  agent,
}: {
  place: EditorShell['rightColumn']
  docked: boolean
  /** ⌘. has hidden the chrome: display:none, so what the column holds is kept */
  hidden?: boolean
  shown: RightTab
  /** the conversation and its other views */
  agent: ReactNode
}) {
  const view = useRightView()
  const canEdit = useStore(canEditOpenCanvas)
  return (
    <Panel
      surface={docked ? 'docked' : 'floating'}
      data-right-column={shown === 'agent' ? 'agent' : view.of}
      className={hidden ? 'hidden' : docked ? 'border-l' : undefined}
      style={{ ...place, paddingTop: HEAD_H }}
    >
      {canEdit ? (
        <RightTabs shown={shown} agent={agent} />
      ) : (
        <div data-right-panel="" className="flex min-h-0 flex-1 flex-col" onKeyDown={keepAskKeys}>
          {agent}
        </div>
      )}
    </Panel>
  )
}

/** Both tabs keep what they hold while the other one is open: a scroll, an open
 *  section, an answer half typed. */
function RightTabs({ shown, agent }: { shown: RightTab; agent: ReactNode }) {
  const t = useT()
  /* the conversation is not built until it is asked for */
  const [asked, setAsked] = useState(shown === 'agent')
  if (shown === 'agent' && !asked) setAsked(true)
  return (
    <Tabs
      value={shown}
      onValueChange={(next) => showRightTab(next as RightTab)}
      className="min-h-0 flex-1 flex-col gap-0"
    >
      <TabsList
        variant="plain"
        aria-label={t('panels.rightTabsLabel')}
        className="mx-2.5 mb-2 flex-none"
        onKeyDown={shown === 'agent' ? keepAskKeys : keepTabKeys}
      >
        <TabsTrigger value="settings">{t('panels.tabSettings')}</TabsTrigger>
        <AgentTab />
      </TabsList>
      <TabsContent
        value="settings"
        forceMount
        tabIndex={-1}
        data-right-panel=""
        className="flex min-h-0 flex-col data-[state=inactive]:hidden"
      >
        <Activity mode={shown === 'settings' ? 'visible' : 'hidden'}>
          <Settings shown={shown === 'settings'} />
        </Activity>
      </TabsContent>
      <TabsContent
        value="agent"
        forceMount
        tabIndex={-1}
        data-right-panel=""
        className="flex min-h-0 flex-col data-[state=inactive]:hidden"
        onKeyDown={keepAskKeys}
      >
        {asked && agent}
      </TabsContent>
    </Tabs>
  )
}

/** Its square says where the agents of the canvas stand, whoever asked. The name
 *  of the tab says the same to a screen reader, when it is read. */
function AgentTab() {
  const t = useT()
  const stand = useStore((s) => agentsStand(s.runs))
  const name = stand && t(stand === 'needs_input' ? 'panels.tabAgentWaits' : 'panels.tabAgentWorks')
  return (
    <TabsTrigger value="agent" data-agents={stand ?? ''} {...(name ? { 'aria-label': name } : {})}>
      {t('panels.tabAgent')}
      {stand && <RowMark who={stand === 'needs_input' ? 'you' : 'agent'} />}
    </TabsTrigger>
  )
}

/** The settings of what is picked, or of the open page. Out of view they follow
 *  nothing: an agent that draws in the frame that is picked would have them read it
 *  again at each line. Activity takes their subscriptions away, memo what comes from
 *  above, and they catch up on return. */
const Settings = memo(
  function Settings(_: { shown: boolean }) {
    const view = useRightView()
    const frame = useStore((s) =>
      'frameId' in view ? s.canvas?.frames.find((frame) => frame.id === view.frameId) : undefined,
    )
    return (
      <>
        {view.of === 'page' && <PagePanel />}
        {view.of === 'frames' && <FramesPicked count={view.count} />}
        {view.of === 'frame' && frame && <Inspector frame={frame} />}
        {view.of === 'element' && frame && (
          /* keyed by frame, not element: picking the next element swaps the values
             in place instead of remounting the settings blank */
          <ElementPanel key={frame.id} frame={frame} selector={view.selector} />
        )}
      </>
    )
  },
  (_, next) => !next.shown,
)

/** Several frames: how many they are. */
function FramesPicked({ count }: { count: number }) {
  const t = useT()
  return <PanelHeader className="px-3 [&>:first-child]:pl-0!">{t('inspector.framesPicked', { count })}</PanelHeader>
}

/** What they do on the canvas, to what is picked there or to the page on show,
 *  is not meant by somebody who reads a thread or walks a list. */
const CANVAS_KEYS = /^(Backspace|Delete|Enter|Tab|Home|End|Page(Up|Down)|Arrow(Up|Down|Left|Right))$/

/** The keys pressed in the conversation. The canvas listens on window: here they
 *  scroll and press as anywhere, and the keys of the tools go on to it. Esc, once
 *  nothing here had a use for it, gives the canvas the keyboard and lets go of nothing. */
function keepAskKeys(e: KeyboardEvent) {
  const deletes = e.key === 'Backspace' || e.key === 'Delete'
  const chord = (e.metaKey || e.ctrlKey) && !deletes
  /* a menu or a dialog that it opened is somewhere else in the page: its keys are its own */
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
