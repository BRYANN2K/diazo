import { useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { isOpenPlan } from '../../../shared/chat'
import { attachImages, enterAskField, sendAsk, showAskThread, useAskField } from '../../lib/askField'
import { askViewShown, showPast } from '../../lib/askOpen'
import { askThreads, threadToOpen, waitingAsk } from '../../lib/askThreads'
import { authClient } from '../../lib/auth'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import type { Run } from '../../../shared/runs'
import { waitsOnPerson } from '../../lib/runs'
import { cn } from '@/lib/utils'
import type { ThreadState } from '../../lib/comments'
import type { RightList } from '../../lib/rightTab'
import { keepAskKeys } from '../../lib/keepAskKeys'
import { showRuns } from '../../lib/runsView'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore, type AskView } from '../../lib/store'
import { useFitLevel } from '@/hooks/use-fit-level'
import { useImageDrop } from '@/hooks/use-image-drop'
import { useKeepFocus } from '@/hooks/use-keep-focus'
import { useKept } from '@/hooks/use-kept'
import { AskAgentPage } from '../AskAgentPage'
import { AskAnAgent } from '../AskAnAgent'
import { CommentsPanel } from '../CommentsPanel'
import { MemoryPanel } from '../MemoryPanel'
import { useAllowance } from '../TeamAllowance'
import { ClockIcon, PlusIcon } from '../ui/icons'
import { Tooltip } from '../ui/tooltip'
import { UsagePanel } from '../UsagePanel'
import { AskActivity } from './AskActivity'
import { AskField } from './AskField'
import { AskHeader, AskHostContext, DropHere, HeaderAction, type AskHost } from './AskParts'
import { AskPast } from './AskPast'
import { AskRuns } from './AskRuns'
import { AskStart } from './AskStart'
import { AskThread } from './AskThread'
import { RowMark } from '../ui/row-mark'

interface AskPanelProps {
  canvasId: string
  /** opens Connect AI (an editor's only) */
  onConnect?: () => void
}

/**
 * Ask (mockup 06): one conversation with the agent and the one field under
 * it. The runs are a view of the same panel, with their way back; so are the
 * past conversations in the column, and the activity, the comments, Memory and
 * the usage in a phone's sheet. Its host gives it a surface: the column at the
 * right, or that sheet.
 */
export function AskPanel({ host, ...panel }: AskPanelProps & { host: AskHost }) {
  const view = useStore((s) => askViewShown(s, host.in === 'sheet'))
  return (
    <AskHostContext value={host}>
      {view === 'ask' ? (
        <Conversation {...panel} />
      ) : view === 'runs' ? (
        <AskRuns canvasId={panel.canvasId} onAsk={backToAsk} onConnect={panel.onConnect} />
      ) : (
        <OtherView view={view} canvasId={panel.canvasId} onConnect={panel.onConnect} />
      )}
    </AskHostContext>
  )
}

/* ---- the conversation ---- */

const focusField = () => useStore.getState().requestComposerFocus()

function backToAsk() {
  useStore.getState().setAskView('ask')
  focusField()
}

function Conversation({ canvasId, onConnect }: AskPanelProps) {
  const t = useT()
  const loaded = useStore((s) => s.canvas?.id === canvasId)
  const inSheet = useContext(AskHostContext).in === 'sheet'
  /* the column is there before the canvas: a start that a thread replaces at once would flash */
  const drawn = loaded || inSheet
  const chat = useStore((s) => s.chat)
  const runs = useStore((s) => s.runs)
  const canComment = useStore(canCommentOpenCanvas)
  const canEdit = useStore(canEditOpenCanvas)
  const { allowance } = useAllowance()
  const { data: session } = authClient.useSession()
  const threadId = useAskField((s) => s.threadId)
  const threads = useMemo(() => askThreads(chat), [chat])
  /* one that left the log since reads as a new one */
  const thread = threadId ? threads.find(({ id }) => id === threadId) : undefined
  const waiting = useMemo(() => {
    const run = waitingAsk(thread, runs)
    if (!run) return undefined
    const last = thread?.lines.filter((line) => line.agent).at(-1)
    return { run, plan: isOpenPlan(last?.plan) }
  }, [thread, runs])

  /* the panel opens on the conversation still under way, once the canvas and
     its log are here; the reader's own choice stays after that */
  useLayoutEffect(() => {
    enterAskField(canvasId)
    if (!loaded || useAskField.getState().threadId !== undefined) return
    const s = useStore.getState()
    showAskThread(threadToOpen(askThreads(s.chat), s.runs, Date.now())?.id ?? null)
  }, [canvasId, loaded])

  const boxRef = useRef<HTMLDivElement>(null)
  useKeepFocus(boxRef, focusField)
  const drop = useImageDrop({
    on: canEdit,
    isBusy: () => useStore.getState().composerSend?.status === 'busy',
    onFiles: attachImages,
  })
  /* the tab of an editor says it already */
  const title = inSheet ? t('editor.askHeading') : canEdit ? undefined : t('ask.log')
  const fresh = (
    <HeaderAction
      data-ask-new=""
      icon={<PlusIcon className="size-[15px]" />}
      onClick={() => {
        showAskThread(null)
        focusField()
      }}
    >
      {t('ask.newThread')}
    </HeaderAction>
  )
  return (
    <div ref={boxRef} className="relative flex min-h-0 flex-auto flex-col" {...drop.handlers}>
      <AskHeader {...(title ? { title } : {})}>
        {inSheet ? (
          <>
            <RunsAction canvasId={canvasId} runs={runs} canEdit={canEdit} />
            {thread && fresh}
          </>
        ) : (
          <ColumnActions
            canvasId={canvasId}
            runs={runs}
            canEdit={canEdit}
            fresh={thread && <Tooltip label={t('ask.newThread')}>{fresh}</Tooltip>}
          />
        )}
      </AskHeader>
      {!drawn ? (
        <div className="flex-auto" />
      ) : thread ? (
        <AskThread key={thread.id} thread={thread} runs={runs} meId={session?.user.id} />
      ) : (
        <AskStart
          canvasId={canvasId}
          threads={threads}
          runs={runs}
          onAsk={(text) => void sendAsk({ canvasId, text, allowance, suggested: true })}
          {...(onConnect ? { onConnect } : {})}
        />
      )}
      {canComment && drawn ? (
        <AskField canvasId={canvasId} allowance={allowance} waiting={waiting} {...(onConnect ? { onConnect } : {})} />
      ) : (
        <div className="h-4 flex-none" />
      )}
      {drop.over && <DropHere className="inset-1.5 rounded-card" />}
    </div>
  )
}

/** What the line offers in the column: the past conversations and Runs, then New thread at
 *  its end. The clock has its words where all of it fits, also with the mark of Runs and New
 *  thread: they keep their room, so that nothing changes when one of them comes. Beside the
 *  name that the line has for somebody who cannot edit, it never does. */
function ColumnActions({
  canvasId,
  runs,
  canEdit,
  fresh,
}: {
  canvasId: string
  runs: readonly Run[]
  canEdit: boolean
  fresh: ReactNode
}) {
  const t = useT()
  const words = t('ask.past')
  const { measure, level } = useFitLevel<HTMLSpanElement>(1, words)
  const folded = !canEdit || level > 0
  const past = (
    <Tooltip label={words} align="start" disabled={!folded}>
      <HeaderAction data-ask-past="" icon={<ClockIcon className="size-[15px]" />} folded={folded} onClick={showPast}>
        {words}
      </HeaderAction>
    </Tooltip>
  )
  if (!canEdit)
    return (
      /* beside the name and the cross, the narrowest column has no air to spare */
      <span className="flex flex-none items-center gap-1 @max-[280px]/head:gap-0 @max-[280px]/head:*:data-ask-new:w-6 @max-[280px]/head:*:data-ask-past:w-6">
        {past}
        <RunsAction canvasId={canvasId} runs={runs} canEdit={false} />
        {fresh}
      </span>
    )
  return (
    <span ref={measure} className="flex min-w-0 flex-1 items-center gap-1">
      {past}
      <RunsAction canvasId={canvasId} runs={runs} canEdit />
      {!runs.some(waitsOnPerson) && <span aria-hidden className="w-3 flex-none" />}
      <span className="ml-auto w-7 flex-none">{fresh}</span>
    </span>
  )
}

/** The way to every run of the canvas, whoever asked for it; its mark says that
 *  one of them waits for a person: yellow for an answer, ink for a look at
 *  finished work. */
function RunsAction({ canvasId, runs, canEdit }: { canvasId: string; runs: readonly Run[]; canEdit: boolean }) {
  const t = useT()
  const asks = runs.some((run) => run.state === 'needs_input')
  const waits = asks || runs.some(waitsOnPerson)
  return (
    <HeaderAction data-ask-runs={waits ? 'waits' : ''} onClick={() => showRuns(canvasId)}>
      {t('runs.title')}
      {waits && (
        <RowMark
          who="you"
          role="img"
          aria-label={t(canEdit ? 'runs.needsYou' : 'runs.needsAny')}
          className={cn('animate-enter', !asks && 'size-2 rounded-full border-0 bg-ink')}
        />
      )}
    </HeaderAction>
  )
}

/* ---- the other views ---- */

type Other = Exclude<AskView, 'ask' | 'runs'>

/* named as the row that opens it; a phone keeps its own name for the activity */
const TITLE: Record<Other, PlainMessageKey> = {
  past: 'ask.past',
  comments: 'panels.activityComments',
  activity: 'editor.everything',
  memory: 'editor.memory',
  usage: 'usage.tab',
}

/** The comments, Memory or Usage in place of the tabs of the right column: a name and a
 *  cross, and no way back to the conversation. */
export function RightListPanel({
  list,
  canvasId,
  onClose,
  onConnect,
}: {
  list: RightList
  canvasId: string
  onClose: () => void
  /** opens Connect AI (an editor's only) */
  onConnect: () => void
}) {
  const t = useT()
  const host = useMemo<AskHost>(() => ({ in: 'column', onClose }), [onClose])
  return (
    <AskHostContext value={host}>
      {/* it takes the focus itself when a key opens it */}
      <section
        data-right-panel=""
        data-right-list={list}
        aria-label={t(TITLE[list])}
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col outline-none"
        onKeyDown={keepAskKeys}
      >
        <OtherView view={list} canvasId={canvasId} back={false} onConnect={onConnect} />
      </section>
    </AskHostContext>
  )
}

interface OtherViewProps {
  view: Other
  canvasId: string
  /** the way back to the conversation */
  back?: boolean
  onConnect?: () => void
}

function OtherView(props: OtherViewProps) {
  const { view, canvasId } = props
  if (view === 'comments') return <Comments {...props} />
  return (
    <ViewFrame {...props}>
      {view === 'past' && <AskPast canvasId={canvasId} />}
      {view === 'activity' && <AskActivity />}
      {view === 'memory' && <MemoryPanel />}
      {view === 'usage' && <UsagePanel canvasId={canvasId} />}
    </ViewFrame>
  )
}

/** The list and, for an editor, who does what it shows: in the head of the column, or on a line
 *  of its own at the top of a phone's sheet. */
function Comments(props: OtherViewProps) {
  const { canvasId, onConnect } = props
  const [filter, setFilter] = useKept<ThreadState>('comments', 'open')
  const canEdit = useStore(canEditOpenCanvas)
  const inColumn = useContext(AskHostContext).in === 'column'
  const asks = canEdit && onConnect ? { canvasId, filter, onConnect } : null
  return (
    <ViewFrame {...props} action={asks && inColumn && <AskAnAgent {...asks} />}>
      {asks && !inColumn && <AskAgentPage {...asks} />}
      <CommentsPanel filter={filter} onFilter={setFilter} />
    </ViewFrame>
  )
}

/** The head of a view, what one can do there, and the view. */
function ViewFrame({
  view,
  back = true,
  action,
  children,
}: OtherViewProps & { action?: ReactNode; children: ReactNode }) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const inSheet = useContext(AskHostContext).in === 'sheet'
  return (
    <>
      <AskHeader title={t(inSheet && view === 'activity' ? 'editor.agentActivity' : TITLE[view])}>
        {back && (
          <HeaderAction data-ask-back="" onClick={backToAsk}>
            {t(canEdit && inSheet ? 'ask.back' : 'ask.log')}
          </HeaderAction>
        )}
        {action}
      </AskHeader>
      <div
        data-ask-view={view}
        className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', inSheet && 'rounded-b-sheet')}
      >
        {children}
      </div>
    </>
  )
}
