import { useMemo } from 'react'
import { takenIdea, type IdeaName } from '../../shared/questions'
import { agentsWords, isSolvedByAgent } from '../../shared/solved'
import type { ElementComment } from '../../shared/types'
import { useT, type Translate } from '../lib/i18n'
import { knownAgents, useMyself } from '../lib/presence'
import { useStore } from '../lib/store'
import { timeAgo } from '../lib/time'
import { cn } from '../lib/utils'

/* What the thread, the list and the tip of a pin say of a solved comment. */

/** "5 min ago": the minutes in words, whatever `timeAgo` cuts short elsewhere. */
export function solvedAgo(at: number, t: Translate, now = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000)
  return minutes >= 1 && minutes < 60 ? t('stage.minutesAgo', { count: minutes }) : timeAgo(at, now)
}

/** The idea of its agent that a person took, for a comment that was solved so. */
export const useTakenIdea = (root: ElementComment): IdeaName | undefined =>
  useStore((s) => (root.resolvedAt ? takenIdea(s.comments.filter((c) => c.parentId === root.id))?.name : undefined))

/** "Solved by you", "Solved by Claude Code, 5 min ago", "Solved by Claude Code, idea A", "Solved by Inès". */
export function SolvedBy({ comment }: { comment: ElementComment }) {
  const t = useT()
  const me = useMyself()
  const presences = useStore((s) => s.presences)
  const runs = useStore((s) => s.runs)
  const activity = useStore((s) => s.activity)
  const agents = useMemo(() => knownAgents({ presences, runs, activity }), [presences, runs, activity])
  const name = comment.resolvedBy ?? comment.from
  const idea = useTakenIdea(comment)
  if (idea) return t('stage.solvedByIdea', { name, idea })
  if (comment.resolvedAt && (isSolvedByAgent(comment) || agents.has(name)))
    return t('stage.solvedByAgent', { name, when: solvedAgo(comment.resolvedAt, t) })
  return name === me.name ? t('stage.solvedByYou') : t('stage.threadSolved', { name })
}

/** What an agent did with a comment it solved, in its own words: data, shown as text. */
export function useAgentDid(comment: ElementComment): { said: boolean; words: string } {
  const t = useT()
  const said = useStore((s) => agentsWords(comment, s.comments))
  return { said: said !== undefined, words: said ?? t('stage.doneWithoutAWord') }
}

/** Those words under the comment. In a thread, or where the answers show, what the agent answered is among the messages
 *  already, so only its silence is said there. */
export function AgentDidLine({
  comment,
  inThread = false,
  className,
}: {
  comment: ElementComment
  inThread?: boolean
  className?: string
}) {
  const { said, words } = useAgentDid(comment)
  if (!isSolvedByAgent(comment) || (inThread && said)) return null
  return (
    <span data-agent-did="" className={cn('line-clamp-3 text-label break-words text-ink-2', className)}>
      {words}
    </span>
  )
}
