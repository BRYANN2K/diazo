import { AGENT_ROLES, mentionsFor } from '../../shared/agents'
import { activeMentionQuery, findMentions, nameMatches, type Mentionable } from '../../shared/personMentions'

const ROLE_NAMES: Mentionable[] = AGENT_ROLES.flatMap((role) => mentionsFor(role).map((name) => ({ id: name, name })))

/**
 * Whether a text says something: what is left once the names with @ and the
 * spaces are taken out. "@Noé" alone says nothing, so a click with it keeps
 * nothing; an e-mail address, a full stop or an emoji does. A name one is still
 * typing at the end is a name already.
 */
export function hasWords(text: string, people: readonly Mentionable[]): boolean {
  const names = [...people, ...ROLE_NAMES]
  let rest = text
  for (const { start, end } of findMentions(text, names).reverse()) rest = rest.slice(0, start) + rest.slice(end)
  const typed = activeMentionQuery(rest, rest.length)
  if (typed && names.some(({ name }) => nameMatches(name, typed.query))) rest = rest.slice(0, typed.start)
  return rest.trim() !== ''
}
