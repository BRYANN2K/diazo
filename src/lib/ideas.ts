import { factsIn } from '../../shared/commentFacts'
import { type IdeaName, type IdeasAnswer } from '../../shared/questions'
import { thingInSentence } from '../../shared/strokeWords'
import type { Canvas, ElementComment } from '../../shared/types'
import { aboutComment } from './aboutComment'
import { ApiError, api } from './api'
import { t, type Locale } from './i18n'
import { posthog } from './posthog'
import { useStore } from './store'

/** What one does with the two ideas of an agent (shared/questions.ts), from the list, the thread
 *  and the card on the page. */

/** `changed`: the thing is not what it was, so one is asked first. `late`: somebody decided before,
 *  and the page says who. */
export type Chosen = 'taken' | 'asked' | 'changed' | 'late'

/** Put an idea on the page. Whoever takes it reads one notice, with "Undo". */
export async function takeIdea(asked: IdeasAnswer, name: IdeaName, isSure = false): Promise<Chosen> {
  const refused = await send(() => api.takeIdea(asked.parentId, asked.id, name, isSure))
  if (refused) return refused
  posthog.capture('element_comment_idea_taken', { idea: name })
  useStore.getState().pushNotice(t('stage.ideaOnPage', { idea: name }), { long: true, undo: [asked.parentId] })
  return 'taken'
}

export async function askTwoOthers(asked: IdeasAnswer): Promise<Chosen> {
  const refused = await send(() => api.askTwoOthers(asked.parentId, asked.id))
  if (refused) return refused
  posthog.capture('element_comment_two_others_asked')
  return 'asked'
}

async function send(request: () => Promise<unknown>): Promise<'changed' | 'late' | undefined> {
  try {
    await request()
    return undefined
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 409) throw err
    if (err.body.changed) return 'changed'
    if (err.body.gone) throw new Error(t('stage.notOnPage'), { cause: err })
    if (typeof err.body.busy === 'string')
      throw new Error(t('stage.stillOnPage', { agent: err.body.busy }), { cause: err })
    return 'late'
  }
}

/** "The title was changed since.": the thing as one says it, or its name in quotes. */
export function thingOf(canvas: Canvas | null, comment: ElementComment, locale: Locale): string {
  const facts = factsIn(comment.targets)
  const name = canvas && aboutComment(canvas, comment, locale).name
  return (facts && thingInSentence(facts, locale)) ?? `“${name ?? ''}”`
}
