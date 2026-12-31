import * as actions from './actions.ts'
import * as allowance from './allowance.ts'
import { askByName } from './commentAsks.ts'
import { giveTaskBack, type TaskLimit } from './commentTasks.ts'
import { isChangedSince, pageWith, placeOf, thingIn } from './ideas.ts'
import { inOrder } from './inOrder.ts'
import { beforesKept } from './runFrames.ts'
import { store } from './store.ts'
import { askedName, canBeAsked, isResident } from '../shared/asks.ts'
import { TWO_OTHERS } from '../shared/buttonWords.ts'
import { ideaOf, type IdeaName, type IdeasAnswer } from '../shared/questions.ts'
import type { Canvas, ElementComment } from '../shared/types.ts'

/**
 * What a person does with the two ideas of an agent (shared/questions.ts): take one, or ask for two
 * others. The caller has checked the right to edit. Of two people the first one decides.
 */

interface Choosing {
  /** the first comment of its thread */
  commentId: string
  /** the id of the answer that gave the ideas */
  question: string
  by: { id: string; name: string }
}

/** Why nothing was done. `late`: somebody decided before, or the ideas are over. `changed`: the
 *  thing is not what it was, so one is asked first. `busy`: this agent draws the page now. */
export type NotChosen = { late: true } | { gone: true } | { changed: true } | { busy: string }

const oneByOne = <T>(commentId: string, serve: () => Promise<T>) => inOrder(`ideas ${commentId}`, serve)

function ideasIn({ commentId, question }: Choosing): { root: ElementComment; asked: IdeasAnswer } | undefined {
  const root = actions.findComment(commentId)
  const asked = root && actions.ideasOf(root)
  return root && asked?.id === question ? { root, asked } : undefined
}

/** Put an idea on the page and solve the comment. `isSure`: the person knows that the thing changed. */
export const takeIdea = (choosing: Choosing & { name: IdeaName; isSure?: boolean }) =>
  oneByOne(choosing.commentId, () => takeNow(choosing))

async function takeNow({
  name,
  isSure = false,
  ...choosing
}: Choosing & { name: IdeaName; isSure?: boolean }): Promise<{ solved: ElementComment } | NotChosen> {
  const found = ideasIn(choosing)
  if (!found) return { late: true }
  const { root, asked } = found
  const { frameId, elementId } = thingIn(root)
  const frame = store.getFrame(frameId)
  const drawing = frame && actions.isDrawnInPieces(frameId)
  if (drawing) return { busy: actions.drawnBy(frameId) ?? asked.from }
  const place = frame && placeOf(frame, elementId)
  if (!place) return { gone: true }
  if (!isSure && isChangedSince(place, asked.question)) return { changed: true }
  const solved = actions.takeIdea(asked, name, pageWith(place, ideaOf(asked.question, name)), choosing.by)
  if (!solved) return { gone: true }
  await beforesKept()
  return { solved }
}

/** Ask the same agent for two others, which is one task when it is Diazo. The two that are here can
 *  be taken until the others come. */
export const askTwoOthers = (choosing: Choosing & { canvas: Canvas }) =>
  oneByOne(choosing.commentId, () => askNow(choosing))

async function askNow({
  canvas,
  ...choosing
}: Choosing & { canvas: Canvas }): Promise<{ reply: ElementComment } | { limit: TaskLimit } | NotChosen> {
  const { by, commentId } = choosing
  /* it looks for them already */
  const free = () => {
    const found = ideasIn(choosing)
    const { is } = found ? actions.standingOf(found.root) : { is: 'solved' as const }
    return is === 'asking' || canBeAsked(is) ? found : undefined
  }
  const found = free()
  const agent = askedName(found?.asked.from)
  if (!found || !agent) return { late: true }
  const gate = isResident(agent) ? await allowance.consumeResidentTask(by.id) : undefined
  if (gate?.ok === false) return { limit: { used: gate.used, limit: gate.limit } }
  const held = gate && allowance.heldTask(gate, by.id)
  let reply: ElementComment | undefined
  try {
    reply = await askByName({ canvas, agent, root: found.root, by }, (ask) => {
      /* somebody may have solved it while the database wrote */
      const now = free()
      if (!now) return undefined
      const mentions = { agents: [agent], ids: [] }
      const said = actions.replyToComment(commentId, TWO_OTHERS, by.name, by.id, 'user', mentions, agent)
      if (!said) return undefined
      actions.keepIdeas(now.asked, said)
      actions.placeAsk(ask, agent, [commentId], { held, how: 'name' })
      return said
    })
  } finally {
    if (!reply) await giveTaskBack(held)
  }
  return reply ? { reply } : { late: true }
}
