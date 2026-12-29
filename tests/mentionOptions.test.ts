import { describe, expect, it, vi } from 'vitest'
import { AGENT_ROLES } from '../shared/agents'

vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null, isPending: false }) } }))
const { optionsFor } = await import('../src/components/MentionPicker')

const people = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `Person ${i}` }))
const kinds = (options: ReturnType<typeof optionsFor>) => options.map((o) => o.kind).join(' ')

describe('the list behind @', () => {
  it('keeps three places for the roles among thirty people', () => {
    const options = optionsFor('', people(30), AGENT_ROLES)
    expect(kinds(options)).toBe('person person person agent agent agent')
    expect(options.find((o) => o.kind === 'agent')).toMatchObject({ role: { name: 'Diazo' } })
  })

  it('gives each kind the places that the other leaves', () => {
    expect(kinds(optionsFor('', people(1), AGENT_ROLES))).toBe('person agent agent agent agent agent')
    expect(kinds(optionsFor('person', people(30), AGENT_ROLES))).toBe(Array(6).fill('person').join(' '))
    expect(kinds(optionsFor('', people(30), []))).toBe(Array(6).fill('person').join(' '))
  })
})
