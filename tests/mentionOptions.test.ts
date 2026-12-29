import { describe, expect, it } from 'vitest'
import { AGENT_ROLES } from '../shared/agents'
import type { OutsideAgent } from '../shared/outsideAgents'
import { mentionGroups, pickId } from '../src/lib/mentionList'

const DAY = 24 * 60 * 60 * 1000
const NOW = 400 * DAY
const people = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `Person ${i}` }))
const agent = (name: string, more: Partial<OutsideAgent> = {}): OutsideAgent => ({
  name,
  isHere: false,
  drewFrame: false,
  lastAt: NOW - DAY,
  owners: [],
  ...more,
})
const list = (query: string, more: Partial<Parameters<typeof mentionGroups>[1]> = {}) =>
  mentionGroups(query, { people: people(20), agents: [agent('Claude Code')], asks: true, now: NOW, ...more })
const kinds = (groups: ReturnType<typeof list>) => groups.map((g) => `${g.kind} ${g.options.length}`)

describe('the list behind @', () => {
  it('has the people, the agents, then Diazo and its roles, every one of them', () => {
    const groups = list('')
    expect(kinds(groups)).toEqual(['person 20', 'agent 1', `role ${AGENT_ROLES.length}`])
    expect(groups[2]!.options[0]).toMatchObject({ role: { name: 'Diazo' } })
  })

  it('narrows the three at once, and a group with nobody in it is not there', () => {
    const crowd = [...people(3), { id: 'c', name: 'Clara' }]
    expect(kinds(list('cla', { people: crowd }))).toEqual(['person 1', 'agent 1'])
    expect(kinds(list('co', { people: crowd }))).toEqual(['agent 1', 'role 2'])
    expect(kinds(list('person 1'))).toEqual(['person 11'])
    expect(list('nobody')).toEqual([])
    expect(kinds(list('', { people: [], agents: [] }))).toEqual([`role ${AGENT_ROLES.length}`])
  })

  it('has the people alone for somebody who may not ask an agent', () => {
    expect(kinds(list('', { asks: false }))).toEqual(['person 20'])
    expect(list('claude', { asks: false })).toEqual([])
  })

  it('begins with the agent that drew the page, and finds one gone for a month by its name alone', () => {
    const agents = [
      agent('Codex'),
      agent('Old Hand', { lastAt: NOW - 31 * DAY }),
      agent('Claude Code', { drewFrame: true }),
      agent('Old but here', { lastAt: NOW - 31 * DAY, isHere: true }),
    ]
    const names = (query: string) =>
      list(query, { agents, people: [] })
        .filter((g) => g.kind === 'agent')
        .flatMap((g) => g.options.map(pickId))
    expect(names('')).toEqual(['agent:Claude Code', 'agent:Codex', 'agent:Old but here'])
    expect(names('old')).toEqual(['agent:Old Hand', 'agent:Old but here'])
  })
})
