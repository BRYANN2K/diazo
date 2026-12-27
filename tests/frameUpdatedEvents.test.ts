import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor } from '../shared/types'

vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveFrame: () => {},
  saveActivity: () => {},
  saveFrameVersion: () => {},
  saveTask: () => {},
  saveComponent: () => {},
}))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { onCanvasEvent } = await import('../server/events.ts')

/**
 * A `frame.updated` webhook fires on what a person would call a change to the frame: its
 * design, name, size or page. A drag on the board is not one, and a stream is one change,
 * announced when it is done.
 */

const agent: Actor = { name: 'Diazo', kind: 'agent', color: '#e8650a' }
const page = (body: string) => `<!doctype html><html><head></head><body>${body}</body></html>`

let heard: string[] = []
let off: () => void = () => {}

beforeEach(() => {
  heard = []
  off = onCanvasEvent((_canvasId, event) => {
    if (event.type === 'frame.updated') heard.push(event.frame.id)
  })
})
afterEach(() => off())

function newFrame() {
  const canvasId = store.createCanvas('events', 'owner').id
  return actions.createFrame(canvasId, { name: 'Hero', html: page('<h1>Hi</h1>') }, agent)!
}

describe('frame.updated on the canvas event bus', () => {
  it('fires when the design, name or size changes', () => {
    const frame = newFrame()
    actions.updateFrame(frame.id, { html: page('<h1>Hello</h1>') }, agent)
    actions.updateFrame(frame.id, { name: 'Hero v2' }, agent)
    actions.updateFrame(frame.id, { width: frame.width + 40 }, agent)
    expect(heard).toEqual([frame.id, frame.id, frame.id])
  })

  it('stays quiet for a move on the board or a write that changes nothing', () => {
    const frame = newFrame()
    actions.updateFrame(frame.id, { x: frame.x + 100, y: frame.y + 50 }, agent)
    actions.updateFrame(frame.id, { name: 'Hero' }, agent)
    expect(heard).toEqual([])
  })

  it('announces a stream once, when it is done', () => {
    const frame = newFrame()
    actions.appendFrameHtml(frame.id, '<!doctype html><html><body><h1>One</h1>', agent, { start: true })
    actions.appendFrameHtml(frame.id, '<p>Two</p>', agent)
    expect(heard).toEqual([])
    actions.appendFrameHtml(frame.id, '</body></html>', agent, { done: true })
    expect(heard).toEqual([frame.id])
  })

  it('announces a slider that an agent moves once, and says nothing when it sends the same one again', () => {
    const water = (value: number) =>
      `<style data-doop-slider="Water" data-min="0" data-max="9" data-step="1">:root{--water:${value}}</style>`
    const frame = newFrame()
    actions.updateFrame(frame.id, { html: page(water(4)) }, agent)
    expect(heard).toEqual([frame.id])
    actions.updateFrame(frame.id, { html: page(water(4)) }, agent)
    expect(heard).toEqual([frame.id])
    actions.updateFrame(frame.id, { html: page(water(5)) }, agent)
    expect(heard).toEqual([frame.id, frame.id])
  })
})
