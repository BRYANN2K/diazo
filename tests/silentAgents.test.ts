import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor } from '../shared/types'

/* persistence is not under test: when an agent that went silent leaves is */
vi.mock('../server/db/persist.ts', () => ({
  saveTask: () => {},
  saveFeedback: () => {},
  saveComment: () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
  saveCanvas: () => {},
  saveFrame: () => {},
}))

/* the clock is the test's: it stands still but where a test moves it */
const START = Date.UTC(2026, 11, 27, 9)
vi.useFakeTimers({ now: START, toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')

const agent: Actor = { name: 'Robin', kind: 'agent', color: '#10cbff' }
let canvasId: string
/** what the room was told to take away, with the second it was told */
let left: string[]

const seconds = () => (Date.now() - START) / 1000
const at = (second: number) => {
  vi.setSystemTime(START + second * 1000)
  actions.expireSilentAgents(Date.now())
}
const working = () => actions.getTasks(canvasId).filter((task) => !task.endedAt).length

beforeEach(() => {
  vi.setSystemTime(START)
  left = []
  actions.wire(
    (_canvas, message) => {
      if (message.type === 'frame:streaming' && !message.active) left.push(`drawing ${seconds()}`)
    },
    () => {},
    (_canvas, name) => left.push(`${name} ${seconds()}`),
  )
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map(),
    activity: new Map(),
    decisions: new Map(),
    proposals: new Map(),
  })
  canvasId = store.createCanvas('silent', 'maya').id
})

const newFrame = (name: string) => actions.createFrame(canvasId, { name }, agent)!.id
const draw = (frameId: string, start = false) =>
  actions.appendFrameHtml(frameId, start ? '<!doctype html><html><body><h1>Half' : ' more', agent, { start })

describe('an agent that goes silent', () => {
  it.each([
    ['said what it was doing', true],
    ['said nothing', false],
  ])('leaves with what it was drawing, 30 seconds after its last sign, when it %s', (_, says) => {
    if (says) actions.setAgentStatus(canvasId, agent, 'Drawing the report')
    draw(newFrame('Report'), true)
    at(30)
    expect(left).toEqual([])
    at(30.1)
    expect([...left].sort()).toEqual(['Robin 30.1', 'drawing 30.1'])
    expect(working()).toBe(0)
    /* once */
    at(90)
    expect(left).toHaveLength(2)
  })

  it('counts from its last sign, whatever that sign was', () => {
    draw(newFrame('Report'), true)
    at(20)
    actions.heartbeatAgent(canvasId, agent)
    at(45)
    expect(left).toEqual([])
    at(50.1)
    expect([...left].sort()).toEqual(['Robin 50.1', 'drawing 50.1'])
  })

  it('stays as long as it gives signs, and so does what it draws', () => {
    actions.setAgentStatus(canvasId, agent, 'Waiting for the model')
    draw(newFrame('Report'), true)
    for (let second = 15; second <= 300; second += 15) {
      at(second)
      actions.heartbeatAgent(canvasId, agent)
    }
    expect(left).toEqual([])
    expect(working()).toBe(1)
  })

  it('does not keep a frame it left half drawn for another one', () => {
    draw(newFrame('First'), true)
    at(10)
    const second = newFrame('Second')
    draw(second, true)
    at(25)
    draw(second)
    at(31)
    expect(left).toEqual(['drawing 31'])
    at(55.1)
    expect([...left].sort()).toEqual(['Robin 55.1', 'drawing 31', 'drawing 55.1'])
  })
})
