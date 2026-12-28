import { useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useKept } from '../hooks/use-kept'
import { useUnsentHere } from '../hooks/use-open-threads'
import { commentFrameId } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import { saidByColour, wordsOf } from '../lib/aboutComment'
import { placeOf } from '../lib/pinPlaces'
import { pointing } from '../lib/pointedComment'
import { useWhoWrote } from '../lib/presence'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { useAgentWork } from '../lib/agentWork'
import { api } from '../lib/api'
import { posthog } from '../lib/posthog'
import { timeAgo } from '../lib/time'
import { isComposingEnter, keepEscape } from '../lib/keys'
import { pageThreads, threadState, type CommentThreadGroup, type ThreadState } from '../lib/comments'
import { hasNoConnection, useNoConnection } from '../lib/connection'
import {
  commentOf,
  keptView,
  forgetUnread,
  placeOfKept,
  toldRows,
  useKept as useKeptComments,
  type Kept,
  type Unread,
} from '../lib/keptComments'
import { openWindow } from '../lib/markWindow'
import { authClient } from '../lib/auth'
import { AgentLine } from './AgentLine'
import { AskRunLine } from './AskRunLine'
import { GoneLine } from './GoneLine'
import { OnlineButton } from './OnlineButton'
import { OpenAgainButton } from './OpenAgainButton'
import { UnsentLine } from './UnsentLine'
import { cn } from '@/lib/utils'
import { Avatar } from './ui/avatar'
import { Button } from './ui/button'
import { PanelBody } from './ui/panel'
import { Pressable } from './ui/pressable'
import { CheckIcon, LinkIcon } from './ui/icons'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { ContextMenuRow } from './ContextMenuRow'
import { MentionText, useAuthors, useMentionPicker } from './MentionPicker'
import { NamedInput } from './NameTags'
import { copyCommentLink } from '../lib/commentLink'
import { useShownRow } from '../lib/commentRow'
import { Disclosure } from './ui/collapsible'
import { AskHostContext } from './ask/AskParts'
import { reportLimit } from '../lib/agentUi'
import { useLocale, useT } from '../lib/i18n'

const emptyNote = 'px-4 py-6 text-center text-label text-ink-faint'

/** Every comment thread on the current page — pinned to a frame or to the
 *  canvas itself — open ones first. Clicking a thread flies to its pin and
 *  opens it; replying and resolving work from here too, so a review pass
 *  never has to hunt pins across the canvas. */
export function CommentsPanel({
  filter,
  onFilter: setFilter,
}: {
  filter: ThreadState
  onFilter: (next: ThreadState) => void
}) {
  const comments = useStore((s) => s.comments)
  const canvas = useStore((s) => s.canvas)
  const activePageId = useStore((s) => s.activePageId)
  const t = useT()

  const threads = useMemo(() => pageThreads(comments, canvas, activePageId), [comments, canvas, activePageId])
  const counts = { open: 0, resolved: 0 }
  for (const thread of threads) counts[threadState(thread)] += 1
  const shown = threads.filter((thread) => threadState(thread) === filter)

  /* a line that somebody asked for is in one of the two tabs */
  const row = useShownRow((s) => s.row)
  const wanted = threads.find((thread) => thread.root.id === row?.id)
  const tab = wanted && threadState(wanted)
  const showTab = useEffectEvent(setFilter)
  useEffect(() => {
    if (row && tab) showTab(tab)
  }, [row, tab])

  const unsent = useUnsentHere()
  const unread = useKeptComments((s) => s.unread).filter((one) => one.canvasId === canvas?.id)
  counts.open += unsent.length

  if (threads.length + unsent.length + unread.length === 0) {
    return (
      <PanelBody className="py-2">
        <div className={emptyNote}>{t('stage.noComments')}</div>
      </PanelBody>
    )
  }

  return (
    <PanelBody className="pb-2">
      {/* the same quiet segmented switch as the panel's own tabs */}
      <div role="group" aria-label={t('stage.commentFilter')} className="flex gap-0.5 px-3 pt-2 pb-1">
        <FilterTab active={filter === 'open'} count={counts.open} onClick={() => setFilter('open')}>
          {t('stage.filterOpen')}
        </FilterTab>
        <FilterTab active={filter === 'resolved'} count={counts.resolved} onClick={() => setFilter('resolved')}>
          {t('stage.filterResolved')}
        </FilterTab>
      </div>
      {filter === 'open' && unread.map((one) => <UnreadRow key={one.key} one={one} />)}
      {filter === 'open' && unsent.map(({ kept }) => <UnsentRow key={kept.key} kept={kept} />)}
      {shown.length === 0 && (filter === 'resolved' || unsent.length + unread.length === 0) ? (
        <div className={emptyNote}>{t(filter === 'open' ? 'stage.noOpenThreads' : 'stage.noResolvedThreads')}</div>
      ) : (
        shown.map((thread) => <ThreadRow key={thread.root.id} thread={thread} />)
      )}
    </PanelBody>
  )
}

function FilterTab({
  active,
  count,
  children,
  onClick,
}: {
  active: boolean
  count: number
  children: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex h-[26px] items-center gap-1.5 rounded-row px-2 text-label transition-colors',
        active ? 'bg-paper-deep font-medium text-ink' : 'text-ink-soft hover:bg-sub hover:text-ink',
      )}
    >
      {children}
      <span className={cn('text-caption tabular-nums', active ? 'text-ink-soft' : 'text-ink-faint')}>{count}</span>
    </button>
  )
}

/** A comment that is in this browser and not on the server: who, when and the words, as for
 *  the others, then where it is. A click goes to its pin and opens its window. */
function UnsentRow({ kept }: { kept: Kept }) {
  const { data: session } = authClient.useSession()
  const root = commentOf(kept, session?.user.name ?? '')
  const t = useT()
  function open() {
    const place = placeOfKept(kept)
    if (place) useStore.getState().requestFlyToPoint(place.point.x, place.point.y)
    /* a phone's sheet is over the page: its window is in the foot */
    useStore.getState().setAskSheetOpen(false)
    openWindow(kept)
  }
  return (
    <div className="mx-1.5 py-1">
      <Pressable
        layout="inline"
        data-unsent-row={kept.key}
        title={t('stage.goToPin')}
        onClick={open}
        {...pointing(root.id)}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-[2px] rounded-control px-1.5 py-2 text-left text-label hover:bg-sub"
      >
        <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
          <Avatar aria-hidden name={root.from} who="you" size={18} className="shadow-none" />
          <b title={root.from} className="truncate font-medium text-ink">
            {root.from}
          </b>
        </span>
        <span className="text-caption text-ink-faint tabular-nums">{timeAgo(root.at)}</span>
        <span className="col-span-2 line-clamp-3 min-w-0 pl-[22px] break-words text-ink-soft">
          <RowWords root={root} mine={{ picked: keptView(kept).picked }} />
        </span>
        <UnsentLine kept={kept} className="col-span-2 pl-[22px] text-caption" />
      </Pressable>
    </div>
  )
}

/** Words that another version of the app kept, and that this one cannot send. */
function UnreadRow({ one }: { one: Unread }) {
  const t = useT()
  return (
    <div data-unread-comment="" className="mx-3 my-2 flex flex-col gap-1.5 text-label">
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
    </div>
  )
}

/** One thread, in the same shape as a task row: who and when on the first
 *  line, the comment under it, then where it is pinned and how many replies.
 *  Open threads carry a reply field and a Resolve action. */
function ThreadRow({ thread }: { thread: CommentThreadGroup }) {
  const { root, frame } = thread
  const resolved = threadState(thread) === 'resolved'
  /* a view link reads threads; it neither replies nor resolves */
  const canComment = useStore(canCommentOpenCanvas)
  const t = useT()
  const inColumn = useContext(AskHostContext).in === 'column'
  const [draft, setDraft] = useKept(`reply ${root.id}`, '')
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const isOffline = useNoConnection()
  const fieldRef = useRef<HTMLInputElement>(null)
  const authors = useAuthors(useMemo(() => [root, ...thread.replies], [root, thread.replies]))
  const mentions = useMentionPicker({
    value: draft,
    onChange: setDraft,
    fieldRef,
    frameId: commentFrameId(root),
    keep: `reply ${root.id} people`,
    authors,
  })

  /* fly to the pin (its frame, or its point on the canvas) and pop it — the
     pin shows the whole conversation, this row is the index entry */
  const goToThread = (from: HTMLElement, byKeyboard: boolean, naming?: string) => {
    const s = useStore.getState()
    /* a phone's sheet is over the page, and the thread opens in the foot */
    s.setAskSheetOpen(false)
    const place = s.canvas && placeOf(s.canvas, root)
    if (root.frameId) {
      s.select(root.frameId)
      s.requestFlyTo(root.frameId)
    } else if (place) {
      s.select(null)
      s.requestFlyToPoint(place.point.x, place.point.y)
    }
    if (!resolved) s.requestOpenThread(root.id, { from, byKeyboard, naming })
  }

  async function reply() {
    const text = draft.trim()
    if (!text || sending) return
    if (hasNoConnection()) return setFailed(true)
    setSending(true)
    setFailed(false)
    try {
      await api.replyComment(root.id, text, mentions.picked(text))
      posthog.capture('element_comment_replied')
      setDraft((current) => (current === draft ? '' : current))
    } catch (err) {
      setFailed(true)
      reportLimit(err)
    } finally {
      setSending(false)
    }
  }

  const whoOf = useWhoWrote()
  const who = whoOf(root)
  const work = useAgentWork().get(root.id)
  const kept = useKeptComments((s) => s.list)
  const unsent = toldRows(kept, root.canvasId).find((row) => row.id === root.id)

  function resolve() {
    api
      .resolveComment(root.id)
      .then(() => posthog.capture('element_comment_resolved'))
      .catch(reportLimit)
  }

  const line = useRef<HTMLDivElement>(null)
  const shownRow = useShownRow((s) => (s.row?.id === root.id ? s.row : null))
  useEffect(() => {
    if (!shownRow) return
    /* after the list itself, which takes the keyboard as it opens (lib/askOpen.ts) */
    const frame = requestAnimationFrame(() => {
      line.current?.scrollIntoView({ block: 'nearest' })
      if (shownRow.byKeyboard) line.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [shownRow])

  return (
    <div data-thread-row="" className="mx-1.5 py-1">
      <ContextMenu>
        {/* a resolved thread has no pin for a link to open */}
        <ContextMenuTrigger asChild disabled={resolved}>
          <div
            ref={line}
            data-comment-row={root.id}
            aria-current={shownRow ? true : undefined}
            role="button"
            tabIndex={0}
            title={frame ? t('stage.goToFrame', { name: frame.name }) : t('stage.goToPin')}
            onClick={(e) => goToThread(e.currentTarget, false)}
            {...pointing(root.id)}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                goToThread(e.currentTarget, true)
              }
            }}
            className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-[2px] rounded-control px-1.5 py-2 text-label hover:bg-sub focus-visible:bg-sub focus-visible:outline-none aria-current:bg-sub"
          >
            <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
              <Avatar aria-hidden name={root.from} who={who} size={18} className="shadow-none" />
              <b title={root.from} className="truncate font-medium text-ink">
                {root.from}
              </b>
            </span>
            <span className="text-caption text-ink-faint tabular-nums">{timeAgo(root.at)}</span>
            {/* open threads clamp (the pin shows the whole conversation); a
            resolved one has no pin to open, so it reads in full here */}
            <span className={cn('col-span-2 min-w-0 break-words pl-[22px] text-ink-soft', !resolved && 'line-clamp-3')}>
              <RowWords root={root} byAgent={who === 'agent'} />
            </span>
            {unsent && <UnsentLine kept={unsent.kept} className="col-span-2 pl-[22px] text-caption" />}
            {(frame || resolved) && (
              <span className="col-span-2 flex min-w-0 items-center gap-[7px] pl-[22px] text-caption text-ink-faint in-data-right-column:flex-wrap in-data-right-column:gap-y-0">
                {resolved && (
                  <span className="grid size-3 flex-none place-items-center rounded-tick bg-ink text-paper">
                    <CheckIcon className="size-[8px]" strokeWidth={2.4} />
                  </span>
                )}
                {frame && (
                  <span className="max-w-full min-w-0 truncate" title={frame.name}>
                    {frame.name}
                  </span>
                )}
                {resolved && root.resolvedBy && (
                  <span className="min-w-0 truncate in-data-right-column:break-words in-data-right-column:whitespace-normal">
                    {frame ? '· ' : ''}
                    {t('stage.resolvedBy', { name: root.resolvedBy })}
                  </span>
                )}
              </span>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent onEscapeKeyDown={keepEscape}>
          <ContextMenuRow
            icon={<LinkIcon />}
            label={t('stage.copyCommentLink')}
            onSelect={() => void copyCommentLink(root)}
          />
        </ContextMenuContent>
      </ContextMenu>
      <AskRunLine comment={root} className="py-1 pr-1.5 pl-[28px]">
        {work && <AgentLine work={work} authors={authors} onSayAgain={(from) => goToThread(from, true, work.agent)} />}
      </AskRunLine>
      <GoneLine root={root} className="pt-0.5 pr-1.5 pb-1 pl-[28px]" />
      {resolved && thread.replies.length > 0 && (
        <Disclosure
          label={t('stage.replies', { count: thread.replies.length })}
          className="py-1 pr-1.5 pl-[28px] text-label text-ink-soft"
        >
          <ol className="space-y-3" aria-label={t('stage.resolvedReplies')}>
            {thread.replies.map((reply) => (
              <li key={reply.id}>
                <div className="flex items-center justify-between gap-2">
                  <span title={reply.from} className="truncate font-medium text-ink">
                    {reply.from}
                  </span>
                  <span className="shrink-0 text-caption text-ink-faint">{timeAgo(reply.at)}</span>
                </div>
                <p className="whitespace-pre-wrap break-words">
                  <MentionText comment={reply} byAgent={whoOf(reply) === 'agent'} authors={authors} />
                </p>
              </li>
            ))}
          </ol>
        </Disclosure>
      )}
      {resolved && (
        <div className="flex pb-1 pl-[28px] empty:hidden">
          <OpenAgainButton commentId={root.id} variant="bare" className="-ml-2 font-normal" />
        </div>
      )}
      {!resolved && canComment && (
        <div className="flex items-center gap-1.5 py-1 pr-1.5 pl-[28px] in-data-right-column:flex-wrap in-data-right-column:pl-1.5 in-data-right-column:justify-end">
          <div className="relative min-w-0 flex-1 in-data-right-column:basis-full">
            <NamedInput
              fieldRef={fieldRef}
              pieces={mentions.pieces}
              className="h-7"
              placeholder={t(inColumn ? 'stage.replyColumnPlaceholder' : 'stage.replyPanelPlaceholder')}
              aria-label={t('stage.replyTo', { name: root.from })}
              value={draft}
              disabled={sending}
              onChange={(e) => {
                setDraft(e.target.value)
                mentions.onCaret(e)
              }}
              {...mentions.fieldProps}
              onKeyDown={(e) => {
                if (mentions.onKeyDown(e)) return
                if (e.key === 'Enter' && !isComposingEnter(e)) void reply()
              }}
            />
            {mentions.list}
          </div>
          <OnlineButton
            variant="bare"
            className="flex-none gap-1 font-normal"
            title={t('stage.markResolved')}
            onClick={resolve}
          >
            <CheckIcon className="size-3.5" />
            {t('stage.resolve')}
          </OnlineButton>
        </div>
      )}
      {failed && (
        <div className="pl-[28px] text-caption text-danger">
          {t(isOffline ? 'common.noConnection' : 'stage.replyFailed')}
        </div>
      )}
    </div>
  )
}

/** What a row says: its words, else what it is about. */
function RowWords({
  root,
  ...by
}: {
  root: ElementComment
  byAgent?: boolean
  mine?: { picked: readonly string[] | undefined }
}) {
  const t = useT()
  const { locale } = useLocale()
  const words = useStore((s) => wordsOf(s.canvas, root, t, locale))
  const said = saidByColour(root, t)
  return (
    <>
      {said && <span className="font-medium text-ink">{said} </span>}
      {root.text.trim() ? <MentionText comment={root} {...by} /> : words}
    </>
  )
}
