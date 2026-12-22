import { useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { isOpenPlan } from '../../../shared/chat'
import { attachImages, enterAskField, sendAsk, showAskThread, useAskField } from '../../lib/askField'
import { askThreads, threadToOpen, waitingAsk } from '../../lib/askThreads'
import { authClient } from '../../lib/auth'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore, type AskView } from '../../lib/store'
import { useKeepFocus } from '@/hooks/use-keep-focus'
import { CommentsPanel } from '../CommentsPanel'
import { MemoryPanel } from '../MemoryPanel'
import { useAllowance } from '../TeamAllowance'
import { UsagePanel } from '../UsagePanel'
import { AskActivity } from './AskActivity'
import { AskField } from './AskField'
import { AskHeader, HeaderAction } from './AskParts'
import { AskStart } from './AskStart'
import { AskThread } from './AskThread'
import { AskWork } from './AskWork'

export interface AskPanelProps {
  canvasId: string
  onClose: () => void
  /** opens Connect AI (an editor's only) */
  onConnect?: () => void
}

/** What the panel shows: people who cannot edit read the conversation and the
 *  comments, nothing else. */
export function useAskView(): AskView {
  return useStore((s) => (canEditOpenCanvas(s) || s.askView === 'ask' ? s.askView : 'comments'))
}

/**
 * Ask (mockup 06): one conversation with the agent and the one field under
 * it. The agents' tasks, the comments, the activity, Memory and the usage are
 * views of the same panel, opened from the bar's "…" menu, each with its way
 * back. Its host gives it a surface: the sheet above the bar, or a phone's.
 */
export function AskPanel({ canvasId, onClose, onConnect }: AskPanelProps) {
  const view = useAskView()
  if (view === 'ask')
    return <Conversation canvasId={canvasId} onClose={onClose} {...(onConnect ? { onConnect } : {})} />
  return <OtherView view={view} canvasId={canvasId} onClose={onClose} />
}

/* ---- the conversation ---- */

const focusField = () => useStore.getState().requestComposerFocus()

function Conversation({ canvasId, onClose, onConnect }: AskPanelProps) {
  const t = useT()
  const loaded = useStore((s) => s.canvas?.id === canvasId)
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
  return (
    <div ref={boxRef} className="relative flex min-h-0 flex-auto flex-col" {...drop.handlers}>
      <AskHeader title={t('editor.askHeading')} onClose={onClose}>
        {thread && (
          <HeaderAction
            data-ask-new=""
            onClick={() => {
              showAskThread(null)
              focusField()
            }}
          >
            {t('ask.newThread')}
          </HeaderAction>
        )}
      </AskHeader>
      {thread ? (
        <AskThread key={thread.id} thread={thread} runs={runs} meId={session?.user.id} />
      ) : (
        <AskStart
          canvasId={canvasId}
          threads={threads}
          runs={runs}
          onAsk={(text) => void sendAsk({ canvasId, text, allowance, suggested: true })}
        />
      )}
      {canComment ? (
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

const TITLE: Record<Exclude<AskView, 'ask'>, PlainMessageKey> = {
  work: 'ask.tasks',
  comments: 'panels.activityComments',
  activity: 'editor.agentActivity',
  memory: 'editor.memory',
  usage: 'usage.tab',
}

function OtherView({
  view,
  canvasId,
  onClose,
}: {
  view: Exclude<AskView, 'ask'>
  canvasId: string
  onClose: () => void
}) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  return (
    <>
      <AskHeader title={t(TITLE[view])} onClose={onClose}>
        <HeaderAction
          data-ask-back=""
          onClick={() => {
            useStore.getState().setAskView('ask')
            focusField()
          }}
        >
          {t(canEdit ? 'ask.back' : 'ask.log')}
        </HeaderAction>
      </AskHeader>
      <div data-ask-view={view} className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-sheet">
        {view === 'work' && <AskWork canvasId={canvasId} />}
        {view === 'comments' && <CommentsPanel />}
        {view === 'activity' && <AskActivity />}
        {view === 'memory' && <MemoryPanel />}
        {view === 'usage' && <UsagePanel canvasId={canvasId} />}
      </div>
    </>
  )
}
