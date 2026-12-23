import { describe, expect, it } from 'vitest'
import type { Presence } from '../shared/types'
import { isOnFrame } from '../src/lib/presence'

const someone = (extra: Partial<Presence>) =>
  ({ id: 'x', name: 'Ann', kind: 'human', color: '#f00', activeFrameId: 'f1', ...extra }) as Presence

describe('who is on a frame', () => {
  it('is who says so, a person or an agent of somebody', () => {
    expect(isOnFrame(someone({}), 'f1')).toBe(true)
    expect(isOnFrame(someone({}), 'f2')).toBe(false)
    expect(isOnFrame(someone({ name: 'Ann’s Codex', kind: 'agent' }), 'f1')).toBe(true)
  })

  it('is no longer the built-in agent once its work is over', () => {
    const agent = someone({ name: 'Diazo', kind: 'agent' })
    expect(isOnFrame({ ...agent, status: 'Drawing the hero' }, 'f1')).toBe(true)
    expect(isOnFrame(agent, 'f1')).toBe(false)
  })
})
