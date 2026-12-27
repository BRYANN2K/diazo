import { useMemo, useRef } from 'react'
import { useKeepFocus } from '@/hooks/use-keep-focus'
import { openAskThread } from '../../lib/askField'
import { toWayBack } from '../../lib/askOpen'
import { askThreads } from '../../lib/askThreads'
import { useT } from '../../lib/i18n'
import { moveBetweenRows } from '../../lib/moveBetweenRows'
import { useStore } from '../../lib/store'
import { NothingYet } from '../runs/NothingYet'
import { RecentThread } from './AskStart'

/** All the conversations that the canvas keeps, the last to speak first. A press on one
 *  opens it, and the list gives it its place. */
export function AskPast({ canvasId }: { canvasId: string }) {
  const t = useT()
  const loaded = useStore((s) => s.canvas?.id === canvasId)
  const chat = useStore((s) => s.chat)
  const runs = useStore((s) => s.runs)
  const threads = useMemo(() => askThreads(chat), [chat])
  const boxRef = useRef<HTMLDivElement>(null)
  /* the oldest one leaves the log as somebody writes */
  useKeepFocus(boxRef, toWayBack)

  return (
    <div
      ref={boxRef}
      onKeyDown={moveBetweenRows('[data-ask-recent]')}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-2 pb-2"
    >
      {threads.map((thread) => (
        <RecentThread
          key={thread.id}
          thread={thread}
          runs={runs}
          onOpen={(e) => {
            openAskThread(canvasId, thread.id)
            /* as in Recent: after a key one goes on in the field, after a pointer on the canvas */
            if (e.detail === 0) useStore.getState().requestComposerFocus()
          }}
        />
      ))}
      {loaded && !threads.length && <NothingYet data-ask-past-empty="" title={t('ask.startReadTitle')} />}
    </div>
  )
}
