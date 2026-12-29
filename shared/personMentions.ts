/**
 * Who the words of a comment name: people, outside agents, Diazo and its roles. A
 * mention is `@` and the whole name (`@Ana Souza`), matched without case, at the start
 * of the text or after a space or punctuation, and ending where a letter or digit does
 * not follow. The editor's picker writes exactly that, and an agent tags someone by
 * writing it too, so the text is the record: the server reads it again when it decides
 * who to tell and whom to ask.
 *
 * `namedPieces` is the one function that says who each name is, for the page and for the
 * server: the look of a name, who is told, who is asked and what the foot of the window
 * says cannot disagree.
 *
 * Longer names win over a part of them (`@Ana Souza` over `@Ana`, `@Design Bot` over
 * `@design`), and two mentions never share characters. Names are not unique: the editor
 * sends what it picked beside the text. A pick wins; without one a person comes before an
 * agent, an outside agent before a role, and a name that several people share is nobody's
 * rather than a guess.
 */

import { AGENT_ROLES, mentionsFor, roleByAgentName, withoutMentions, type AgentRole } from './agents.ts'
import { MAX_AGENT_NAME } from './asks.ts'

export interface Mentionable {
  id: string
  name: string
}

export interface MentionMatch<P extends Mentionable = Mentionable> {
  person: P
  /** index of the `@` */
  start: number
  /** index just past the name */
  end: number
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/* what continues a name: a letter (accents written as combining marks too),
   a digit or an underscore. A mention starts after anything else but an @ */
const NAME_CHAR = '[\\p{L}\\p{M}\\p{N}_]'
const startsMention = (before: string | undefined) => !before || !new RegExp(`${NAME_CHAR}|@`, 'u').test(before)

/** Every mention in the text, in order. */
export function findMentions<P extends Mentionable>(text: string, people: readonly P[]): MentionMatch<P>[] {
  if (!text.includes('@')) return []
  const found: MentionMatch<P>[] = []
  const taken = (start: number, end: number) => found.some((m) => start < m.end && m.start < end)
  const byLength = [...people].filter((p) => p.name.trim()).sort((a, b) => b.name.length - a.name.length)
  for (const person of byLength) {
    /* an accent is one character or two, and both are the same name */
    const name = person.name.trim()
    const spellings = [...new Set([name, name.normalize('NFC'), name.normalize('NFD')])].map(escape).join('|')
    const pattern = new RegExp(`@(?:${spellings})(?!${NAME_CHAR})`, 'giu')
    for (const m of text.matchAll(pattern)) {
      const start = m.index ?? 0
      const end = start + m[0].length
      if (startsMention(text[start - 1]) && !taken(start, end)) found.push({ person, start, end })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}

/** The people the text mentions, each once, in order of first mention. */
export function mentionedPeople<P extends Mentionable>(text: string, people: readonly P[]): P[] {
  const seen = new Set<string>()
  const out: P[] = []
  for (const { person } of findMentions(text, people)) {
    if (seen.has(person.id)) continue
    seen.add(person.id)
    out.push(person)
  }
  return out
}

/** How a pick of an agent is sent, beside the ids of the people picked: `agent:` and its
 *  name, so that somebody of the same name is not taken for it. */
export const AGENT_PICK = 'agent:'

/** The longest pick that is sent. */
export const MAX_PICK = AGENT_PICK.length + MAX_AGENT_NAME

/** Who a name is. `agent` is one from outside, `role` one of Diazo's own. */
export type Named =
  /** `ids` is empty when several people have the name and none was picked */
  { kind: 'person'; ids: string[] } | { kind: 'agent'; name: string } | { kind: 'role'; role: AgentRole }

/** Who can be named. */
export interface Nameable {
  people?: readonly Mentionable[]
  /** the outside agents of the canvas, by name (shared/outsideAgents.ts) */
  agents?: readonly string[]
  /** what was picked in the list: ids of people, and `AGENT_PICK` with a name */
  picked?: readonly string[]
}

const nameKey = (name: string) => name.trim().normalize('NFC').toLowerCase()

/** Every name in the words, in order, with who it is. */
function namesIn(text: string, { people = [], agents = [], picked = [] }: Nameable) {
  if (!text.includes('@')) return []
  const pickedAgents = picked.flatMap((p) => (p.startsWith(AGENT_PICK) ? [p.slice(AGENT_PICK.length).trim()] : []))
  const roles = new Map(AGENT_ROLES.flatMap((role) => mentionsFor(role).map((name) => [name, role] as const)))
  const sharing = new Map<string, Mentionable[]>()
  for (const person of people) {
    const key = nameKey(person.name)
    if (key) sharing.set(key, [...(sharing.get(key) ?? []), person])
  }
  const outside = new Map<string, string>()
  /* one picked in the list may have left since: it was there */
  for (const name of [...agents, ...pickedAgents.filter((pick) => !roles.has(nameKey(pick)))]) {
    const key = nameKey(name)
    if (key && !roleByAgentName(name) && !outside.has(key)) outside.set(key, name.trim())
  }
  const wantsRole = (role: AgentRole | undefined, key: string) =>
    !!role &&
    pickedAgents.some((pick) => roleByAgentName(pick) === role || (!outside.has(key) && nameKey(pick) === key))

  function whoIs(key: string): Named {
    const [namesakes = [], agent, role] = [sharing.get(key), outside.get(key), roles.get(key)]
    const chosen = namesakes.filter((person) => picked.includes(person.id))
    const asRole = role && { kind: 'role' as const, role }
    if (!chosen.length) {
      if (asRole && wantsRole(role, key)) return asRole
      if (agent && pickedAgents.some((pick) => nameKey(pick) === key)) return { kind: 'agent', name: agent }
    }
    if (namesakes.length)
      return { kind: 'person', ids: (namesakes.length === 1 ? namesakes : chosen).map((person) => person.id) }
    if (agent) return { kind: 'agent', name: agent }
    return asRole ?? { kind: 'person', ids: [] }
  }

  const keys = [...new Set([...sharing.keys(), ...outside.keys(), ...roles.keys()])]
  return findMentions(
    text,
    keys.map((key) => ({ id: key, name: key })),
  ).map(({ person, start, end }) => ({ start, end, who: whoIs(person.id) }))
}

export interface NamedPiece {
  text: string
  /** absent for what names nobody */
  who?: Named
}

/** The words cut into names and what is between them, for what draws them. */
export function namedPieces(text: string, on: Nameable): NamedPiece[] {
  const pieces: NamedPiece[] = []
  let at = 0
  for (const { start, end, who } of namesIn(text, on)) {
    if (start > at) pieces.push({ text: text.slice(at, start) })
    pieces.push({ text: text.slice(start, end), who })
    at = end
  }
  if (at < text.length) pieces.push({ text: text.slice(at) })
  return pieces
}

/** What is left of the words once the names are out. */
export const wordsBesideNames = (text: string, on: Nameable): string =>
  namedPieces(text, on)
    .flatMap((piece) => (piece.who ? [] : [piece.text]))
    .join('')

export interface ResolvedMentions {
  /** the people the words name, each once */
  ids: string[]
  /** the agents they name, each once: a role by the name it has now. The first one is the
   *  one that is asked, when its author may ask it */
  agents: string[]
}

/** Who the words name, in the order they are named. */
export function resolveMentions(text: string, on: Nameable): ResolvedMentions {
  const ids = new Set<string>()
  const agents = new Set<string>()
  for (const { who } of namesIn(text, on)) {
    if (who.kind === 'person') for (const id of who.ids) ids.add(id)
    else agents.add(who.kind === 'agent' ? who.name : who.role.name)
  }
  return { ids: [...ids], agents: [...agents] }
}

/** The `@query` being typed at the caret, if any: from an `@` where a mention
 *  may start (findMentions' rule), up to the caret, on one line. Names have
 *  spaces, so the query may too, up to a length no name reaches. */
export function activeMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0) return null
  if (!startsMention(before[at - 1])) return null
  const query = before.slice(at + 1)
  if (query.length > MAX_AGENT_NAME || /[\n@]/.test(query) || /^\s/.test(query) || /\s{2}/.test(query)) return null
  return { start: at, query }
}

/** Whether a name answers a typed query: the whole name, or any of its words,
 *  starts with it. A trailing space counts, so `@Ana ` still leads to
 *  `Ana Souza` but a name just picked (`@Ana Souza `) answers nothing more. */
export function nameMatches(name: string, query: string): boolean {
  const q = query.trimStart().toLowerCase()
  if (!q) return true
  const n = name.toLowerCase()
  return n.startsWith(q) || n.split(/\s+/).some((word) => word.startsWith(q))
}

/** The text with every agent @mention turned into a plain name, except inside
 *  a person's mention: words an agent writes about a request must not become
 *  a new one, but `@Brand Smith` stays a mention of Brand Smith. */
export function withoutAgentMentions(text: string, people: readonly Mentionable[]): string {
  return namedPieces(text, { people })
    .map((piece) => (piece.who?.kind === 'person' ? piece.text : withoutMentions(piece.text)))
    .join('')
}
