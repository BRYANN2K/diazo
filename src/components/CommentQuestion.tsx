import { useState, type MouseEvent } from 'react'
import { isSameAgent } from '../../shared/asks'
import type { Mentionable } from '../../shared/personMentions'
import type { ElementComment } from '../../shared/types'
import { reportLimit } from '../lib/agentUi'
import { api, ApiError } from '../lib/api'
import { useT } from '../lib/i18n'
import { posthog } from '../lib/posthog'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { timeAgo } from '../lib/time'
import { MentionText } from './MentionPicker'
import { OnlineButton } from './OnlineButton'
import { RowMark } from './ui/row-mark'

/**
 * A question that an agent asked about a comment (shared/questions.ts), in the list and in its
 * thread. In the thread the agent's message has its words, and this is what stands under them.
 */
export function CommentQuestion({
  asked,
  authors,
  inThread,
}: {
  /** the answer that asks; nothing when the comment has no question to show */
  asked: ElementComment | undefined
  authors?: readonly Mentionable[]
  inThread?: boolean
}) {
  if (!asked?.question) return null
  if (inThread) return <Choices asked={asked} />
  return (
    <div data-comment-question="" className="flex flex-col gap-1 py-1 pr-1.5 pl-[28px] text-label">
      <div className="flex min-w-0 items-center gap-2">
        <RowMark who="agent" />
        <b title={asked.from} className="truncate font-medium text-ink">
          {asked.from}
        </b>
        <span className="ml-auto flex-none text-caption text-ink-faint tabular-nums">{timeAgo(asked.at)}</span>
      </div>
      <div className="flex flex-col items-start gap-1.5 pl-[18px]">
        <p className="m-0 max-w-full break-words whitespace-pre-wrap text-ink">
          <MentionText comment={asked} byAgent authors={authors} />
        </p>
        {asked.question.ended ? <Answered answerId={asked.question.ended.answer} /> : <Choices asked={asked} />}
      </div>
    </div>
  )
}

/** What a question of a thread shows in the list: the newest one, while it waits, and then its
 *  answer until its agent says something else. A solved comment has none. */
export function shownQuestion(root: ElementComment, answers: readonly ElementComment[]): ElementComment | undefined {
  if (root.resolvedAt) return undefined
  const asked = answers.filter((c) => c.question).pop()
  if (!asked?.question) return undefined
  const { ended } = asked.question
  if (!ended) return asked
  const saidMore = answers.some((c) => c.at > asked.at && isSameAgent(c.from, asked.from))
  return ended.answer && !saidMore ? asked : undefined
}

/** Who answered, and what: it stands where the buttons were. */
function Answered({ answerId }: { answerId: string | undefined }) {
  const t = useT()
  const answer = useStore((s) => s.comments.find((c) => c.id === answerId))
  if (!answer) return null
  return (
    <p role="status" data-question-answered="" className="m-0 max-w-full break-words text-ink-2">
      {t('stage.answered', { name: answer.from, answer: answer.text })}
    </p>
  )
}

/** The answers one can press, for who can edit. One can always type something else. */
function Choices({ asked }: { asked: ElementComment }) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const { parentId, question } = asked
  if (!canEdit || !parentId || !question || question.ended || !question.choices.length) return null

  async function press(choice: string, e: MouseEvent<HTMLButtonElement>) {
    /* the buttons go with the answer: a keyboard goes on to the field of the thread, or to the
       row of the comment */
    const home = e.detail === 0 ? e.currentTarget.closest('[data-comment-popover], [data-thread-row]') : null
    setSending(true)
    setFailed(false)
    try {
      await api.answerQuestion(parentId!, choice, asked.id)
      posthog.capture('element_comment_question_answered')
      home?.querySelector<HTMLElement>('textarea, [data-comment-row]')?.focus({ preventScroll: true })
    } catch (err) {
      /* somebody answered first: theirs takes the place of the buttons */
      if (!(err instanceof ApiError && err.status === 409)) {
        setFailed(true)
        reportLimit(err)
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <div data-question-choices="" className="flex max-w-full flex-wrap gap-1.5">
      {question.choices.map((choice) => (
        <OnlineButton
          key={choice}
          size="auto"
          data-question-choice=""
          className="min-h-7 max-w-full py-[5px] break-words"
          disabled={sending}
          onClick={(e) => void press(choice, e)}
        >
          {choice}
        </OnlineButton>
      ))}
      {failed && (
        <span role="alert" className="basis-full text-label text-danger">
          {t('stage.replyFailed')}
        </span>
      )}
    </div>
  )
}
