import { AGENT_ROLES, mentionsFor } from '../../shared/agents'
import { activeMentionQuery, nameMatches, wordsBesideNames, type Nameable } from '../../shared/personMentions'

const ROLE_NAMES = AGENT_ROLES.flatMap(mentionsFor)

/**
 * Whether a text says something: what is left once the names with @ and the
 * spaces are taken out. "@Noé" alone says nothing, so a click with it keeps
 * nothing; an e-mail address, a full stop or an emoji does. A name one is still
 * typing at the end is a name already.
 */
export function hasWords(text: string, on: Nameable): boolean {
  const names = [...(on.people ?? []).map(({ name }) => name), ...(on.agents ?? []), ...ROLE_NAMES]
  let rest = wordsBesideNames(text, on)
  const typed = activeMentionQuery(rest, rest.length)
  if (typed && names.some((name) => nameMatches(name, typed.query))) rest = rest.slice(0, typed.start)
  return rest.trim() !== ''
}
