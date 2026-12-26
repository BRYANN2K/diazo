import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Run } from '../shared/runs'
import type { ActivityItem, Presence } from '../shared/types'
import { frameHolders } from '../src/lib/frameHolders'
import { knownAgents, whoIs, whoWrote, type Myself } from '../src/lib/presence'

const me: Myself = { userId: 'maya', clientId: 'tab-1', name: 'Maya' }
const guest: Myself = { clientId: 'tab-1', name: 'Quiet Fox' }

describe('who somebody is', () => {
  it('is you for your account, in another tab too', () => {
    expect(whoIs({ kind: 'user', userId: 'maya', clientId: 'tab-1', name: 'Maya' }, me)).toBe('you')
    expect(whoIs({ kind: 'user', userId: 'maya', clientId: 'tab-2', name: 'Maya' }, me)).toBe('you')
  })

  it('is another person for another account, even with your name', () => {
    expect(whoIs({ kind: 'user', userId: 'rui', clientId: 'tab-3', name: 'Maya' }, me)).toBe('others')
  })

  it('is the tab for a guest', () => {
    expect(whoIs({ kind: 'user', clientId: 'tab-1', name: 'Quiet Fox' }, guest)).toBe('you')
    expect(whoIs({ kind: 'user', clientId: 'tab-2', name: 'Quiet Fox' }, guest)).toBe('others')
    expect(whoIs({ kind: 'user', userId: 'maya', clientId: 'tab-2', name: 'Maya' }, guest)).toBe('others')
  })

  it('is your name where there is no account and no tab: a line of the activity', () => {
    expect(whoIs({ kind: 'user', name: 'Maya' }, me)).toBe('you')
    expect(whoIs({ kind: 'user', name: 'Rui' }, me)).toBe('others')
  })

  it('is an agent for an agent, even one with your account or your name', () => {
    expect(whoIs({ kind: 'agent', userId: 'maya', clientId: 'tab-1', name: 'Maya' }, me)).toBe('agent')
  })
})

describe('who wrote a comment', () => {
  const agents = knownAgents({
    presences: {
      a: { clientId: 'a', name: 'Claude Code', kind: 'agent', color: '#123456' },
      b: { clientId: 'b', name: 'Rui', kind: 'user', color: '#123456' },
    },
    runs: [{ agent: 'Codex' } as Run],
    activity: [
      { actorKind: 'agent', actorName: 'Cursor' } as ActivityItem,
      { actorKind: 'user', actorName: 'Ana' } as ActivityItem,
    ],
  })

  it('is an agent without an account', () => {
    expect(whoWrote({ from: 'Diazo' }, agents, me)).toBe('agent')
  })

  it.each(['Claude Code', 'Codex', 'Cursor'])('is an agent under a name the canvas knows: %s', (from) => {
    /* an agent from outside writes with the account of the person who connected it */
    expect(whoWrote({ from, fromUserId: 'maya' }, agents, me)).toBe('agent')
  })

  it('is its account otherwise', () => {
    expect(whoWrote({ from: 'Maya', fromUserId: 'maya' }, agents, me)).toBe('you')
    expect(whoWrote({ from: 'Rui', fromUserId: 'rui' }, agents, me)).toBe('others')
    expect(whoWrote({ from: 'Ana', fromUserId: 'ana' }, agents, me)).toBe('others')
  })
})

describe('who holds a frame', () => {
  const rui: Presence = {
    clientId: 'r',
    userId: 'rui',
    name: 'Rui',
    kind: 'user',
    color: '#123456',
    activeFrameId: 'f',
  }
  const claude: Presence = { clientId: 'c', name: 'Claude', kind: 'agent', color: '#123456', activeFrameId: 'f' }
  const hold = (over: Partial<Parameters<typeof frameHolders>[0]>) =>
    frameHolders({ frameId: 'f', presences: {}, note: undefined, picked: false, me, ...over })

  it('is nobody, then you, then another person', () => {
    expect(hold({})).toEqual([])
    expect(hold({ picked: true }).map((h) => h.who)).toEqual(['you'])
    expect(hold({ presences: { r: rui } }).map((h) => [h.who, h.name])).toEqual([['others', 'Rui']])
    expect(hold({ presences: { r: { ...rui, activeFrameId: 'g' } } })).toEqual([])
  })

  it('puts the agent first, then you, then the others', () => {
    expect(hold({ presences: { r: rui, c: claude }, picked: true }).map((h) => h.who)).toEqual([
      'agent',
      'you',
      'others',
    ])
  })

  it('counts an account once, however many tabs hold the frame', () => {
    const otherTab = { ...rui, clientId: 'r2' }
    expect(hold({ presences: { r: rui, r2: otherTab } })).toHaveLength(1)
    const mine = { ...rui, clientId: 'tab-2', userId: 'maya', name: 'Maya' }
    expect(hold({ presences: { 'tab-2': mine } }).map((h) => [h.who, h.here])).toEqual([['you', undefined]])
    expect(hold({ presences: { 'tab-2': mine }, picked: true }).map((h) => [h.who, h.here])).toEqual([['you', true]])
  })
})

it('paints nobody with the colour the server sends', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file))
  const readers = files.filter((file) => {
    const code = readFileSync(join('src', file), 'utf8')
    return (
      /\b(colorFor|actorColor|selfColor)\b/.test(code) || /\b(leader|presence|peer|editor|actor)\??\.color\b/.test(code)
    )
  })
  expect(readers).toEqual([])
})
