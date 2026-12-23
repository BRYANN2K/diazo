import { describe, expect, it } from 'vitest'
import type { PendingFrames, Run, RunEvent, RunFrame } from '../shared/runs'
import type { Canvas, Frame } from '../shared/types'
import { isPending, isTakenOver, runEnd, settledWith, splitFrames, withUndone } from '../src/lib/runFrames'
import { aCanvas, aFrame, aRun, eventsOf } from './askRows'

const left = (frameId: string, extra: Partial<RunFrame> = {}): RunFrame => ({
  frameId,
  name: frameId,
  change: 'created',
  decision: 'pending',
  exists: true,
  editedSince: false,
  ...extra,
})
const component = (id: string, mainFrameId: string) => ({ id, name: id, mainFrameId })
const components = [component('c', 'button')] as unknown as Canvas['components']

describe('the frames of a run', () => {
  it('wait while nobody decided and they are still there', () => {
    expect(isPending(left('login'))).toBe(true)
    expect(isPending(left('login', { decision: 'kept' }))).toBe(false)
    expect(isPending(left('login', { exists: false }))).toBe(false)
  })

  it('are the screens asked for, apart from the components made for them', () => {
    const frames = [left('button'), left('login')]
    expect(splitFrames(frames, components)).toEqual({ screens: [frames[1]], parts: [frames[0]] })
    expect(splitFrames(frames, undefined)).toEqual({ screens: frames, parts: [] })
  })

  it('keep a component with the screens when it was changed: other pages wear it too', () => {
    const frames = [left('button', { change: 'changed' }), left('login')]
    expect(splitFrames(frames, components)).toEqual({ screens: frames, parts: [] })
  })

  it('are the components when nothing else was made', () => {
    const frames = [left('button')]
    expect(splitFrames(frames, components)).toEqual({ screens: frames, parts: [] })
  })
})

describe('what a decision settles', () => {
  /* two pages, and three components made for them: the card holds the button */
  const all = [left('button'), left('field'), left('card'), left('login'), left('signup')]
  const defs = [component('c-button', 'button'), component('c-field', 'field'), component('c-card', 'card')]
  const holds = (...ids: string[]) => ids.map((id) => `<doop-c data-doop-instance="${id}"></doop-c>`).join('')
  const run = { createdAt: 100 }
  const canvasOf = (html: Record<string, string>, extra: Record<string, Partial<Frame>> = {}) =>
    aCanvas('edit', {
      components: defs as unknown as Canvas['components'],
      frames: Object.entries(html).map(([id, markup]) => aFrame(id, { html: markup, updatedAt: 150, ...extra[id] })),
    })
  const canvas = canvasOf({
    button: '<button data-doop-component="c-button"></button>',
    field: '<input data-doop-component="c-field">',
    card: `<div data-doop-component="c-card">${holds('c-button')}</div>`,
    login: holds('c-field', 'c-card'),
    signup: holds('c-field'),
  })
  const but = (decided: Record<string, 'kept' | 'reverted'>) =>
    all.map((frame) => ({ ...frame, decision: decided[frame.frameId] ?? frame.decision }))
  const discard = (chosen: string[] | undefined, frames = all, on = canvas, cut = false) =>
    settledWith(run, { decision: 'revert', ...(chosen ? { chosen } : {}), cut }, frames, on)

  it('is all of it when no frame is named', () => {
    expect(settledWith(run, { decision: 'keep' }, all, canvas)).toEqual({
      keep: ['login', 'signup', 'button', 'field', 'card'],
      revert: [],
    })
    expect(discard(undefined).revert).toEqual(['login', 'signup', 'button', 'field', 'card'])
  })

  it('is one page alone while another waits: the components are for both', () => {
    expect(discard(['login'])).toEqual({ keep: [], revert: ['login'] })
    expect(settledWith(run, { decision: 'keep', chosen: ['login'] }, all, canvas)).toEqual({
      keep: ['login'],
      revert: [],
    })
  })

  it('takes the components with the last page, but for the ones a page kept uses', () => {
    /* the page of the login is on the canvas for good */
    expect(discard(['signup'], but({ login: 'kept' }))).toEqual({
      keep: ['button', 'field', 'card'],
      revert: ['signup'],
    })
    expect(discard(['login'], but({ signup: 'kept' }))).toEqual({
      keep: ['field'],
      revert: ['login', 'button', 'card'],
    })
  })

  it('leaves a component to a frame somebody else made of it', () => {
    const copied = canvasOf({ ...htmlOf(canvas), copy: holds('c-card') })
    /* the card stays, and the button in it */
    expect(discard(undefined, all, copied)).toEqual({ keep: ['button', 'card'], revert: ['login', 'signup', 'field'] })
  })

  it('takes a page whose markup is not here for one that may use them, unless it is older', () => {
    const elsewhere = { ...htmlOf(canvas), other: '' }
    const recent = canvasOf(elsewhere, { other: { htmlDeferred: true, updatedAt: 120 } })
    expect(discard(undefined, all, recent).keep).toEqual(['button', 'field', 'card'])
    const older = canvasOf(elsewhere, { other: { htmlDeferred: true, updatedAt: 90 } })
    expect(discard(undefined, all, older).keep).toEqual([])
  })

  it('leaves them all when the page is cut, to be put elsewhere', () => {
    expect(discard(['login', 'signup'], all, canvas, true)).toEqual({
      keep: ['button', 'field', 'card'],
      revert: ['login', 'signup'],
    })
  })

  it('is one component alone when that is what was named', () => {
    expect(discard(['button'])).toEqual({ keep: [], revert: ['button'] })
  })

  it('is nothing for a frame already decided on, or gone', () => {
    const frames = [left('login', { decision: 'kept' }), left('signup', { exists: false })]
    expect(discard(['login', 'signup'], frames)).toEqual({ keep: [], revert: [] })
  })
})

const htmlOf = ({ frames }: Canvas) => Object.fromEntries(frames.map(({ id, html }) => [id, html]))

describe('how a review ended', () => {
  const decided = (...all: [frameId: string, decision: 'keep' | 'revert'][]): RunEvent[] =>
    eventsOf(all.map(([frameId, decision]) => ({ type: 'review_decision', payload: { frameId, decision } }) as never))
  const at = (frames: string[], extra: Partial<Parameters<typeof runEnd>[1]> = {}) => ({
    canvas: aCanvas('edit', { frames: frames.map((id) => aFrame(id)) }),
    undone: {},
    runEvents: {},
    ...extra,
  })

  it('is what the run says', () => {
    const run = aRun('done', { outcome: 'kept', frameIds: ['login'] })
    expect(runEnd(run, at(['login']))).toBe('kept')
    expect(runEnd(aRun('needs_review'), at([]))).toBeUndefined()
  })

  it('is discarded when nothing it made is left, reverted when it was put back', () => {
    const run = aRun('done', { outcome: 'reverted', frameIds: ['login'] })
    expect(runEnd(run, at([]))).toBe('discarded')
    expect(runEnd(run, at(['login']))).toBe('reverted')
    /* not before the canvas is here */
    expect(runEnd(run, { ...at([]), canvas: null })).toBe('reverted')
  })

  it('is told by what it made, not by the pages it was only about', () => {
    const run = aRun('done', { outcome: 'reverted', frameIds: ['login', 'signup'] })
    const touched = (frameId: string, created: boolean) =>
      ({ type: 'frame_touched', payload: { frameId, name: frameId, ...(created ? { created } : {}) } }) as const
    const back = (frameId: string) =>
      ({ type: 'review_decision', payload: { frameId, name: frameId, decision: 'revert', by: 'Ann' } }) as const
    const after = (frames: string[], ...bodies: Parameters<typeof eventsOf>[0]) =>
      runEnd(run, at(frames, { runEvents: { run_1: eventsOf(bodies) } }))
    /* asked about the login page, it made the other one */
    expect(after(['login'], touched('signup', true), back('signup'))).toBe('discarded')
    /* what it had changed was put back, and somebody deleted it since */
    expect(after([], touched('login', false), back('login'))).toBe('reverted')
    expect(after([], touched('login', false), back('login'), touched('signup', true), back('signup'))).toBe('reverted')
  })

  it('is kept once the discard was undone, or partly', () => {
    const run = aRun('done', { outcome: 'reverted', frameIds: ['login', 'signup'] })
    const runEvents = { run_1: decided(['login', 'revert'], ['signup', 'revert']) }
    expect(runEnd(run, at(['login', 'signup'], { runEvents, undone: { run_1: ['login', 'signup'] } }))).toBe('kept')
    expect(runEnd(run, at(['login'], { runEvents, undone: { run_1: ['login'] } }))).toBe('mixed')
  })

  it('is nothing while it goes on: part of it was brought back, or the ask was sent again', () => {
    const undone = { run_1: ['login'] }
    expect(runEnd(aRun('needs_review', { frameIds: ['login', 'signup'] }), at(['login'], { undone }))).toBeUndefined()
    expect(runEnd(aRun('running', { frameIds: ['login'] }), at(['login'], { undone }))).toBeUndefined()
  })

  it('leaves the frames that came back as kept', () => {
    const frames = [left('login', { decision: 'reverted' }), left('signup', { decision: 'reverted' })]
    expect(withUndone(frames, ['login']).map(({ decision }) => decision)).toEqual(['kept', 'reverted'])
    expect(withUndone(frames)).toBe(frames)
  })
})

describe('a review a newer ask goes on from', () => {
  const canvas = aCanvas('edit', {
    frames: ['login', 'signup', 'button'].map((id) => aFrame(id)),
    components: components!,
  })
  const first = aRun('needs_review', { frameIds: ['login', 'button'], createdAt: 1 })
  const second = (state: Parameters<typeof aRun>[0], frameIds: string[]) =>
    aRun(state, { id: 'run_2', frameIds, createdAt: 2 })
  const among = (run: Run, other: Run, pendingFrames: PendingFrames = {}) =>
    isTakenOver(run, { runs: [run, other], canvas, pendingFrames })

  it('goes with that one, from the moment it is on the page', () => {
    expect(among(first, second('running', []))).toBe(false)
    expect(among(first, second('running', ['login']))).toBe(true)
    expect(among(first, second('needs_review', ['login']))).toBe(true)
  })

  it('is asked about again once that one is over', () => {
    expect(among(first, second('done', ['login']))).toBe(false)
  })

  it('keeps what the other did not touch', () => {
    expect(among({ ...first, frameIds: ['login', 'signup'] }, second('running', ['login']))).toBe(false)
  })

  it('is asked about still when the other was only about its page, and left another', () => {
    const made = { login: 'created', button: 'created' } as const
    const other = second('needs_review', ['login', 'signup'])
    expect(among(first, other, { run_1: made, run_2: { signup: 'created' } })).toBe(false)
    expect(among(first, other, { run_1: made, run_2: { login: 'changed', signup: 'created' } })).toBe(true)
  })

  it('is told by what it left, not by the page it was only about', () => {
    const about = { ...first, frameIds: ['login', 'signup'] }
    const pending = { run_1: { signup: 'created' }, run_2: { signup: 'changed' } } as const
    expect(among(about, second('needs_review', ['signup']), pending)).toBe(true)
  })

  it('is never the newest, nor one with nothing left', () => {
    expect(among(second('needs_review', ['login']), first)).toBe(false)
    expect(among({ ...first, frameIds: ['gone'] }, second('running', ['gone']))).toBe(false)
  })
})
