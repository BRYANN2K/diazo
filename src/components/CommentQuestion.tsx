import type { MouseEvent } from 'react'
import { isSameAgent } from '../../shared/asks'
import { givesIdeas, openIdeas, type IdeaName } from '../../shared/questions'
import type { ElementComment } from '../../shared/types'
import { useAskAction } from '../hooks/use-ask-action'
import { api, ApiError } from '../lib/api'
import { useT } from '../lib/i18n'
import { posthog } from '../lib/posthog'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { FailureLine } from './FailureLine'
import { IdeaButtons } from './IdeaButtons'
import { OnlineButton } from './OnlineButton'

/** What stands under the words of a question (shared/questions.ts), in the list and in its thread:
 *  the answers one can press, and in the list who answered once it is over. */
export function CommentQuestion({ asked, inThread }: { asked: ElementComment; inThread?: boolean }) {
  if (!asked.question) return null
  if (givesIdeas(asked)) {
    const { took, by = '' } = asked.question.ended ?? {}
    return took ? <TookIdea idea={took} by={by} /> : <IdeaButtons key={asked.id} asked={asked} />
  }
  if (asked.question.ended && !inThread) return <Answered answerId={asked.question.ended.answer} />
  return <Choices asked={asked} />
}

/** What a question of a thread shows in the list: the newest one, while it waits, and then its
 *  answer until its agent says something else. A solved comment has none. */
export function shownQuestion(root: ElementComment, answers: readonly ElementComment[]): ElementComment | undefined {
  if (root.resolvedAt) return undefined
  /* two ideas stay while their agent looks for two others */
  const asked = openIdeas(answers) ?? answers.filter((c) => c.question).pop()
  if (!asked?.question) return undefined
  const { ended } = asked.question
  if (!ended) return asked
  const saidMore = answers.some((c) => c.at > asked.at && isSameAgent(c.from, asked.from))
  return ended.answer && !saidMore ? asked : undefined
}

/** Who chose, and which one, wherever the buttons were. */
function TookIdea({ idea, by }: { idea: IdeaName; by: string }) {
  const t = useT()
  return (
    <p role="status" data-idea-taken={idea} className="m-0 max-w-full break-words text-ink-2">
      {t('stage.tookIdea', { name: by, idea })}
    </p>
  )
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
  const canEdit = useStore(canEditOpenCanvas)
  const { parentId, question } = asked
  const answering = useAskAction(canEdit && !question?.ended)
  if (!canEdit || !parentId || !question || question.ended || !question.choices.length) return null

  function press(choice: string, e: MouseEvent<HTMLButtonElement>) {
    /* the buttons go with the answer: a keyboard goes on to the field of the thread, or to the
       row of the comment */
    const home = e.detail === 0 ? e.currentTarget.closest('[data-comment-popover], [data-thread-row]') : null
    answering.act(async () => {
      try {
        await api.answerQuestion(parentId!, choice, asked.id)
      } catch (err) {
        /* somebody answered first: theirs takes the place of the buttons */
        if (err instanceof ApiError && err.status === 409) return
        throw err
      }
      posthog.capture('element_comment_question_answered')
      home?.querySelector<HTMLElement>('textarea, [data-comment-row]')?.focus({ preventScroll: true })
    })
  }

  return (
    <div data-question-choices="" className="flex max-w-full flex-wrap gap-1.5">
      {question.choices.map((choice) => (
        <OnlineButton
          key={choice}
          size="auto"
          data-question-choice=""
          className="min-h-7 max-w-full items-center py-[5px] break-words"
          disabled={answering.busy}
          onClick={(e) => press(choice, e)}
        >
          {choice}
        </OnlineButton>
      ))}
      {answering.problem && <FailureLine className="basis-full">{answering.problem}</FailureLine>}
    </div>
  )
}
