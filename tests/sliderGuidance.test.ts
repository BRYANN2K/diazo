import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../server/db/persist.ts', () => ({ saveCanvas: () => {}, saveFrame: () => {}, saveActivity: () => {} }))

import { DOOP_GUIDE, SLIDERS } from '../server/guide'
import { CHAT_SYSTEM, systemFor } from '../server/resident'
import { AGENT_ROLES } from '../shared/agents'
import { readSliders } from '../shared/sliders'

/** Its code: the lines set four spaces in or more, one piece for each run of them. */
const EXAMPLES = [...SLIDERS.matchAll(/(?:^ {4,}\S.*\n)+/gm)].map(([piece]) => piece.trimEnd())
/** The words without their line ends, so that a sentence reads as one. */
const TEXT = SLIDERS.replace(/\s+/g, ' ')

describe('what agents are told about sliders', () => {
  it('reaches MCP agents and every resident role in the same words, in one part of 40 lines at most', () => {
    expect(DOOP_GUIDE).toContain(`## Sliders — leave a few values to the hand\n\n${SLIDERS}\n`)
    expect(DOOP_GUIDE.split(SLIDERS)).toHaveLength(2)
    for (const role of AGENT_ROLES) expect(systemFor(role)).toContain(`Sliders:\n${SLIDERS}\n`)
    expect(SLIDERS.split('\n').length).toBeLessThanOrEqual(40)
  })

  it('shows two pieces of docs/sliders.md, word for word, and the first is a slider that works', () => {
    const docs = readFileSync('docs/sliders.md', 'utf8')
    expect(EXAMPLES).toHaveLength(2)
    expect(docs).toContain(EXAMPLES[0]!.trim())
    expect(docs).toContain(EXAMPLES[1]!)
    const { sliders, skipped } = readSliders(EXAMPLES[0]!)
    expect(skipped).toEqual([])
    expect(sliders).toMatchObject([{ name: 'Water', variable: '--water', text: '40' }])
  })

  it.each([
    ['where one is written', 'at the top of the frame, straight in <head> or in <body>, never inside an element'],
    ['when', 'three to five in each new frame you draw, without being asked'],
    ['the drawings without', 'None in a picture or in the main of a component'],
    ['the frames where somebody has to ask', 'an imported page, or a frame that was already there, only when somebody'],
    ['a frame drawn again', 'keep the sliders it has, with their values'],
    ['which ones', 'a name from everyday life'],
    ['both ends', 'Both ends give a drawing one could keep'],
    ['an end that breaks', 'check_frame says where a number breaks the layout, on a phone too. Bring that end in'],
    ['the grip', 'data-doop-grip="--water"'],
    ['frames that go together', 'the same variable, the same kind, the same ends'],
    ['a frame that joins others', 'takes the values they have now'],
    ['a component', 'var(--corners, 16)'],
    ['a token', '--radius-lg:calc(var(--corners) * 1px)'],
    ['a thing that is not in the drawing', 'with two choices: "Draw some first" and "Leave it"'],
    ['some sliders', 'three to five, and nothing else changes in the frame'],
    ['a value set by hand', 'A value that a person set stays, whatever you write'],
    ['how to ask', 'write it with its reason on the same <style>: data-why="'],
    ['not to wait', 'do not wait, go on with the rest'],
    ['how to take one out', 'write its value where the frame reads it'],
    ['the last sentence', '"I left four sliders. Pull the sun, or the water."'],
  ])('says %s', (_, words) => expect(TEXT).toContain(words))

  it('has the first turn of a request start a design for sliders, whatever the number of frames', () => {
    const rule = CHAT_SYSTEM.split('\n').find((line) => line.startsWith('- Sliders'))
    expect(rule).toContain('a clear change, on one frame or on twelve')
    expect(rule).toContain('call start_design at once with every frame it is about, never a plan')
  })
})
