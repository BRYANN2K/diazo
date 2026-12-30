import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import type { AgentWork } from '../../shared/agentWork'
import { isSameAgent } from '../../shared/asks'
import { agentOn, drawingLock, elementCommentPosition, wasAsked } from '../../shared/comments'
import type { Mentionable } from '../../shared/personMentions'
import { commentFrameId } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import { useAskAction } from '../hooks/use-ask-action'
import { useCanvasOwner } from '../hooks/use-canvas-owner'
import { useWindowPlace } from '../hooks/use-window-place'
import { aboutComment, saidByColour, wordsOf } from '../lib/aboutComment'
import { useAgentWork } from '../lib/agentWork'
import { askedWork } from '../lib/askedRun'
import { authClient } from '../lib/auth'
import { copyCommentLink } from '../lib/commentLink'
import { useNoConnection } from '../lib/connection'
import { useLocale, useT } from '../lib/i18n'
import { keepComment, toldRows, useKept } from '../lib/keptComments'
import { gesture } from '../lib/gesture'
import { isComposingEnter, isTypingTarget } from '../lib/keys'
import { openWindow, useShownWindow } from '../lib/markWindow'
import { closeThread, useOpenThread } from '../lib/openThread'
import { besideComment } from '../lib/pinBox'
import { placeOf, useThings } from '../lib/pinPlaces'
import { useWhoWrote } from '../lib/presence'
import { solveComment, tellProblem } from '../lib/solveComment'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore } from '../lib/store'
import { useSolvedPins } from '../lib/solvedPins'
import { sendDraft, useDraft, writeDraft } from '../lib/threadDrafts'
import { timeAgo } from '../lib/time'
import { cn } from '../lib/utils'
import { AgentLine } from './AgentLine'
import { AskRunLine } from './AskRunLine'
import { ChangedLine } from './ChangedLine'
import { CommentQuestion } from './CommentQuestion'
import { FailureLine } from './FailureLine'
import { GoneLine } from './GoneLine'
import { MentionText, useAgentMention, useAuthors, useMentionPicker } from './MentionPicker'
import { NamedTextarea } from './NameTags'
import { OnlineButton } from './OnlineButton'
import { OnlyYou } from './OnlyYou'
import { OpenAgainButton } from './OpenAgainButton'
import { RoleMark } from './RoleMark'
import { AgentDidLine, SolvedBy } from './SolvedLines'
import { ThingLine } from './ThingLine'
import { Avatar } from './ui/avatar'
import { ControlScale } from './ui/control-scale'
import { IconButton } from './ui/icon-button'
import { CheckIcon, LinkIcon, XIcon } from './ui/icons'
import { Pressable } from './ui/pressable'
import { UnsentLine } from './UnsentLine'

/**
 * The thread of a comment, clicked or drawn, beside its pin: the thing it is about,
 * what was said, and one field to answer. Like the window for two words it is in the
 * px of the screen, over everything the canvas draws.
 */

const THREAD_W = 340
/* the field grows to six lines, then scrolls */
const FIELD_MAX = 126

/** The open thread, if it shows: its first comment, then its answers, oldest first. */
export function useThreadHere(): { root: ElementComment; thread: ElementComment[] } | null {
  const id = useOpenThread((s) => s.id)
  /* the window for two words comes first, also when a save failed after it closed */
  const isWriting = !!useShownWindow()
  const comments = useStore((s) => s.comments)
  const thread = useMemo(() => {
    const answers = comments.filter((c) => c.parentId === id)
    return [...comments.filter((c) => c.id === id), ...answers.sort((a, b) => a.at - b.at)]
  }, [comments, id])
  const [root] = thread
  return !root || root.id !== id || isWriting ? null : { root, thread }
}

interface ThreadProps {
  stage: RefObject<HTMLElement | null>
  /** in the foot of a phone, and not beside its pin */
  docked?: boolean
}

export function ThreadWindow({ stage, docked = false }: ThreadProps) {
  const here = useThreadHere()
  if (!here) return null
  return <Thread key={here.root.id} {...here} stage={stage} docked={docked} />
}

function Thread({
  root,
  thread,
  stage,
  docked,
}: ThreadProps & {
  root: ElementComment
  /** the first comment, then its answers, oldest first */
  thread: ElementComment[]
  docked: boolean
}) {
  const t = useT()
  const { locale } = useLocale()
  const box = useRef<HTMLDivElement>(null)
  const canvas = useStore((s) => s.canvas)
  const canComment = useStore(canCommentOpenCanvas)
  const work = useAgentWork().get(root.id)
  const isAsked = useStore((s) => !!askedWork(root, s.runs))
  useWindowPlace({ stage, root: box, width: THREAD_W, shape: root.id }, () => {
    const s = useStore.getState()
    const now = s.comments.find((c) => c.id === root.id)
    const place = !docked && s.canvas && now && placeOf(s.canvas, now)
    return place ? besideComment(place) : null
  })

  /* the keyboard goes in when it opened it */
  useEffect(() => {
    if (!useOpenThread.getState().byKeyboard) return
    const el = box.current
    ;(el?.querySelector<HTMLElement>('textarea') ?? el)?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    /* anything else one presses closes it, and does its own work */
    function onPress(e: PointerEvent) {
      const target = e.target as Element
      if (box.current?.contains(target)) return
      const s = useStore.getState()
      const isPan = e.button === 1 || s.panMode || s.tool === 'hand'
      if (isPan && stage.current?.contains(target)) return
      /* a pin says itself what its press does, and so does its menu */
      if (target.closest('[data-comment-pin], [role="menu"], [data-mention-list], [data-slot="toast"]')) return
      if (docked && (s.askSheetOpen || target.closest('[data-head-comments]'))) return
      /* with the pen on a phone, a finger on the page may be the first of two that move it:
         it is told when it lifts */
      if (docked && s.tool === 'mark' && e.pointerType === 'touch' && stage.current?.contains(target)) {
        const lifted = () => !gesture.pinching && closeThread()
        window.addEventListener('pointerup', lifted, { once: true })
        return
      }
      closeThread()
    }
    /* the focus may be on the pin, or on the page */
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      const target = e.target as Element
      if (box.current?.contains(target) || isTypingTarget(target)) return
      if (useStore.getState().commentDrag || target.closest?.('[role="menu"], [role="dialog"]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      closeThread({ giveBack: true })
    }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [stage, docked])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    /* the list of names takes its own keys (AnswerField) */
    if (e.nativeEvent.isComposing || isComposingEnter(e)) return e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      return closeThread({ giveBack: true })
    }
    if (e.key === 'Tab') return tabInside(e)
    /* the keys of the canvas are letters here, and ⌫ deletes nothing behind */
    if (!e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation()
  }

  /** Tab stays in the thread, as in a dialog, and goes round. */
  function tabInside(e: KeyboardEvent<HTMLDivElement>) {
    const stops = [...(box.current?.querySelectorAll<HTMLElement>('button, textarea') ?? [])].filter(
      (el) => !el.matches(':disabled, [tabindex="-1"]'),
    )
    const at = stops.indexOf(document.activeElement as HTMLElement)
    const next = at < 0 && e.shiftKey ? stops.length - 1 : at + (e.shiftKey ? -1 : 1)
    e.preventDefault()
    e.stopPropagation()
    stops[(next + stops.length) % stops.length]?.focus()
  }

  /* a finger that closes it leaves no keyboard on the pin: its tip would cover the page */
  const givesBack = (e: MouseEvent) => !docked || e.detail === 0

  const solving = useAskAction(canComment && !root.resolvedAt)
  /* it closes once the server has done it, unless one has closed it meanwhile */
  function solve(e: MouseEvent) {
    const giveBack = givesBack(e)
    solving.act(() =>
      solveComment(root.id).then(
        () => closeIfOpen(root.id, giveBack),
        (err: unknown) => {
          if (isOpenThread(root.id)) throw err
          tellProblem(err)
        },
      ),
    )
  }

  const isSolved = !!root.resolvedAt
  const draft = useDraft(root.id)
  const isDone = useSolvedPins((s) => s.ids.has(root.id))
  const authors = useAuthors(thread)
  /* what the ink says of it is in the place of its words, when nobody wrote any */
  const about = canvas && aboutComment(canvas, root, locale)
  /* a phone has no room for it beside the messages: it scrolls with them */
  const standing = (
    <AskRunLine comment={root} className="flex-none px-3 pb-3">
      {work && <AgentLine work={work} inThread onSayAgain={() => useOpenThread.setState({ naming: work.agent })} />}
    </AskRunLine>
  )
  return (
    <div
      ref={box}
      data-comment-ui=""
      data-comment-popover={root.id}
      role="dialog"
      aria-label={t('stage.thread', { name: root.from })}
      tabIndex={-1}
      className={cn(
        'flex cursor-default flex-col outline-none',
        docked ? 'min-h-0' : 'glass-strong absolute left-0 top-0 z-30 rounded-panel shadow-pop',
      )}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      /* the browser's own menu, to copy and paste */
      onContextMenu={(e) => e.stopPropagation()}
    >
      <div className={cn('flex flex-none items-center gap-1 border-b border-line pr-2 pl-3', docked ? 'h-13' : 'h-11')}>
        <ThingLine name={about?.name} frame={about?.frame} />
        {canComment && !isSolved && !root.onlyYou && (
          <OnlineButton size="sm" onClick={solve}>
            {t('stage.solve')}
          </OnlineButton>
        )}
        {isSolved && (
          <OpenAgainButton
            commentId={root.id}
            size="sm"
            /* the button goes away with the keyboard on it */
            onOpened={() => box.current?.focus({ preventScroll: true })}
          />
        )}
        {!root.onlyYou && (
          <IconButton aria-label={t('stage.copyCommentLink')} onClick={() => void copyCommentLink(root)}>
            <LinkIcon size={16} />
          </IconButton>
        )}
        <IconButton aria-label={t('common.close')} onClick={(e) => closeThread({ giveBack: givesBack(e) })}>
          <XIcon size={16} />
        </IconButton>
      </div>
      {solving.problem && <FailureLine className="flex-none px-3 pt-3 text-label">{solving.problem}</FailureLine>}
      <Messages
        root={root}
        thread={withoutTheReason(thread, work)}
        authors={authors}
        height={docked ? 'flex-1' : heightOf(!!work || isAsked)}
        standingIs={docked ? `${work?.is} ${isAsked}` : undefined}
      >
        {docked && standing}
      </Messages>
      {!docked && standing}
      {/* a black pin is no way to answer: the field is there for one more thing, or for words that wait in it */}
      {(!isDone || draft.text || draft.isMore) && (
        <div className="flex-none border-t border-line p-3">
          {root.onlyYou ? (
            <OnlyYou mark={root} />
          ) : canComment ? (
            <AnswerField root={root} authors={authors} docked={docked} />
          ) : (
            <ReadOnlyLine />
          )}
        </div>
      )}
    </div>
  )
}

const isOpenThread = (id: string) => useOpenThread.getState().id === id

/** Close a thread that was solved, unless one has closed it meanwhile. */
function closeIfOpen(id: string, giveBack = true) {
  if (isOpenThread(id)) closeThread({ giveBack })
}

/** An agent that stops leaves its reason in the thread too. The line under the messages says it. */
function withoutTheReason(thread: readonly ElementComment[], work: AgentWork | undefined) {
  const reason = work?.is === 'failed' ? work.request.failureReason : undefined
  if (!reason) return thread
  const said = thread.filter((c) => c.parentId && c.text === reason && isSameAgent(c.from, work?.agent)).at(-1)
  return said ? thread.filter((c) => c !== said) : thread
}

/** Beside its pin, the messages take what the window leaves, more so with a line under them. */
const heightOf = (isTight: boolean) =>
  isTight ? 'max-h-[min(320px,calc(100vh_-_400px))]' : 'max-h-[min(320px,calc(100vh_-_300px))]'

function Messages({
  root,
  thread,
  authors,
  height,
  standingIs,
  children,
}: {
  root: ElementComment
  thread: readonly ElementComment[]
  authors: readonly Mentionable[]
  height: string
  /** where the comment stands, when `children` say it: a change of it is brought in view */
  standingIs?: string
  /** what scrolls under the last message */
  children?: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  /* a long conversation opens, and grows, at its newest message */
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight })
    /* the wheel moves the messages when there are more than fit, else the canvas */
    el.toggleAttribute('data-stage-scroll', el.scrollHeight > el.clientHeight + 1)
  }, [thread.length, standingIs])
  return (
    <div ref={list} className={cn('min-h-0 overflow-y-auto', height)}>
      <ol className="m-0 flex list-none flex-col gap-3.5 p-3">
        {thread.map((c) => (
          <Message key={c.id} comment={c} isRoot={c === root} isThreadSolved={!!root.resolvedAt} authors={authors} />
        ))}
        {root.resolvedAt && (
          <li role="status" className="flex flex-col gap-1.5 text-label text-ink-2">
            <AgentDidLine comment={root} inThread className="text-body text-ink" />
            <span className="flex items-center gap-1.5">
              <CheckIcon size={14} />
              <SolvedBy comment={root} />
            </span>
          </li>
        )}
      </ol>
      {children}
    </div>
  )
}

function Message({
  comment,
  isRoot,
  isThreadSolved,
  authors,
}: {
  comment: ElementComment
  isRoot: boolean
  isThreadSolved: boolean
  authors: readonly Mentionable[]
}) {
  const t = useT()
  const who = useWhoWrote()(comment)
  /* an answer that asked by itself, from before an answer asked for its comment, was solved alone */
  const solvedAlone = !isRoot && !isThreadSolved && comment.resolvedAt && wasAsked(comment)
  const said = saidByColour(comment, t)
  const { locale } = useLocale()
  const shown = useStore((s) => wordsOf(s.canvas, comment, t, locale))
  /* the first comment is read without the thread, as the server does */
  const known = isRoot ? {} : { authors }
  const words = comment.text ? <MentionText comment={comment} byAgent={who === 'agent'} {...known} /> : shown
  return (
    <li className="flex gap-2.5">
      <Avatar aria-hidden name={comment.from} who={who} size={24} className="shadow-none" />
      <div className="min-w-0 flex-1">
        <div className="flex h-6 items-center gap-2 text-body">
          <span className="truncate font-medium text-ink">{comment.from}</span>
          <span className="ml-auto flex-none text-label text-ink-2">{timeAgo(comment.at)}</span>
        </div>
        {said && <div className="text-body font-medium text-ink">{said}</div>}
        <div className={cn('text-body break-words whitespace-pre-wrap text-ink', !comment.text && 'text-ink-2')}>
          {isRoot ? <RootWords root={comment}>{words}</RootWords> : words}
        </div>
        {comment.question && (
          <div className="mt-1.5 empty:hidden">
            <CommentQuestion asked={comment} inThread />
          </div>
        )}
        {isRoot && <UnsentWords id={comment.id} />}
        {isRoot && <GoneLine root={comment} className="mt-1.5" />}
        {isRoot && <ChangedLine root={comment} onSolved={() => closeIfOpen(comment.id)} className="mt-1.5" />}
        {solvedAlone && (
          <div className="mt-1 flex items-center gap-1 text-label font-medium text-ink">
            <CheckIcon size={12} />
            {comment.resolvedBy ?? agentOn(comment)}
          </div>
        )}
      </div>
    </li>
  )
}

/** The first words. Their author opens the window on them with a click, while nobody
 *  answered and no agent has them: the rule is the server's (`drawingLock`). */
function RootWords({ root, children }: { root: ElementComment; children: ReactNode }) {
  const t = useT()
  const canComment = useStore(canCommentOpenCanvas)
  const { data: session } = authClient.useSession()
  const isLocked = useStore((s) => !!lockNow(s, root.id, session?.user.id))
  if (!canComment || isLocked || root.onlyYou) return children

  function changeWords() {
    const s = useStore.getState()
    const now = s.comments.find((c) => c.id === root.id)
    /* somebody may have answered since it was drawn */
    if (!now || !s.canvas || lockNow(s, root.id, session?.user.id)) return
    const pageId = placeOf(s.canvas, now)?.pageId
    if (pageId) openWindow(keepComment(now, pageId, pointOnFrame(now)))
  }
  return (
    <Pressable
      layout="inline"
      data-own-words=""
      title={t('ink.changeWords')}
      onClick={changeWords}
      className="-mx-1 block w-[calc(100%_+_8px)] rounded-tick px-1 text-left text-body break-words whitespace-pre-wrap text-ink hover:bg-fill"
    >
      {children}
      <span className="sr-only">. {t('ink.changeWords')}</span>
    </Pressable>
  )
}

/** New words of one's own that the server does not have: where they are. What it refused opens
 *  the window, with what one can do about it. */
function UnsentWords({ id }: { id: string }) {
  const t = useT()
  const list = useKept((s) => s.list)
  const row = toldRows(
    list,
    useStore((s) => s.canvas?.id),
  ).find((one) => one.id === id)
  if (!row) return null
  const line = <UnsentLine kept={row.kept} className="text-label" />
  if (!row.failure) return <div className="mt-1">{line}</div>
  return (
    <Pressable
      layout="inline"
      data-unsent-words=""
      title={t('ink.changeWords')}
      className="mt-1 block text-left"
      onClick={() => openWindow(row.kept)}
    >
      {line}
    </Pressable>
  )
}

function lockNow({ comments, reviews }: ReturnType<typeof useStore.getState>, id: string, userId: string | undefined) {
  const root = comments.find((c) => c.id === id)
  if (!root) return 'author'
  return drawingLock(root, comments, reviews.find((r) => r.id === root.reviewId)?.status, userId)
}

/** Where the pin of a click is on its frame now, when its thing said it. */
function pointOnFrame(comment: ElementComment) {
  const { frameId, elementId } = comment
  const thing = frameId && elementId ? useThings.getState().byFrame[frameId]?.[elementId] : undefined
  return elementCommentPosition(comment, thing) ?? undefined
}

/** Who can only look reads who to ask. */
function ReadOnlyLine() {
  const t = useT()
  const owner = useCanvasOwner(useStore((s) => s.canvas?.id))
  return (
    <p data-thread-read-only="" className="m-0 text-body text-ink-2">
      {owner ? t('stage.readHereAsk', { name: owner }) : t('stage.readHere')}
    </p>
  )
}

function AnswerField({
  root,
  authors,
  docked,
}: {
  root: ElementComment
  authors: readonly Mentionable[]
  docked: boolean
}) {
  const { id } = root
  const t = useT()
  const { text, picked, sending, failed, isMore } = useDraft(id)
  const isOffline = useNoConnection()
  const field = useRef<HTMLTextAreaElement>(null)
  const canAskAgents = useStore(canEditOpenCanvas)
  const mentions = useMentionPicker({
    value: text,
    onChange: (next) => writeDraft(id, next),
    fieldRef: field,
    frameId: commentFrameId(root),
    initial: picked,
    onPicked: (next, names) => writeDraft(id, next, names),
    authors,
  })
  const agent = useAgentMention(text, mentions.picked(text))
  const send = () => void sendDraft(id, mentions.picked(text))

  /* "Say it again": what one adds after the name is an ask by that name, and nothing is asked yet */
  const naming = useOpenThread((s) => s.naming)
  const write = useEffectEvent((name: string) => {
    mentions.name(name)
    useOpenThread.setState({ naming: null })
  })
  useEffect(() => {
    if (naming) write(naming)
  }, [naming])

  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, FIELD_MAX)}px`
  }, [text])

  return (
    <ControlScale scale="page">
      <div className="relative">
        <NamedTextarea
          fieldRef={field}
          pieces={mentions.pieces}
          rows={1}
          data-stage-scroll={text.length > 200 || text.includes('\n') ? '' : undefined}
          /* 36px with one line; its words stop before the button */
          className={cn('block pr-18', docked ? 'py-3' : 'md:py-2.25')}
          aria-label={t('stage.replyLabel')}
          aria-invalid={failed || undefined}
          aria-describedby={failed ? 'thread-foot' : undefined}
          placeholder={t(isMore ? 'stage.sayMore' : canAskAgents ? 'stage.replyAskAgents' : 'stage.replyAskPeople')}
          value={text}
          onChange={(e) => {
            writeDraft(id, e.target.value)
            mentions.onCaret(e)
          }}
          {...mentions.fieldProps}
          onKeyDown={(e) => {
            if (mentions.onKeyDown(e)) return e.stopPropagation()
            if (e.key !== 'Enter' || e.shiftKey || isComposingEnter(e)) return
            e.preventDefault()
            e.stopPropagation()
            send()
          }}
        />
        <OnlineButton
          variant="action"
          size="sm"
          className={cn('absolute right-1', docked ? 'bottom-0.5' : 'bottom-1')}
          disabled={!text.trim() || sending}
          onClick={() => {
            send()
            /* the button goes off with the words, and one goes on typing */
            field.current?.focus()
          }}
        >
          {t('stage.send')}
        </OnlineButton>
        {mentions.list}
      </div>
      {failed && (
        <div
          id="thread-foot"
          role="alert"
          className="mt-2 flex items-center justify-between gap-2 text-label text-danger"
        >
          <span className="min-w-0">{t(isOffline ? 'common.noConnection' : 'stage.notSent')}</span>
          <OnlineButton
            size="sm"
            onClick={() => {
              field.current?.focus()
              send()
            }}
          >
            {t('ink.tryAgain')}
          </OnlineButton>
        </div>
      )}
      {agent && !failed && (
        <div className="mt-2 flex min-w-0 items-center gap-1 text-label font-medium text-ink">
          <RoleMark role={{ name: agent }} size={13} />
          <span className="truncate">{t('stage.willPickUp', { name: agent })}</span>
        </div>
      )}
    </ControlScale>
  )
}
