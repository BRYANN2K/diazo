import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, type FocusEvent, type ReactNode } from 'react'
import { recall, remember, useKept } from '../hooks/use-kept'
import { useIsMobile } from '../hooks/use-mobile'
import { useUnsentHere } from '../hooks/use-open-threads'
import { authClient } from '../lib/auth'
import { useShownRow } from '../lib/commentRow'
import { pageThreads, threadState, type CommentThreadGroup, type ThreadState } from '../lib/comments'
import { goToPlace } from '../lib/goToComment'
import { useT } from '../lib/i18n'
import {
  commentOf,
  forgetUnread,
  keptView,
  placeOfKept,
  useKept as useKeptComments,
  type Kept,
  type Unread,
} from '../lib/keptComments'
import { openWindow } from '../lib/markWindow'
import { pointing } from '../lib/pointedComment'
import { useSolvedHere } from '../lib/solveComment'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { useDrafts } from '../lib/threadDrafts'
import { commentFrameId } from '../../shared/reviewInk'
import { LINE, LineWords, OpenRow, Row, RowWords, SolvedRow, ThingAndFrame } from './CommentRow'
import { UnsentLine } from './UnsentLine'
import { Button } from './ui/button'
import { Pressable } from './ui/pressable'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'

const TABS = [
  { state: 'open', label: 'stage.filterOpen' },
  { state: 'resolved', label: 'stage.filterSolved' },
] as const

/** Every comment of the page in view: the open ones, and the solved ones in a tab of their own.
 *  A click on an open line goes to the comment and opens its thread; a solved one unfolds. */
export function CommentsPanel({
  filter,
  onFilter: setFilter,
}: {
  filter: ThreadState
  onFilter: (next: ThreadState) => void
}) {
  const t = useT()
  const canvas = useStore((s) => s.canvas)
  const threads = useThreadsByTab()
  const unsent = useUnsentHere()
  const unread = useKeptComments((s) => s.unread).filter((one) => one.canvasId === canvas?.id)
  const [unfolded, setUnfolded] = useKept<readonly string[]>('comments unfolded', [])
  const counts = { open: threads.open.length + unsent.length, resolved: threads.resolved.length }

  /* a line that somebody asked for is in one of the two tabs */
  const row = useShownRow((s) => s.row)
  const tab = TABS.find(({ state }) => threads[state].some(({ root }) => root.id === row?.id))?.state
  const showTab = useEffectEvent(setFilter)
  useEffect(() => {
    if (row && tab) showTab(tab)
  }, [row, tab])

  const list = useListPlace(filter)
  const fold = (id: string) => setUnfolded((now) => (now.includes(id) ? now.filter((one) => one !== id) : [...now, id]))

  const isEmpty = filter === 'open' ? counts.open + unread.length === 0 : counts.resolved === 0
  return (
    <Tabs
      value={filter}
      onValueChange={(next) => setFilter(next as ThreadState)}
      className="min-h-0 flex-1 flex-col gap-0"
    >
      <TabsList variant="line" aria-label={t('stage.commentFilter')} className="mx-4 flex-none">
        {TABS.map(({ state, label }) => (
          <TabsTrigger key={state} value={state} data-comments-tab={state} className="tabular-nums">
            {`${t(label)} ${counts[state]}`}
          </TabsTrigger>
        ))}
      </TabsList>
      {TABS.map(({ state }) => (
        <TabsContent
          key={state}
          value={state}
          tabIndex={-1}
          className="min-h-0 overflow-y-auto overscroll-contain pt-2 pb-2"
          {...(state === filter ? list : {})}
        >
          {isEmpty && <Nothing filter={filter} solved={counts.resolved} />}
          {state === 'open' ? (
            <>
              {unread.map((one) => (
                <UnreadRow key={one.key} one={one} />
              ))}
              {unsent.map(({ kept }) => (
                <UnsentRow key={kept.key} kept={kept} />
              ))}
              {threads.open.map((thread) => (
                <OpenRow key={thread.root.id} thread={thread} />
              ))}
            </>
          ) : (
            threads.resolved.map((thread) => (
              <SolvedRow
                key={thread.root.id}
                thread={thread}
                isUnfolded={unfolded.includes(thread.root.id)}
                onFold={() => fold(thread.root.id)}
              />
            ))
          )}
        </TabsContent>
      ))}
    </Tabs>
  )
}

/** The threads of the page in view, in the tab each one is in. One that somebody else solves
 *  while there are words in its field stays with the open ones, until they are gone. */
function useThreadsByTab(): Record<ThreadState, CommentThreadGroup[]> {
  const comments = useStore((s) => s.comments)
  const canvas = useStore((s) => s.canvas)
  const activePageId = useStore((s) => s.activePageId)
  const canComment = useStore(canCommentOpenCanvas)
  const solvedHere = useSolvedHere((s) => s.ids)
  const threads = useMemo(() => pageThreads(comments, canvas, activePageId), [comments, canvas, activePageId])
  /* who has words, and not the words: a letter in one field draws no other line again */
  const withWords = useDrafts((s) =>
    Object.keys(s.of)
      .filter((id) => s.of[id]?.text.trim())
      .join(' '),
  )
  return useMemo(() => {
    const drafts = new Set(withWords.split(' '))
    /* its field is there once somebody answered */
    const stays = ({ root, replies }: CommentThreadGroup) =>
      canComment && replies.length > 0 && drafts.has(root.id) && !solvedHere.has(root.id)
    const tabOf = (thread: CommentThreadGroup) => (stays(thread) ? 'open' : threadState(thread))
    return {
      open: threads.filter((thread) => tabOf(thread) === 'open'),
      resolved: threads.filter((thread) => tabOf(thread) === 'resolved'),
    }
  }, [threads, withWords, canComment, solvedHere])
}

/** The list gives its place each time one picks something. It comes back where it was: as far
 *  down, and with the keyboard on the same line when a key opened it. */
function useListPlace(filter: ThreadState) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = recall<number>(`comments scroll ${filter}`) ?? 0
  }, [filter])
  useEffect(() => {
    const section = box.current?.closest<HTMLElement>('[data-right-panel]')
    const was = recall<string>('comments focus')
    if (!section || !was) return
    const onFocus = (e: globalThis.FocusEvent) => {
      if (e.target !== section || !section.matches(':focus-visible') || useShownRow.getState().row) return
      section.querySelector<HTMLElement>(was)?.focus({ preventScroll: true })
    }
    section.addEventListener('focus', onFocus)
    return () => section.removeEventListener('focus', onFocus)
  }, [])
  return {
    ref: box,
    onScroll: () => box.current && remember(`comments scroll ${filter}`, box.current.scrollTop),
    onFocus: (e: FocusEvent<HTMLElement>) => {
      const { commentRow, rowReply } = (e.target as HTMLElement).dataset
      if (commentRow) remember('comments focus', `[data-comment-row="${CSS.escape(commentRow)}"]`)
      if (rowReply) remember('comments focus', `[data-row-reply="${CSS.escape(rowReply)}"]`)
    },
  }
}

/** A tab with nothing in it says why, and what one can do. */
function Nothing({ filter, solved }: { filter: ThreadState; solved: number }) {
  const t = useT()
  const isPhone = useIsMobile()
  const canComment = useStore(canCommentOpenCanvas)
  if (filter === 'resolved')
    return <EmptyTab title={t('stage.nothingSolved')}>{canComment && t('stage.nothingSolvedHow')}</EmptyTab>
  if (solved > 0) return <EmptyTab title={t('stage.nothingOpen')}>{t('stage.allSolved', { count: solved })}</EmptyTab>

  function takeMark() {
    const { setTool, setAskSheetOpen } = useStore.getState()
    /* the sheet of a phone is over the page */
    setAskSheetOpen(false)
    /* its keys are the canvas's now */
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setTool('mark')
  }
  return (
    <EmptyTab
      title={t('stage.noComments')}
      action={
        canComment && (
          <Button size="sm" data-add-comment="" onClick={takeMark}>
            {t('stage.addComment')}
          </Button>
        )
      }
    >
      {canComment && t(isPhone ? 'stage.noCommentsTap' : 'stage.noCommentsHow')}
    </EmptyTab>
  )
}

function EmptyTab({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div data-comments-empty="" className="flex flex-col items-start gap-0.5 px-4 py-2 text-label">
      <span className="font-medium text-ink">{title}</span>
      {children && <span className="text-ink-2">{children}</span>}
      {action && <span className="mt-2">{action}</span>}
    </div>
  )
}

/** A comment that is in this browser and not on the server: who, when and the words, as for
 *  the others, then where it is. A click goes to its pin and opens its window. */
function UnsentRow({ kept }: { kept: Kept }) {
  const { data: session } = authClient.useSession()
  const root = commentOf(kept, session?.user.name ?? '')
  const frame = useStore((s) => s.canvas?.frames.find((f) => f.id === commentFrameId(root)))
  function open() {
    const place = placeOfKept(kept)
    /* a phone's sheet is over the page: its window is in the foot */
    useStore.getState().setAskSheetOpen(false)
    if (place) goToPlace(place)
    openWindow(kept)
  }
  return (
    <Row>
      <Pressable layout="inline" data-unsent-row={kept.key} onClick={open} {...pointing(root.id)} className={LINE}>
        <LineWords from={root.from} who="you" at={root.at}>
          <RowWords root={root} mine={{ picked: keptView(kept).picked }} className="line-clamp-3 text-ink" />
          <ThingAndFrame root={root} frame={frame} />
          <UnsentLine kept={kept} />
        </LineWords>
      </Pressable>
    </Row>
  )
}

/** Words that another version of the app kept, and that this one cannot send. */
function UnreadRow({ one }: { one: Unread }) {
  const t = useT()
  return (
    <Row data-unread-comment="" className="flex flex-col gap-1.5 py-3">
      <span className="text-danger">{t('ink.unreadTitle')}</span>
      {one.words && <span className="break-words whitespace-pre-wrap text-ink">{one.words}</span>}
      <span className="flex gap-2">
        {one.words && (
          <Button size="sm" onClick={() => void navigator.clipboard.writeText(one.words).catch(console.error)}>
            {t('common.copy')}
          </Button>
        )}
        <Button size="sm" variant="danger" onClick={() => forgetUnread(one)}>
          {t('common.delete')}
        </Button>
      </span>
    </Row>
  )
}
