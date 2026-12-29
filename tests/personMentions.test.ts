import { describe, expect, it } from 'vitest'
import { DEFAULT_ROLE_ID } from '../shared/agents.ts'
import {
  AGENT_PICK,
  activeMentionQuery,
  namedPieces,
  resolveMentions,
  withoutAgentMentions,
  findMentions,
  mentionedPeople,
  nameMatches,
  wordsBesideNames,
  type Mentionable,
  type Nameable,
} from '../shared/personMentions.ts'

const ana = { id: 'u1', name: 'Ana Souza' }
const anaB = { id: 'u2', name: 'Ana' }
const bo = { id: 'u3', name: 'Bo' }
const people = [anaB, ana, bo]

describe('findMentions', () => {
  it('finds a name with spaces, case aside', () => {
    expect(mentionedPeople('hey @ana souza, look', people)).toEqual([ana])
  })

  it('prefers the longer name over a prefix of it', () => {
    expect(findMentions('@Ana Souza and @Ana', people).map((m) => m.person.id)).toEqual(['u1', 'u2'])
  })

  it('needs the name to end where a letter would go on', () => {
    expect(mentionedPeople('@Bob is not Bo', people)).toEqual([])
    expect(mentionedPeople('thanks @Bo!', people)).toEqual([bo])
  })

  it('is not an email address', () => {
    expect(mentionedPeople('mail ana@Bo.com', people)).toEqual([])
  })

  it('reads an accent written as a combining mark as part of the name', () => {
    expect(mentionedPeople('@Jose\u0301 hi', [{ id: 'j', name: 'Jose' }])).toEqual([])
  })

  it('starts after punctuation, as the picker does', () => {
    expect(mentionedPeople('(@Bo)', people)).toEqual([bo])
    expect(activeMentionQuery('(@B', 3)).toEqual({ start: 1, query: 'B' })
  })

  it('lists each person once, in order', () => {
    expect(mentionedPeople('@Bo @Ana Souza @Bo', people)).toEqual([bo, ana])
  })
})

describe('activeMentionQuery', () => {
  it('reads the query typed after an @ at the caret', () => {
    expect(activeMentionQuery('hi @An', 6)).toEqual({ start: 3, query: 'An' })
    expect(activeMentionQuery('@Ana S', 6)).toEqual({ start: 0, query: 'Ana S' })
  })

  it('is nothing inside a word, across lines or after a space right after @', () => {
    expect(activeMentionQuery('ana@b', 5)).toBeNull()
    expect(activeMentionQuery('@a\nb', 4)).toBeNull()
    expect(activeMentionQuery('@ x', 3)).toBeNull()
  })
})

describe('nameMatches', () => {
  it('matches the start of the name or of any word', () => {
    expect(nameMatches('Ana Souza', 'sou')).toBe(true)
    expect(nameMatches('Ana Souza', 'ana s')).toBe(true)
    expect(nameMatches('Ana Souza', 'za')).toBe(false)
  })

  it('stops matching once the whole name and a space are typed', () => {
    expect(nameMatches('Ana Souza', 'ana ')).toBe(true)
    expect(nameMatches('Ana Souza', 'ana souza ')).toBe(false)
  })
})

describe('resolveMentions', () => {
  const ids = (text: string, everyone: Mentionable[], picked?: string[]) =>
    resolveMentions(text, { people: everyone, picked }).ids
  const sam1 = { id: 's1', name: 'Sam' }
  const sam2 = { id: 's2', name: 'sam' }

  it('reaches a name several people share only through the pick', () => {
    expect(ids('@Sam look', [sam1, sam2])).toEqual([])
    expect(ids('@Sam look', [sam1, sam2], ['s2'])).toEqual(['s2'])
    expect(ids('@Sam look', [sam2, sam1], ['s2'])).toEqual(['s2'])
  })

  it('gives a name to its owner, never to a shorter one', () => {
    expect(ids('@Ana Souza ok', people)).toEqual(['u1'])
    const brand = { id: 'b', name: `${DEFAULT_ROLE_ID} Fan` }
    expect(resolveMentions(`hi @${DEFAULT_ROLE_ID} Fan`, { people: [brand] })).toEqual({ ids: ['b'], agents: [] })
  })

  it('gives a picked role its name, over a person named like it, and the person keeps theirs when picked too', () => {
    const named = { id: 'p', name: DEFAULT_ROLE_ID }
    const text = `@${DEFAULT_ROLE_ID} tidy this`
    const role = `${AGENT_PICK}${DEFAULT_ROLE_ID}`
    expect(resolveMentions(text, { people: [named] })).toEqual({ ids: ['p'], agents: [] })
    expect(resolveMentions(text, { people: [named], picked: [role] })).toEqual({ ids: [], agents: ['Diazo'] })
    expect(resolveMentions(text, { people: [named], picked: [role, 'p'] })).toEqual({ ids: ['p'], agents: [] })
  })

  it('leaves a picked agent whose handle a shorter name begins', () => {
    const short = { id: 'p', name: 'cop' }
    expect(ids('@copy-editor please', [short], [`${AGENT_PICK}copy-editor`])).toEqual([])
  })
})

describe('outside agents in the words', () => {
  const agents = ['Claude Code', 'Codex', 'Design Bot']
  const read = (text: string, on: Nameable = {}) => resolveMentions(text, { people, agents, ...on })

  it('are named in any capitals, by the name they have', () => {
    expect(read('@CLAUDE CODE bigger, (@codex) too').agents).toEqual(['Claude Code', 'Codex'])
  })

  it('come out before the roles, of which they may have the first letters', () => {
    expect(read('@Design Bot look').agents).toEqual(['Design Bot'])
    expect(read('@design look').agents).toEqual(['Diazo'])
  })

  it('are read in the order of the words, each once, beside the people', () => {
    expect(read('@Codex then @Claude Code, @Bo and @codex, @ux')).toEqual({
      ids: ['u3'],
      agents: ['Codex', 'Claude Code', 'UX Lead'],
    })
  })

  it('leave a shared name to the person, unless the agent was picked', () => {
    const codex = { id: 'c', name: 'codex' }
    const both = { people: [codex] }
    expect(read('@Codex bigger', both)).toEqual({ ids: ['c'], agents: [] })
    expect(read('@Codex bigger', { ...both, picked: [`${AGENT_PICK}Codex`] })).toEqual({ ids: [], agents: ['Codex'] })
    expect(read('@Codex bigger', { ...both, picked: ['c'] })).toEqual({ ids: ['c'], agents: [] })
    /* two people and an agent: nobody's, as nobody was picked */
    const two = { people: [codex, { id: 'd', name: 'Codex' }] }
    expect(read('@Codex bigger', two)).toEqual({ ids: [], agents: [] })
  })

  it.each(['@Claude bigger', '@Claude Cod', '@Claude Codex', '@Claude  Code', 'claude code', 'me@Codex.dev', '@Code'])(
    'a name that is not whole asks nobody: %j',
    (text) => expect(read(text).agents).toEqual([]),
  )

  it('count when they were picked and left since', () => {
    expect(read('@Gemini bigger').agents).toEqual([])
    expect(read('@Gemini bigger', { picked: [`${AGENT_PICK}Gemini`] }).agents).toEqual(['Gemini'])
  })

  it('never take the name of Diazo or of a role', () => {
    expect(read('@Diazo bigger', { agents: ['Diazo', 'UX Lead'] }).agents).toEqual(['Diazo'])
  })
})

describe('namedPieces', () => {
  it('cuts the words around each name, and says who it is', () => {
    const on = { people, agents: ['Codex'] }
    expect(namedPieces('hi @Bo, @codex and @ux', on)).toEqual([
      { text: 'hi ' },
      { text: '@Bo', who: { kind: 'person', ids: ['u3'] } },
      { text: ', ' },
      { text: '@codex', who: { kind: 'agent', name: 'Codex' } },
      { text: ' and ' },
      { text: '@ux', who: { kind: 'role', role: expect.objectContaining({ name: 'UX Lead' }) } },
    ])
    expect(wordsBesideNames('hi @Bo, @codex and @ux', on)).toBe('hi ,  and ')
  })
})

describe('withoutAgentMentions', () => {
  it("turns agent mentions into names and keeps people's", () => {
    const fan = { id: 'f', name: `${DEFAULT_ROLE_ID} Fan` }
    expect(withoutAgentMentions(`@${DEFAULT_ROLE_ID} asked; cc @${DEFAULT_ROLE_ID} Fan`, [fan])).toBe(
      `${DEFAULT_ROLE_ID} asked; cc @${DEFAULT_ROLE_ID} Fan`,
    )
  })
})
