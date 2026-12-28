import { Activity, memo, useMemo, useState, type ReactNode } from 'react'
import { closeRight, showRightTab } from '../../lib/askOpen'
import { HEAD_H, type EditorShell } from '../../lib/editorShell'
import { useT } from '../../lib/i18n'
import { keepAskKeys } from '../../lib/keepAskKeys'
import { leaveFieldOnEscape, leaveTabAfterPress } from '../../lib/leaveField'
import { isRightList, type RightList, type RightTab } from '../../lib/rightTab'
import { useRightView } from '../../lib/rightView'
import { agentsStand } from '../../lib/runs'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { RightListPanel } from '../ask/AskPanel'
import { ElementPanel } from '../ElementPanel'
import { Inspector } from '../Inspector'
import { PagePanel } from '../PagePanel'
import { cn } from '@/lib/utils'
import { SharedTune } from '../tune/SharedTune'
import { Panel, PanelBody, PanelHeader } from '../ui/panel'
import { RowMark } from '../ui/row-mark'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'

/**
 * The one column at the right of the editor, on a computer, under the head that
 * stays (RightHead). Somebody who can edit has two tabs in it, the conversation
 * with the agent and the settings, and no cross: the button of the head folds it.
 * The comments, Memory and Usage are lists that take the place of the two tabs, one
 * at a time, with a name and a cross. Somebody who cannot edit has no tabs, but one
 * thing with a name and a cross: the comments, or the conversation.
 */
export function RightColumn({
  canvasId,
  place,
  docked,
  hidden = false,
  shown,
  agent,
  onConnect,
}: {
  canvasId: string
  place: EditorShell['rightColumn']
  docked: boolean
  /** ⌘. has hidden the chrome: display:none, so what the column holds is kept */
  hidden?: boolean
  shown: RightTab | RightList
  /** the conversation and its other views */
  agent: ReactNode
  /** opens Connect AI, from the comments */
  onConnect: () => void
}) {
  const t = useT()
  const view = useRightView()
  const canEdit = useStore(canEditOpenCanvas)
  /* what a list has taken the place of, if the column was open: its cross gives it back
     as it was, so it stays built */
  const tab = useStore((s) => (canEditOpenCanvas(s) && s.rightColumnOpen ? s.rightTab : null))
  const list = isRightList(shown) ? shown : null
  return (
    <Panel
      surface={docked ? 'docked' : 'floating'}
      data-right-column={shown === 'settings' ? view.of : shown}
      className={hidden ? 'hidden' : docked ? 'border-l' : undefined}
      style={{ ...place, paddingTop: HEAD_H }}
    >
      {tab && <RightTabs tab={tab} inView={!list} agent={agent} />}
      {list && <RightListPanel key={list} list={list} canvasId={canvasId} onClose={closeRight} onConnect={onConnect} />}
      {!canEdit && !list && (
        /* it takes the focus itself when a key opens it */
        <section
          data-right-panel=""
          aria-label={t('ask.log')}
          tabIndex={-1}
          className="flex min-h-0 flex-1 flex-col outline-none"
          onKeyDown={keepAskKeys}
        >
          {agent}
        </section>
      )}
    </Panel>
  )
}

/** Both tabs keep what they hold while the other one is open, or a list: a scroll, an
 *  open section, an answer half typed. */
function RightTabs({
  tab,
  inView,
  agent,
}: {
  tab: RightTab
  /** no list is in their place */
  inView: boolean
  agent: ReactNode
}) {
  const t = useT()
  const shown = inView ? tab : null
  /* the conversation is not built until it is asked for */
  const [asked, setAsked] = useState(tab === 'agent')
  if (tab === 'agent' && !asked) setAsked(true)
  return (
    <Tabs
      value={tab}
      onValueChange={(next) => showRightTab(next as RightTab)}
      className={cn('min-h-0 flex-1 flex-col gap-0', !inView && 'hidden')}
    >
      <TabsList
        variant="plain"
        aria-label={t('panels.rightTabsLabel')}
        className="mx-2.5 mb-2 flex-none"
        onKeyDown={keepAskKeys}
        onClick={leaveTabAfterPress}
      >
        <AgentTab />
        <TabsTrigger value="settings">{t('panels.tabSettings')}</TabsTrigger>
      </TabsList>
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
      <TabsContent
        value="settings"
        forceMount
        tabIndex={-1}
        data-right-panel=""
        className="flex min-h-0 flex-col data-[state=inactive]:hidden"
        onKeyDown={leaveFieldOnEscape}
      >
        <Activity mode={shown === 'settings' ? 'visible' : 'hidden'}>
          <Settings shown={shown === 'settings'} />
        </Activity>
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
    <TabsTrigger
      value="agent"
      data-agents={stand ?? ''}
      /* the room of the square, so that the other tab holds still as it comes and goes */
      className={stand ? undefined : 'mr-4'}
      {...(name ? { 'aria-label': name } : {})}
    >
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
        {view.of === 'frames' && <FramesPicked frameIds={view.frameIds} />}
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

/** Several frames: how many they are, and the sliders that they share. */
function FramesPicked({ frameIds }: { frameIds: readonly string[] }) {
  const t = useT()
  const all = useStore((s) => s.canvas?.frames)
  const frames = useMemo(() => all?.filter((frame) => frameIds.includes(frame.id)) ?? [], [all, frameIds])
  return (
    <>
      <PanelHeader className="px-4 [&>:first-child]:pl-0!">
        {t('inspector.framesPicked', { count: frameIds.length })}
      </PanelHeader>
      {/* the head has a line already */}
      <PanelBody className="[&>section]:border-t-0">
        <SharedTune title={t('tune.title')} frames={frames} />
      </PanelBody>
    </>
  )
}
