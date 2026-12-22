import { beforeEach, describe, expect, it } from 'vitest'
import { awaitsDesign, draftedFrames, frameNote, markPending, type FrameNoteSource } from '../src/lib/frameRuns'
import type { Run } from '../shared/runs'
import type { Presence } from '../shared/types'

/* The label after a frame's name (src/lib/frameRuns.ts): which one of the
   agents' runs it speaks for, and how it stays cheap on a large canvas. */

let made = 0

function run(patch: Partial<Run>): Run {
  made++
  return {
    id: `run-${made}`,
    canvasId: 'c',
    kind: 'chat',
    agent: 'Diazo',
    owner: { name: 'Ann' },
    state: 'running',
    title: 'Pricing',
    frameIds: [],
    attempt: 1,
    tokensIn: 0,
    tokensOut: 0,
    createdAt: made,
    ...patch,
  }
}

const agentOn = (activeFrameId: string | null, name = 'Diazo'): Record<string, Presence> => ({
  [`agent:${name}`]: { clientId: `agent:${name}`, name, color: '#000', kind: 'agent', activeFrameId },
})

const canvas = (patch: Partial<FrameNoteSource>): FrameNoteSource => ({
  runs: [],
  pendingFrames: {},
  presences: {},
  streams: {},
  ...patch,
})

beforeEach(() => {
  made = 0
})

describe('what a frame says of the runs', () => {
  it('is being drawn while its run works on it, with the step the run is on', () => {
    const at = run({ frameIds: ['a', 'b'], progress: { index: 3, total: 5, label: 'Tiers' } })
    const source = canvas({ runs: [at], presences: agentOn('b') })
    expect(frameNote(source, 'b')).toEqual({ kind: 'drafting', agent: 'Diazo', step: { index: 3, total: 5 } })
    expect(frameNote(source, 'a')).toBeUndefined()
  })

  it('shows no number for a run that says no steps', () => {
    const source = canvas({ runs: [run({ frameIds: ['a'] })], presences: agentOn('a') })
    expect(frameNote(source, 'a')).toEqual({ kind: 'drafting', agent: 'Diazo' })
  })

  it('is not being drawn once the run is over, or by an agent with nothing to do there', () => {
    const over = canvas({ runs: [run({ state: 'stopped', frameIds: ['a'] })], presences: agentOn('a') })
    expect(frameNote(over, 'a')).toBeUndefined()
    const elsewhere = canvas({ runs: [run({ frameIds: ['b'] })], presences: agentOn('a') })
    expect(frameNote(elsewhere, 'a')).toBeUndefined()
    const reading = canvas({ runs: [run({ frameIds: ['a'] })], presences: agentOn(null) })
    expect(frameNote(reading, 'a')).toBeUndefined()
  })

  it('is being drawn while a design streams in, with or without a run', () => {
    const source = canvas({ streams: { a: { name: 'Codex' } } })
    expect(frameNote(source, 'a')).toEqual({ kind: 'drafting', agent: 'Codex' })
  })

  it('waits for an answer while the run that points at it asks', () => {
    const asked = run({ state: 'needs_input', frameIds: ['a'] })
    expect(frameNote(canvas({ runs: [asked] }), 'a')).toEqual({ kind: 'waiting', agent: 'Diazo' })
    expect(frameNote(canvas({ runs: [{ ...asked, state: 'running' }] }), 'a')).toBeUndefined()
  })

  it('says what a run left until somebody decides, and only for the frames it wrote', () => {
    const left = run({ state: 'needs_review', frameIds: ['seen', 'a', 'b'] })
    const pendingFrames = { [left.id]: { a: 'changed', b: 'created' } } as const
    const source = canvas({ runs: [left], pendingFrames })
    expect(frameNote(source, 'a')).toEqual({ kind: 'changed', agent: 'Diazo' })
    expect(frameNote(source, 'b')).toEqual({ kind: 'created', agent: 'Diazo' })
    expect(frameNote(source, 'seen')).toBeUndefined()
    const kept = markPending(pendingFrames, { runId: left.id, frameId: 'a', change: null })
    expect(frameNote({ ...source, pendingFrames: kept }, 'a')).toBeUndefined()
    expect(frameNote({ ...source, pendingFrames: kept }, 'b')?.kind).toBe('created')
  })

  it('leaves the frames of a stopped run alone, and marks them again when it is retried', () => {
    const cut = run({ state: 'stopped', frameIds: ['a'] })
    const source = canvas({ runs: [cut], pendingFrames: { [cut.id]: { a: 'changed' } } })
    expect(frameNote(source, 'a')).toBeUndefined()
    expect(frameNote({ ...source, runs: [{ ...cut, state: 'queued' }] }, 'a')?.kind).toBe('changed')
  })

  it('puts the drawing first, then the question, then the review, and the newest run over an older one', () => {
    const older = run({ state: 'needs_review', agent: 'Codex', frameIds: ['a'] })
    const newer = run({ state: 'needs_review', frameIds: ['a'] })
    const asked = run({ state: 'needs_input', frameIds: ['a'] })
    const drawn = run({ frameIds: ['a'] })
    const source = canvas({ pendingFrames: { [older.id]: { a: 'created' }, [newer.id]: { a: 'changed' } } })
    expect(frameNote({ ...source, runs: [newer, older] }, 'a')).toEqual({ kind: 'changed', agent: 'Diazo' })
    expect(frameNote({ ...source, runs: [asked, newer, older] }, 'a')?.kind).toBe('waiting')
    const all = { ...source, runs: [drawn, asked, newer, older], presences: agentOn('a') }
    expect(frameNote(all, 'a')?.kind).toBe('drafting')
  })
})

describe('an empty frame', () => {
  it('awaits a design while the run that made it is at work, whatever the run is on', () => {
    const made = run({ frameIds: ['a', 'b'] })
    const pendingFrames = { [made.id]: { a: 'created', b: 'created', old: 'changed' } } as const
    const source = canvas({ runs: [made], pendingFrames, presences: agentOn('a') })
    expect(['a', 'b', 'old', 'by-hand'].map((id) => awaitsDesign(source, id))).toEqual([true, true, false, false])
    const asks = { ...source, runs: [{ ...made, state: 'needs_input' as const }] }
    expect(awaitsDesign(asks, 'b')).toBe(true)
  })

  it('awaits nothing once the run left it, stopped or was done', () => {
    for (const state of ['needs_review', 'stopped', 'failed', 'done'] as const) {
      const over = run({ state, frameIds: ['a'] })
      const source = canvas({ runs: [over], pendingFrames: { [over.id]: { a: 'created' } }, presences: agentOn('a') })
      expect(awaitsDesign(source, 'a'), state).toBe(false)
    }
  })

  it('awaits a design when an agent starts on it, though a person made it', () => {
    expect(awaitsDesign(canvas({ streams: { mine: { name: 'Codex' } } }), 'mine')).toBe(true)
  })
})

describe('the frames being drawn', () => {
  it('names each with its agent, and stays the same list until one starts or ends', () => {
    const at = run({ frameIds: ['a'], progress: { index: 1, total: 2, label: 'Layout' } })
    const source = canvas({ runs: [at], presences: agentOn('a'), streams: { b: { name: 'Codex' } } })
    const drawn = draftedFrames(source)
    expect(drawn).toEqual([
      { frameId: 'a', agent: 'Diazo' },
      { frameId: 'b', agent: 'Codex' },
    ])
    const further = { ...source, runs: [{ ...at, progress: { index: 2, total: 2, label: 'Copy' } }] }
    expect(draftedFrames(further)).toBe(drawn)
    expect(draftedFrames({ ...further, streams: {} })).toEqual([{ frameId: 'a', agent: 'Diazo' }])
  })
})

describe('on a large canvas', () => {
  it('keeps a note that says the same, so its frame does not render again', () => {
    const at = run({ frameIds: ['a'], progress: { index: 1, total: 2, label: 'Layout' } })
    const source = canvas({ runs: [at], presences: agentOn('a') })
    const note = frameNote(source, 'a')
    const spent = { ...source, runs: [{ ...at, tokensOut: 900 }] }
    expect(frameNote(spent, 'a')).toBe(note)
    const moved = { ...source, runs: [{ ...at, progress: { index: 2, total: 2, label: 'Copy' } }] }
    expect(frameNote(moved, 'a')).not.toBe(note)
  })

  it('reads the runs once per change, however many frames ask', () => {
    let reads = 0
    const left = run({ state: 'needs_review' })
    const pendingFrames = Object.defineProperty({}, left.id, {
      enumerable: true,
      get: () => {
        reads++
        return { 'frame-7': 'changed' }
      },
    })
    const source = canvas({ runs: [left], pendingFrames })
    const noted = Array.from({ length: 1_000 }, (_, i) => frameNote({ ...source }, `frame-${i}`)).filter(Boolean)
    expect(noted).toHaveLength(1)
    expect(reads).toBe(1)
  })
})
