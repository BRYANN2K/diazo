import type { ElementComment } from './types.ts'

/**
 * A question that an agent asks about a comment it has, in its answer in the thread. While it
 * waits nobody is on the comment: its first message says which answer asks (`questionId`),
 * and nobody takes or solves it until a person who can edit answers (docs/runs.md).
 */

/** What one chooses from. The kind says how: words that one can press, or two ideas. */
export type CommentQuestion = WordsQuestion | IdeasQuestion

interface WordsQuestion {
  kind: 'words'
  /** none, or two to four; one can always type something else */
  choices: string[]
  /** set once it is over. `answer` is the id of the answer that was given; none when the
   *  comment was solved, given to somebody else or stopped */
  ended?: { answer?: string }
}

/** Two ways to write the thing of the comment. The page has neither until one is taken. */
export interface IdeasQuestion {
  kind: 'ideas'
  /** a tab from before the ideas reads this, and shows the words alone */
  choices: []
  ideas: [Idea, Idea]
  /** the `data-doop-id` of what an idea takes the place of: the thing, or the component that holds it */
  place: string
  /** what stood there when the ideas came, as a short hash (server/ideas.ts) */
  was: string
  /** the id of the answer that asked for two others. These stay until the others come */
  others?: string
  /** `took` is the idea that is on the page, and `by` who took it, with their account */
  ended?: { answer?: string; took?: IdeaName; by?: string; byId?: string }
}

export interface Idea {
  html: string
  /** what one sees of it when a component is in it, with the styles that the page may not have */
  look?: { html: string; css: string }
}

export const IDEA_NAMES = ['A', 'B'] as const
export type IdeaName = (typeof IDEA_NAMES)[number]
export const isIdeaName = (value: unknown): value is IdeaName => value === 'A' || value === 'B'

export const ideaOf = ({ ideas }: IdeasQuestion, name: IdeaName): Idea => ideas[IDEA_NAMES.indexOf(name) as 0 | 1]

/** An answer that gives two ideas. */
export type IdeasAnswer = ElementComment & { parentId: string; question: IdeasQuestion }

export const givesIdeas = (comment: ElementComment | undefined): comment is IdeasAnswer =>
  comment?.parentId !== undefined && comment.question?.kind === 'ideas'

/** The two ideas of a thread that one can still take, also while the agent looks for two others. */
export const openIdeas = (thread: readonly ElementComment[]): IdeasAnswer | undefined =>
  thread.filter(givesIdeas).find((c) => !c.question.ended)

/** The idea of a thread that is on the page: the last one that somebody took. */
export const takenIdea = (
  thread: readonly ElementComment[],
): { name: IdeaName; by: string; byId?: string } | undefined => {
  const [last] = thread.filter(givesIdeas).sort((a, b) => b.at - a.at)
  const { took, by = '', byId } = last?.question.ended ?? {}
  return took && { name: took, by, ...(byId ? { byId } : {}) }
}

export const MAX_CHOICE_CHARS = 40
const MIN_CHOICES = 2
export const MAX_CHOICES = 4

/* line ends, controls, and the marks that reorder or hide letters */
const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u
/* a name asks somebody, and a tag is markup: a choice is words, and nothing else */
const OF_OURS = /[@<>]|data-doop/i

function whyNot(choice: string): string | undefined {
  if (!choice) return 'An answer is empty.'
  if (HIDDEN.test(choice)) return 'An answer is one line, with no control character.'
  if (OF_OURS.test(choice)) return 'An answer is words only: no @name, no < or >, no data-doop attribute.'
  const { length } = [...choice]
  if (length > MAX_CHOICE_CHARS) return `An answer has ${MAX_CHOICE_CHARS} characters at most: one has ${length}.`
  return undefined
}

/** The answers that one can press, as an agent gives them, or why they are refused. */
export function readChoices(given: readonly string[]): { choices: string[] } | { error: string } {
  if (given.length && (given.length < MIN_CHOICES || given.length > MAX_CHOICES))
    return { error: `A question has ${MIN_CHOICES} to ${MAX_CHOICES} answers, or none: this one has ${given.length}.` }
  const choices = given.map((choice) => choice.trim())
  const error = choices.map(whyNot).find(Boolean)
  if (error) return { error }
  const isTwice = new Set(choices.map((choice) => choice.toLowerCase())).size < choices.length
  return isTwice ? { error: 'Two answers are the same.' } : { choices }
}

export function isCommentQuestion(value: unknown): value is CommentQuestion {
  const question = value as Partial<CommentQuestion> | null | undefined
  if (question?.kind === 'ideas') return question.ideas?.length === 2 && question.ideas.every((idea) => !!idea?.html)
  return question?.kind === 'words' && Array.isArray(question.choices)
}

/** Whether a question of this comment waits for a person: the first one of its thread. */
export const waitsForAnswer = ({
  questionId,
  resolvedAt,
}: Pick<ElementComment, 'questionId' | 'resolvedAt'>): boolean => questionId !== undefined && !resolvedAt

/** Boot: the comments that wait for an answer, said by the answers that ask. */
export function markQuestions(comments: readonly ElementComment[]): void {
  const roots = new Map(comments.flatMap((c) => (c.parentId ? [] : [[c.id, c] as const])))
  for (const { id, parentId, question } of comments) {
    if (!parentId || !question || question.ended) continue
    /* the agent was asked for two others: it has the comment, and nobody is waited for */
    if (question.kind === 'ideas' && question.others) continue
    const root = roots.get(parentId)
    if (root) root.questionId = id
  }
}
