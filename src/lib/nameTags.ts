import { AGENT_PICK, namedPieces, type Mentionable, type Named, type Nameable } from '../../shared/personMentions'
import type { Canvas, ElementComment } from '../../shared/types'
import { whoIs, type Myself, type Who } from './presence'

/* The colour of a name in the words of a comment: yellow for whoever reads, pink for another
   person, cyan for an agent. Which name is whom is `namedPieces`. A name has its colour when
   whoever wrote it can call the one it names; here is which agents that is. */

/** The agents that whoever writes can call: `roles` are Diazo and its roles. */
export type Callable = 'all' | 'roles' | 'none'

export interface TaggedPiece {
  text: string
  /** absent for plain words */
  who?: Who
}

/** The words cut into names and what is between them, each name with who it is for `me`. */
export function taggedPieces(text: string, on: Nameable & { calls: Callable }, me: Myself): TaggedPiece[] {
  const { calls, ...names } = on

  function colourOf(who: Named): Who | undefined {
    if (who.kind === 'agent') return calls === 'all' ? 'agent' : undefined
    if (who.kind === 'role') return calls === 'none' ? undefined : 'agent'
    /* a name that several people share is nobody's */
    if (!who.ids.length) return undefined
    return who.ids.some((userId) => whoIs({ userId }, me) === 'you') ? 'you' : 'others'
  }

  const tagged: TaggedPiece[] = []
  for (const piece of namedPieces(text, names)) {
    const colour = piece.who && colourOf(piece.who)
    const last = tagged.at(-1)
    if (colour) tagged.push({ text: piece.text, who: colour })
    else if (last && !last.who) last.text += piece.text
    else tagged.push({ text: piece.text })
  }
  return tagged
}

/** Whether this account may ask an agent on the canvas, by the rule of the server
 *  (server/access.ts): the people of the canvas, and whoever its link lets edit. */
export function mayAsk(
  userId: string | undefined,
  canvas: Pick<Canvas, 'ownerId' | 'memberIds' | 'linkAccess'>,
  people: readonly Mentionable[],
): boolean {
  if (!canvas.ownerId || canvas.linkAccess === 'edit') return true
  if (!userId) return false
  return canvas.ownerId === userId || !!canvas.memberIds?.includes(userId) || people.some(({ id }) => id === userId)
}

/** Which agents the author of a comment can call, and the one it was given to: that one was
 *  picked, so a person of its name is not meant, and it may have left since. */
export function callsOf(
  { targetAgent }: Pick<ElementComment, 'targetAgent'>,
  { byAgent, canAsk }: { byAgent: boolean; canAsk: boolean },
): { calls: Callable; picked: string[] } {
  const calls = byAgent ? 'roles' : canAsk ? 'all' : 'none'
  return { calls, picked: calls === 'none' || targetAgent === undefined ? [] : [`${AGENT_PICK}${targetAgent}`] }
}
