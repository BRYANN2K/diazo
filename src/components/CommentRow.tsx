import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { canvasPages } from '../../shared/pages'
import type { AgentWork } from '../../shared/agentWork'
import type { Mentionable } from '../../shared/personMentions'
import { commentFrameId } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import { useAskAction } from '../hooks/use-ask-action'
import { aboutComment, saidByColour, wordsOf } from '../lib/aboutComment'
import { useAgentWork } from '../lib/agentWork'
import { lastHereWords } from '../lib/askAgent'
import { useShownRow } from '../lib/commentRow'
import { useClock } from '../lib/clock'
import type { CommentThreadGroup } from '../lib/comments'
import { useNoConnection } from '../lib/connection'
import { failureWords } from '../lib/failureWords'
import { goToComment } from '../lib/goToComment'
import { goToThread } from '../lib/goToThread'
import { useIsGone } from '../lib/goneThing'
import { useLocale, useT } from '../lib/i18n'
import { toldRows, useKept } from '../lib/keptComments'
import { isComposingEnter } from '../lib/keys'
import { pointing } from '../lib/pointedComment'
import { WHO_COLOR, useWhoWrote, type Who } from '../lib/presence'
import { solveComment, tellProblem } from '../lib/solveComment'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { sendDraft, useDraft, writeDraft } from '../lib/threadDrafts'
import { cn } from '../lib/utils'
import { AgentLine } from './AgentLine'
import { AskRunLine } from './AskRunLine'
import { ChangedLine } from './ChangedLine'
import { CommentMenuContent, openMenuByKey } from './CommentMenu'
import { CommentQuestion, shownQuestion } from './CommentQuestion'
import { FailureLine } from './FailureLine'
import { GoneLine } from './GoneLine'
import { MentionText, useAuthors, useMentionPicker } from './MentionPicker'
import { NamedTextarea } from './NameTags'
import { OnlineButton } from './OnlineButton'
import { OnlyYou } from './OnlyYou'
import { OpenAgainButton } from './OpenAgainButton'
import { AgentDidLine, useTakenIdea } from './SolvedLines'
import { faceLetters } from './ui/avatar'
import { Button } from './ui/button'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from './ui/icons'
import { Pressable } from './ui/pressable'
import { RowMark } from './ui/row-mark'
import { UnsentLine } from './UnsentLine'

/* One comment in the list: the pin of whoever wrote it, who and when, the words, then the
   thing and its frame. An open one leads to its thread, a solved one unfolds in its place. */

/* what is under a line starts where its words do */
const UNDER = 'pl-[34px]'
/* the field grows to four lines, then scrolls */
const FIELD_MAX = 82
const MINUTE = 60_000

/** "3h ago" today, "yesterday", then its date. A list has many, and a date is slow to write:
 *  the words are made again when the age may read otherwise, and not at each second. */
function useWhen(at: number): string {
  const t = useT()
  const age = Number(
    useClock((now) => {
      const passed = Math.max(0, now - at)
      return String(passed - (passed % (passed < MINUTE ? 1000 : MINUTE)))
    }),
  )
  return useMemo(() => lastHereWords(at, at + age, t), [at, age, t])
}

/** When something was said. */
export const When = ({ at }: { at: number }) => <span className="flex-none text-ink-2">{useWhen(at)}</span>

/** Who, when, the words and what is under them, beside the pin of the author. */
export function LineWords({
  from,
  who,
  at,
  isSolved,
  children,
}: {
  from: string
  who: Who
  at: number
  isSolved?: boolean
  children: ReactNode
}) {
  return (
    <>
      <span
        aria-hidden
        data-author-pin={who}
        className={cn(
          'grid size-6 flex-none place-items-center pin-shape border text-micro font-medium',
          isSolved ? 'border-transparent bg-fill-2 text-ink-2' : 'border-on-mark text-on-mark',
        )}
        style={isSolved ? undefined : { background: WHO_COLOR[who] }}
      >
        {faceLetters(from, who).slice(0, 1)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 gap-2">
          <span
            title={from}
            className={cn('min-w-0 flex-1 truncate font-medium', isSolved ? 'text-ink-2' : 'text-ink')}
          >
            {from}
          </span>
          <When at={at} />
        </span>
        {children}
      </span>
    </>
  )
}

export const LINE =
  '-mx-2 flex w-[calc(100%_+_16px)] items-start gap-2.5 rounded-row px-2 py-2 text-left text-label hover:bg-fill focus-visible:bg-fill aria-current:bg-sub'

/** The rows of the list have a line between them. */
export const Row = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('mx-4 border-t border-line py-1 text-label', className)} {...props} />
)

/** What a line says: its words, else what it is about. Past three lines the pointer has the rest. */
export function RowWords({
  root,
  className,
  ...by
}: {
  root: ElementComment
  className?: string
  byAgent?: boolean
  mine?: { picked: readonly string[] | undefined }
}) {
  const t = useT()
  const { locale } = useLocale()
  const words = useStore((s) => wordsOf(s.canvas, root, t, locale))
  const said = saidByColour(root, t)
  return (
    <span data-row-words="" title={said ? `${said} ${words}` : words} className={cn('min-w-0 break-words', className)}>
      {said && <span className="font-medium">{said} </span>}
      {root.text.trim() ? <MentionText comment={root} {...by} /> : words}
    </span>
  )
}

/** The frame a comment is in, or its page when it is off every frame. */
const useWhere = ({ root, frame }: Pick<CommentThreadGroup, 'root' | 'frame'>) =>
  useStore((s) => {
    if (frame) return frame.name
    const pages = s.canvas ? canvasPages(s.canvas) : []
    return (pages.find((page) => page.id === root.pageId) ?? pages[0])?.name ?? ''
  })

/** "Title, Landing Hero": the thing, then where it is. Without words of its own the thing is
 *  in their place, so only where it is comes here. Nothing once the thing has left. */
export function ThingAndFrame(of: Pick<CommentThreadGroup, 'root' | 'frame'>) {
  const { root } = of
  const t = useT()
  const { locale } = useLocale()
  const isGone = useIsGone(root)
  const where = useWhere(of)
  const name = useStore((s) => {
    if (!root.text.trim() || !s.canvas) return undefined
    return aboutComment(s.canvas, root, locale).name ?? t('ink.drawing')
  })
  if (isGone) return null
  const thing = name && name !== where ? name : undefined
  /* one says where it is before all: the thing gives way, and the frame only past most of the line */
  return (
    <span
      data-row-thing=""
      title={thing ? `${thing}, ${where}` : where}
      className="flex min-w-0 text-caption text-ink-2"
    >
      {thing && <span className="min-w-0 truncate">{thing}</span>}
      <span className={cn('truncate whitespace-pre', thing && 'max-w-3/4 flex-none')}>
        {thing ? `, ${where}` : where}
      </span>
    </span>
  )
}

/**
 * Where a comment stands, under its words and before its field: what an agent asked, what one is
 * doing or did not do, with Stop, then what became of its thing. Whatever else a comment has to
 * say of itself goes here, one component each.
 */
function RowStanding({
  root,
  asked,
  work,
  authors,
  onSayAgain,
}: {
  root: ElementComment
  /** the answer of an agent that asks something */
  asked: ElementComment | undefined
  work: AgentWork | undefined
  authors: readonly Mentionable[]
  onSayAgain: (from: HTMLElement) => void
}) {
  return (
    <div data-row-standing="" className={cn('flex flex-col gap-2 pb-2 empty:hidden', UNDER)}>
      {asked && (
        <div data-comment-question="">
          <Answer answer={asked} who="agent" authors={authors}>
            <CommentQuestion asked={asked} />
          </Answer>
        </div>
      )}
      <AskRunLine comment={root}>
        {work && <AgentLine work={work} authors={authors} onSayAgain={onSayAgain} />}
      </AskRunLine>
      <GoneLine root={root} />
      <ChangedLine root={root} />
    </div>
  )
}

/** The line that somebody asked for comes in view, and takes the keyboard after a key. */
function useShown(id: string) {
  const line = useRef<HTMLButtonElement>(null)
  const shown = useShownRow((s) => (s.row?.id === id ? s.row : null))
  useEffect(() => {
    if (!shown) return
    /* after the list itself, which takes the keyboard as it opens (lib/askOpen.ts) */
    const frame = requestAnimationFrame(() => {
      line.current?.scrollIntoView({ block: 'nearest' })
      if (shown.byKeyboard) line.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [shown])
  return { ref: line, 'aria-current': shown ? true : undefined }
}

/** The part of a row that one presses, with the pointer, Enter or Space, and its menu. */
function CommentLine({
  root,
  onPress,
  onOpen,
  onSolve,
  ...props
}: {
  root: ElementComment
  onPress: (from: HTMLElement, byKeyboard: boolean) => void
  onOpen?: (from: HTMLElement, byKeyboard: boolean) => void
  onSolve: () => void
} & Omit<ComponentProps<typeof Pressable>, 'onClick'>) {
  const shown = useShown(root.id)
  return (
    <ContextMenu>
      {/* nobody else could follow a link to a mark that is its author's alone, or solve it */}
      <ContextMenuTrigger asChild disabled={root.onlyYou}>
        <Pressable
          {...props}
          {...shown}
          layout="inline"
          data-comment-row={root.id}
          {...pointing(root.id)}
          /* a key presses it with no count of clicks */
          onClick={(e) => onPress(e.currentTarget, e.detail === 0)}
          onKeyDown={openMenuByKey}
          className={LINE}
        />
      </ContextMenuTrigger>
      <CommentMenuContent
        root={root}
        onOpen={(byKeyboard) => shown.ref.current && onOpen?.(shown.ref.current, byKeyboard)}
        onSolve={onSolve}
      />
    </ContextMenu>
  )
}

/** An open comment. A click goes to it and opens its thread. Once somebody answered, the last
 *  answer is under it, with the field and Solve. */
export const OpenRow = memo(function OpenRow({ thread }: { thread: CommentThreadGroup }) {
  const { root, replies } = thread
  const t = useT()
  const whoOf = useWhoWrote()
  const canComment = useStore(canCommentOpenCanvas)
  const authors = useAuthors(useMemo(() => [root, ...replies], [root, replies]))
  const kept = useKept((s) => s.list)
  const unsent = toldRows(kept, root.canvasId).find((row) => row.id === root.id)
  const row = useRef<HTMLDivElement>(null)
  const solving = useAskAction(canComment && !root.resolvedAt)
  const last = replies.at(-1)
  const work = useAgentWork().get(root.id)
  const asked = shownQuestion(root, replies)
  /* why an agent did not do it, what it asks and what one answered are answers too, and they
     stand above already */
  const said = [work?.is === 'not-done' && work.answer?.id, asked?.id, asked?.question?.ended?.answer]
  const isLastSaid = !!last && said.includes(last.id)

  function open(from: HTMLElement, byKeyboard: boolean, naming?: string) {
    goToThread(root, { from, byKeyboard, naming })
  }
  function solve() {
    solving.act(() =>
      solveComment(root.id).catch((err: unknown) => {
        /* the list gave its place meanwhile */
        if (row.current?.isConnected) throw err
        tellProblem(err)
      }),
    )
  }
  /* an answer leads to its thread too; what one can press there is its own */
  function pressAnswer(e: MouseEvent<HTMLElement>) {
    const line = row.current?.querySelector<HTMLElement>('[data-comment-row]')
    if (line && !(e.target as Element).closest('button, a')) open(line, false)
  }

  return (
    <Row ref={row} data-thread-row="">
      <CommentLine root={root} onPress={open} onOpen={open} onSolve={solve}>
        <LineWords from={root.from} who={whoOf(root)} at={root.at}>
          <RowWords root={root} byAgent={whoOf(root) === 'agent'} className="line-clamp-3 text-ink" />
          {unsent && <UnsentLine kept={unsent.kept} />}
          <ThingAndFrame {...thread} />
        </LineWords>
      </CommentLine>
      <RowStanding
        root={root}
        asked={asked}
        work={work}
        authors={authors}
        onSayAgain={(from) => open(from, true, work?.agent)}
      />
      {last && (
        <div className={cn('flex flex-col gap-2 pb-2', UNDER)}>
          <div
            data-row-answer={last.id}
            className="flex cursor-pointer flex-col gap-1 empty:hidden"
            onClick={pressAnswer}
          >
            {replies.length > 1 && (
              <div className="text-caption text-ink-2">{t('stage.replies', { count: replies.length })}</div>
            )}
            {!isLastSaid && <Answer answer={last} who={whoOf(last)} authors={authors} isClamped />}
          </div>
          {canComment && !root.onlyYou && (
            <RowReply
              root={root}
              authors={authors}
              action={
                root.resolvedAt ? (
                  <OpenAgainButton commentId={root.id} size="sm" className="flex-none" />
                ) : (
                  <OnlineButton size="sm" className="flex-none" disabled={solving.busy} onClick={solve}>
                    {t('stage.solve')}
                  </OnlineButton>
                )
              }
            />
          )}
        </div>
      )}
      {root.onlyYou && <OnlyYou mark={root} className={cn('pb-2', UNDER)} />}
      {solving.problem && <FailureLine className={cn('pb-2', UNDER)}>{solving.problem}</FailureLine>}
    </Row>
  )
})

function Answer({
  answer,
  who,
  authors,
  isClamped,
  children,
}: {
  answer: ElementComment
  who: Who
  authors: readonly Mentionable[]
  isClamped?: boolean
  /** what stands under its words */
  children?: ReactNode
}) {
  const t = useT()
  return (
    <div className="flex gap-2">
      <RowMark who={who} className="mt-1" />
      <div className="min-w-0 flex-1">
        <div className="flex gap-2">
          <span title={answer.from} className="min-w-0 flex-1 truncate font-medium text-ink">
            {answer.from}
          </span>
          <When at={answer.at} />
        </div>
        <p
          title={isClamped ? failureWords(answer.text, t) : undefined}
          className={cn('m-0 break-words whitespace-pre-wrap text-ink', isClamped && 'line-clamp-3')}
        >
          <MentionText comment={answer} byAgent={who === 'agent'} authors={authors} />
        </p>
        {children && <div className="mt-1.5 empty:hidden">{children}</div>}
      </div>
    </div>
  )
}

/** The field of a line. Its words are those of the thread (threadDrafts.ts). When somebody
 *  solved the comment meanwhile, it says so, and the words wait. */
function RowReply({
  root,
  authors,
  action,
}: {
  root: ElementComment
  authors: readonly Mentionable[]
  action: ReactNode
}) {
  const { id, resolvedAt, resolvedBy } = root
  const t = useT()
  const { text, picked, sending, failed } = useDraft(id)
  const isOffline = useNoConnection()
  const field = useRef<HTMLTextAreaElement>(null)
  const mentions = useMentionPicker({
    value: text,
    onChange: (next) => writeDraft(id, next),
    fieldRef: field,
    frameId: commentFrameId(root),
    initial: picked,
    onPicked: (next, names) => writeDraft(id, next, names),
    authors,
  })
  const send = () => void sendDraft(id, mentions.picked(text))

  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, FIELD_MAX)}px`
  }, [text])

  return (
    <div className="flex flex-col gap-2">
      {resolvedAt && (
        <div role="status" data-row-solved="" className="flex items-start gap-1.5 text-ink-2">
          <CheckIcon size={14} className="mt-0.5 flex-none" />
          <span className="min-w-0 break-words">{t('stage.threadSolved', { name: resolvedBy ?? root.from })}</span>
        </div>
      )}
      <div className="flex items-end gap-2 max-md:items-center">
        <div className="relative min-w-0 flex-1">
          <NamedTextarea
            fieldRef={field}
            pieces={mentions.pieces}
            data-row-reply={id}
            rows={1}
            className="block"
            placeholder={t('stage.reply')}
            aria-label={t('stage.replyTo', { name: root.from })}
            aria-invalid={failed || undefined}
            aria-busy={sending || undefined}
            value={text}
            onChange={(e) => {
              writeDraft(id, e.target.value)
              mentions.onCaret(e)
            }}
            {...mentions.fieldProps}
            onKeyDown={(e) => {
              if (mentions.onKeyDown(e) || e.key !== 'Enter' || e.shiftKey || isComposingEnter(e)) return
              e.preventDefault()
              send()
            }}
          />
          {mentions.list}
        </div>
        {action}
      </div>
      {failed && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-danger">
          <span className="min-w-0">{t(isOffline ? 'common.noConnection' : 'stage.notSent')}</span>
          <OnlineButton size="sm" onClick={send}>
            {t('ink.tryAgain')}
          </OnlineButton>
        </div>
      )}
    </div>
  )
}

/** A solved comment, in soft ink: where, by whom and when. It unfolds in its place: the
 *  answers, then what one can do with it. */
export function SolvedRow({
  thread,
  isUnfolded,
  onFold,
}: {
  thread: CommentThreadGroup
  isUnfolded: boolean
  onFold: () => void
}) {
  const { root, replies } = thread
  const t = useT()
  const whoOf = useWhoWrote()
  const authors = useAuthors(useMemo(() => [root, ...replies], [root, replies]))
  const Chevron = isUnfolded ? ChevronUpIcon : ChevronDownIcon
  return (
    <Row data-thread-row="">
      <CommentLine
        root={root}
        aria-expanded={isUnfolded}
        onPress={onFold}
        /* its menu has no Solve */
        onSolve={onFold}
      >
        <LineWords from={root.from} who={whoOf(root)} at={root.at} isSolved>
          <RowWords
            root={root}
            byAgent={whoOf(root) === 'agent'}
            className={cn('text-ink-2', !isUnfolded && 'line-clamp-3')}
          />
          <SolvedWhere {...thread} />
          <AgentDidLine comment={root} inThread={isUnfolded} />
          {replies.length > 0 && (
            <span className="mt-1.5 flex items-center gap-1.5 text-ink-2">
              {t('stage.replies', { count: replies.length })}
              <Chevron size={14} className="flex-none" />
            </span>
          )}
        </LineWords>
      </CommentLine>
      {isUnfolded && (
        <div data-row-unfolded={root.id} className={cn('flex flex-col gap-2.5 pb-2', UNDER)}>
          {replies.length > 0 && (
            <ol
              aria-label={t('stage.repliesOf', { name: root.from })}
              className="m-0 flex list-none flex-col gap-2.5 p-0"
            >
              {replies.map((reply) => (
                <li key={reply.id}>
                  <Answer answer={reply} who={whoOf(reply)} authors={authors} />
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap gap-1">
            <OpenAgainButton commentId={root.id} size="sm" />
            <Button size="sm" variant="bare" data-go-to-it="" className="text-ink" onClick={() => goToComment(root)}>
              {t('stage.goToIt')}
            </Button>
          </div>
        </div>
      )}
    </Row>
  )
}

/** "Landing Hero, solved by Noé yesterday" */
function SolvedWhere(of: Pick<CommentThreadGroup, 'root' | 'frame'>) {
  const { resolvedBy, resolvedAt = 0 } = of.root
  const t = useT()
  const where = useWhere(of)
  const when = useWhen(resolvedAt)
  const idea = useTakenIdea(of.root)
  const words = resolvedBy
    ? idea
      ? t('stage.solvedWhereIdea', { where, name: resolvedBy, idea, when })
      : t('stage.solvedWhere', { where, name: resolvedBy, when })
    : t('stage.solvedNameless', { where, when })
  return (
    <span data-row-solved="" className="text-caption break-words text-ink-2">
      {words}
    </span>
  )
}
