import { useContext, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { isOpenPlan } from '../../../shared/chat'
import { attachImages, enterAskField, sendAsk, showAskThread, useAskField } from '../../lib/askField'
import { askThreads, threadToOpen, waitingAsk } from '../../lib/askThreads'
import { authClient } from '../../lib/auth'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import type { Run } from '../../../shared/runs'
import { waitsOnPerson } from '../../lib/runs'
import { cn } from '@/lib/utils'
import type { RightList } from '../../lib/rightTab'
import { keepAskKeys } from '../../lib/keepAskKeys'
import { showRuns } from '../../lib/runsView'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore, type AskView } from '../../lib/store'
import { useKeepFocus } from '@/hooks/use-keep-focus'
import { CommentsPanel } from '../CommentsPanel'
import { MemoryPanel } from '../MemoryPanel'
import { useAllowance } from '../TeamAllowance'
import { PlusIcon } from '../ui/icons'
import { Tooltip } from '../ui/tooltip'
import { UsagePanel } from '../UsagePanel'
import { AskActivity } from './AskActivity'
import { AskField } from './AskField'
import { AskHeader, AskHostContext, HeaderAction, type AskHost } from './AskParts'
import { AskRuns } from './AskRuns'
import { AskStart } from './AskStart'
import { AskThread } from './AskThread'
import { RowMark } from '../ui/row-mark'

interface AskPanelProps {
  canvasId: string
  /** opens Connect AI (an editor's only) */
  onConnect?: () => void
}

/** What people who cannot edit may read in a phone's sheet; anything else is the comments. */
const READ: readonly AskView[] = ['ask', 'runs', 'comments']

/** In the column the comments, Memory and Usage are lists of their own (RightListPanel):
 *  one that a phone's sheet left open is the conversation here. */
function useAskView(inSheet: boolean): AskView {
  return useStore((s) => {
    const edits = canEditOpenCanvas(s)
    if (inSheet) return edits || READ.includes(s.askView) ? s.askView : 'comments'
    return s.askView === 'runs' || (s.askView === 'activity' && edits) ? s.askView : 'ask'
  })
}

/**
 * Ask (mockup 06): one conversation with the agent and the one field under
 * it. The runs and the activity are views of the same panel, opened from the
 * bar's "…" menu, each with its way back; so are the comments, Memory and the
 * usage in a phone's sheet. Its host gives it a surface: the column at the
 * right, or that sheet.
 */
export function AskPanel({ host, ...panel }: AskPanelProps & { host: AskHost }) {
  const view = useAskView(host.in === 'sheet')
  return (
    <AskHostContext value={host}>
      {view === 'ask' ? (
        <Conversation {...panel} />
      ) : view === 'runs' ? (
        <AskRuns canvasId={panel.canvasId} onAsk={backToAsk} />
      ) : (
        <OtherView view={view} canvasId={panel.canvasId} />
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
  const drop = useImageDrop(canEdit)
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
        <RunsAction canvasId={canvasId} runs={runs} canEdit={canEdit} />
        {thread && (inSheet ? fresh : <Tooltip label={t('ask.newThread')}>{fresh}</Tooltip>)}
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
        />
      )}
      {canComment && drawn ? (
        <AskField canvasId={canvasId} allowance={allowance} waiting={waiting} {...(onConnect ? { onConnect } : {})} />
      ) : (
        <div className="h-4 flex-none" />
      )}
      {drop.over && (
        <div className="glass-strong pointer-events-none absolute inset-1.5 z-30 grid place-items-center rounded-card text-body text-ink">
          {t('ask.drop')}
        </div>
      )}
    </div>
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

/** Images dropped anywhere on the panel attach like pasted ones; claiming the
 *  drag keeps the canvas, which listens on the window, from making frames of
 *  them. */
function useImageDrop(on: boolean) {
  const [over, setOver] = useState(false)
  if (!on) return { over: false, handlers: {} }
  const carriesFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')
  const busy = () => useStore.getState().composerSend?.status === 'busy'
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = busy() ? 'none' : 'copy'
        setOver(!busy())
      },
      onDragLeave: (e: DragEvent) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setOver(false)
      },
      onDrop: (e: DragEvent) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        setOver(false)
        if (!busy()) attachImages(e.dataTransfer.files)
      },
    },
  }
}

/* ---- the other views ---- */

type Other = Exclude<AskView, 'ask' | 'runs'>

const TITLE: Record<Other, PlainMessageKey> = {
  comments: 'panels.activityComments',
  activity: 'editor.agentActivity',
  memory: 'editor.memory',
  usage: 'usage.tab',
}

/** The comments, Memory or Usage in place of the tabs of the right column: a name and a
 *  cross, and no way back to the conversation. */
export function RightListPanel({
  list,
  canvasId,
  onClose,
}: {
  list: RightList
  canvasId: string
  onClose: () => void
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
        <OtherView view={list} canvasId={canvasId} back={false} />
      </section>
    </AskHostContext>
  )
}

function OtherView({ view, canvasId, back = true }: { view: Other; canvasId: string; back?: boolean }) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const inSheet = useContext(AskHostContext).in === 'sheet'
  return (
    <>
      <AskHeader title={t(TITLE[view])}>
        {back && (
          <HeaderAction data-ask-back="" onClick={backToAsk}>
            {t(canEdit && inSheet ? 'ask.back' : 'ask.log')}
          </HeaderAction>
        )}
      </AskHeader>
      <div
        data-ask-view={view}
        className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', inSheet && 'rounded-b-sheet')}
      >
        {view === 'comments' && <CommentsPanel />}
        {view === 'activity' && <AskActivity />}
        {view === 'memory' && <MemoryPanel />}
        {view === 'usage' && <UsagePanel canvasId={canvasId} />}
      </div>
    </>
  )
}
