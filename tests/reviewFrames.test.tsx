// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run, RunFrame } from '../shared/runs'
import type { Canvas, Frame } from '../shared/types'
import { aCanvas, aFrame, aRun } from './askRows'

/* The frames a run left, to look at and decide on: one it changed is open as a
   before and an after, one it made goes to the canvas, and there is one
   decision to take on them all. */

const calls = vi.hoisted(() => ({ frameVersion: vi.fn(), requestFrameHtml: vi.fn() }))
vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>()
  return { ...actual, api: { frameVersion: calls.frameVersion } }
})
vi.mock('../src/lib/ws', () => ({ requestFrameHtml: calls.requestFrameHtml }))
/* the server's picture of a frame: not what is looked at here */
vi.mock('../src/components/FrameImage', () => ({ FrameImage: () => null }))

const { ReviewFrames } = await import('../src/components/ReviewFrames')
const { useStore } = await import('../src/lib/store')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
const decide = vi.fn()

const page = (words: string) => `<!doctype html><body><h1>${words}</h1></body>`

/** One the run changed: its two states are versions of their own. */
const changed = (id: string, extra: Partial<RunFrame> = {}): RunFrame => ({
  frameId: id,
  name: id,
  change: 'changed',
  decision: 'pending',
  exists: true,
  editedSince: false,
  beforeVersionId: `${id}-before`,
  afterVersionId: `${id}-after`,
  ...extra,
})
const made = (id: string, extra: Partial<RunFrame> = {}): RunFrame => {
  const { beforeVersionId: _, afterVersionId: __, ...frame } = changed(id)
  return { ...frame, change: 'created', ...extra }
}

interface Shown {
  run?: Run
  canEdit?: boolean
  footElsewhere?: boolean
  all?: boolean
  components?: Canvas['components']
  busy?: boolean
  loading?: boolean
}

async function show(
  frames: readonly RunFrame[],
  { run, components, busy = false, loading = false, ...props }: Shown = {},
) {
  const canvasFrames: Frame[] = frames
    .filter(({ exists }) => exists)
    .map(({ frameId }) => aFrame(frameId, { html: page(`${frameId} now`), width: 1200, height: 800 }))
  await act(async () => {
    useStore.setState({
      canvas: aCanvas('edit', { frames: canvasFrames, ...(components ? { components } : {}) }),
      flyTo: null,
    })
    const review = { frames, loading, decide, deciding: busy ? { decision: 'keep' as const } : undefined }
    root.render(<ReviewFrames run={run ?? aRun('needs_review')} review={review} canEdit {...props} />)
  })
}

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const find = (selector: string) => all(selector)[0]
const labelled = (label: string) => find(`[aria-label="${label}"]`)
const rows = () => all('[data-run-frame]')
const openRow = () => find('[data-run-frame][data-open]')
const press = (el: HTMLElement | undefined) => act(async () => el!.click())
const decisions = () => all('[data-frame-decides]').map((el) => el.getAttribute('aria-label'))
const flownTo = () => {
  const { flyTo } = useStore.getState()
  return flyTo && 'frameId' in flyTo ? flyTo.frameId : undefined
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  vi.clearAllMocks()
  /* a state of a frame says which it is */
  calls.frameVersion.mockImplementation((_frame: string, version: string) =>
    Promise.resolve({ html: page(`The words of ${version}`), width: 1200, height: 800 }),
  )
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe('a frame it changed', () => {
  it('is open, before and after, with what changed in words', async () => {
    await show([changed('Hero')])
    expect(openRow()!.textContent).toContain('Hero')
    expect(all('[data-frame-side]').map((el) => [el.dataset.frameSide, el.textContent])).toEqual([
      ['before', 'Before'],
      ['after', 'After'],
    ])
    const pages = all('[data-frame-side] iframe').map((el) => el.getAttribute('srcdoc'))
    expect(pages[0]).toContain('The words of Hero-before')
    expect(pages[1]).toContain('The words of Hero-after')
    expect(openRow()!.textContent).toContain('Now says “The words of Hero-after”')
  })

  it('is shown as it is on the canvas when what the run left has no version of its own', async () => {
    const { afterVersionId: _, ...frame } = changed('Hero')
    await show([frame])
    const pages = all('[data-frame-side] iframe').map((el) => el.getAttribute('srcdoc'))
    expect(pages).toEqual([expect.stringContaining('The words of Hero-before'), expect.stringContaining('Hero now')])
  })

  it('is decided on where it stands, the blue way first', async () => {
    await show([changed('Hero')])
    expect(decisions()).toEqual(['Keep Hero', 'Revert Hero'])
    expect(find('[data-run-keep-all]')).toBeUndefined()
    await press(labelled('Keep Hero'))
    expect(decide).toHaveBeenLastCalledWith('keep', 'Hero')
    await press(labelled('Revert Hero'))
    expect(decide).toHaveBeenLastCalledWith('revert', 'Hero')
  })

  it('takes no second press while the first is on its way', async () => {
    await show([changed('Hero')], { busy: true })
    await press(labelled('Keep Hero'))
    expect(decide).not.toHaveBeenCalled()
  })

  it('says it was edited since', async () => {
    await show([changed('Hero', { editedSince: true })])
    expect(openRow()!.textContent).toContain('Edited since the run · Now says')
  })

  it('shows what there is when a state could not be read', async () => {
    calls.frameVersion.mockImplementation((_frame: string, version: string) =>
      version === 'Lost-before'
        ? Promise.reject(new Error('gone'))
        : Promise.resolve({ html: page('x'), width: 9, height: 9 }),
    )
    await show([changed('Lost')])
    expect(find('[data-frame-side="before"] [role="img"]')?.getAttribute('aria-label')).toBe('No picture')
    expect(find('[data-frame-side="after"] iframe')).toBeDefined()
    expect(decisions()).toEqual(['Keep Lost', 'Revert Lost'])
  })
})

describe('a frame it made', () => {
  it('is one line, for a page that is beside it on the canvas', async () => {
    await show([made('Login')])
    expect(rows()).toHaveLength(1)
    expect(rows()[0]!.textContent).toBe('LoginNew frameKeepDiscard')
    expect(find('iframe, img')).toBeUndefined()
    /* its name is the way to it */
    await press(all('[data-run-frame] button').find((el) => el.textContent === 'Login'))
    expect(flownTo()).toBe('Login')
  })

  it('is discarded, not put back', async () => {
    await show([made('Login')])
    expect(decisions()).toEqual(['Keep Login', 'Discard Login'])
    await press(labelled('Discard Login'))
    expect(decide).toHaveBeenLastCalledWith('revert', 'Login')
  })

  /* the panel covers the canvas there: a picture says what it is, and is the
     way to it */
  it('has its picture on a phone, that goes to the canvas', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(350)
    await show([made('Login')])
    expect(all('[data-frame-side]').map((el) => el.dataset.frameSide)).toEqual(['after'])
    await press(labelled('Go to “Login”'))
    expect(flownTo()).toBe('Login')
    expect(find('[data-frame-compare]')).toBeUndefined()
  })

  it('has a row like the others beside them, and on the page of the run', async () => {
    await show([made('Login'), made('Home')])
    expect(rows()).toHaveLength(2)
    expect(labelled('Go to “Login”')).toBeDefined()
    await show([made('Login')], { all: true, footElsewhere: true })
    expect(labelled('Go to “Login”')).toBeDefined()
  })
})

describe('several of them', () => {
  const three = [changed('Hero'), changed('Pricing'), made('Login')]

  it('are settled at once, and one by one for who wants to', async () => {
    await show(three)
    await press(find('[data-run-keep-all]'))
    expect(decide).toHaveBeenLastCalledWith('keep', undefined)
    await press(find('[data-run-revert-all]'))
    expect(decide).toHaveBeenLastCalledWith('revert', undefined)
    await press(labelled('Revert Pricing'))
    expect(decide).toHaveBeenLastCalledWith('revert', 'Pricing')
  })

  it('have one open at a time, the first to begin with', async () => {
    await show(three)
    expect(openRow()!.textContent).toContain('Hero')
    await press(labelled('Show Pricing'))
    expect(openRow()!.textContent).toContain('Pricing')
    expect(all('[data-open]')).toHaveLength(1)
    /* the keyboard is still on what it pressed */
    expect(openRow()!.contains(labelled('Compare Pricing before and after')!)).toBe(true)
  })

  it('go on to the next one when one is decided on', async () => {
    await show(three)
    await show([changed('Hero', { decision: 'kept', decidedBy: 'Ann' }), ...three.slice(1)])
    expect(rows()[0]!.textContent).toContain('Kept')
    expect(openRow()!.textContent).toContain('Pricing')
    await show([
      changed('Hero', { decision: 'kept' }),
      changed('Pricing', { decision: 'reverted' }),
      made('Login', { decision: 'reverted' }),
    ])
    expect(openRow()).toBeUndefined()
    expect(rows().map((el) => el.dataset.runFrame)).toEqual(['kept', 'reverted', 'reverted'])
    expect(rows()[2]!.textContent).toContain('Discarded')
    expect(find('[data-run-keep-all]')).toBeUndefined()
  })

  it('are three and the number of the others when there are many', async () => {
    await show(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => changed(id)))
    expect(rows()).toHaveLength(3)
    await press(find('[data-frames-more]'))
    expect(rows()).toHaveLength(6)
    expect(find('[data-frames-more]')).toBeUndefined()
  })

  it('are all there when the last is the only one left out', async () => {
    await show(['a', 'b', 'c', 'd'].map((id) => changed(id)))
    expect(rows()).toHaveLength(4)
  })

  it('leave out what one says of a frame that is gone', async () => {
    await show([changed('Hero', { exists: false }), changed('Pricing')])
    expect(rows()[0]!.textContent).toContain('Deleted')
    expect(decisions()).toEqual(['Keep Pricing', 'Revert Pricing'])
  })
})

describe('the components it made on the way', () => {
  const components = [
    { id: 'c1', name: 'Button', mainFrameId: 'Button' },
    { id: 'c2', name: 'Field', mainFrameId: 'Field' },
  ] as unknown as Canvas['components']
  const frames = [made('Button'), made('Field'), made('Login')]

  it('go with the page, in words, and with its decision', async () => {
    await show(frames, { components })
    expect(rows()).toHaveLength(1)
    expect(rows()[0]!.textContent).toContain('New frame · with 2 new components')
    await press(labelled('Keep Login'))
    /* what goes with a page is told from it (runFrames.ts, settledWith) */
    expect(decide).toHaveBeenLastCalledWith('keep', 'Login')
  })

  it('are told once for several pages, beside what settles them all', async () => {
    await show([...frames, made('Home')], { components })
    expect(rows()).toHaveLength(2)
    expect(rows().some((el) => el.textContent!.includes('component'))).toBe(false)
    expect(find('[data-run-keep-all]')!.parentElement!.textContent).toContain('with 2 new components')
    await press(labelled('Discard Home'))
    expect(decide).toHaveBeenLastCalledWith('revert', 'Home')
  })

  it('have their own rows on the page of the run', async () => {
    await show(frames, { components, all: true, footElsewhere: true })
    expect(rows()).toHaveLength(3)
  })
})

describe('what is on its way', () => {
  it('keeps the place of the frames while they load', async () => {
    await show([], { loading: true })
    expect(find('[role="status"]')!.textContent).toBe('Loading the frames it changed')
    await show([made('Login')])
    expect(find('[role="status"]')).toBeUndefined()
  })

  it('shows which way was pressed until the answer is here', async () => {
    const waits = () => all('[data-frame-decides]').map((el) => [el.textContent, el.getAttribute('aria-disabled')])
    await show([made('Login')])
    expect(waits()).toEqual([
      ['Keep', null],
      ['Discard', null],
    ])
    await show([made('Login')], { busy: true })
    expect(waits()).toEqual([
      ['Keep', 'true'],
      ['Discard', 'true'],
    ])
    /* and stays under the keyboard meanwhile */
    expect(all('[data-frame-decides]').some((el) => (el as HTMLButtonElement).disabled)).toBe(false)
  })
})

describe('who may decide, and when', () => {
  it('leaves a stopped run only the way back', async () => {
    await show([changed('Hero')], { run: aRun('stopped') })
    expect(decisions()).toEqual(['Revert Hero'])
    await show([changed('Hero'), changed('Pricing')], { run: aRun('stopped') })
    expect(find('[data-run-keep-all]')).toBeUndefined()
    expect(find('[data-run-revert-all]')).toBeDefined()
  })

  it('shows a viewer the frames, with nothing to press but to look', async () => {
    await show([changed('Hero'), changed('Pricing')], { canEdit: false })
    expect(rows()).toHaveLength(2)
    expect(decisions()).toEqual([])
    expect(find('[data-run-keep-all]')).toBeUndefined()
    await press(labelled('Compare Hero before and after'))
    expect(find('[data-frame-compare]')).toBeDefined()
    expect(decisions()).toEqual([])
  })

  it('leaves it to the foot of the run’s page, where there is one', async () => {
    await show([changed('Hero')], { footElsewhere: true })
    expect(decisions()).toEqual([])
    await show([changed('Hero'), changed('Pricing')], { footElsewhere: true })
    expect(find('[data-run-keep-all]')).toBeUndefined()
    expect(decisions()).toContain('Keep Hero')
  })
})

describe('the two, large', () => {
  it('open over the page and are decided on there, the blue one last', async () => {
    await show([changed('Hero'), changed('Pricing')])
    await press(labelled('Compare Hero before and after'))
    const large = find('[data-frame-compare]')!
    expect(large.textContent).toContain('Hero')
    expect([...large.querySelectorAll('[data-frame-side]')]).toHaveLength(2)
    expect([...large.querySelectorAll('[data-frame-decides]')].map((el) => el.textContent)).toEqual(['Revert', 'Keep'])
    await press(large.querySelector<HTMLElement>('[data-frame-decides="keep"]')!)
    expect(decide).toHaveBeenLastCalledWith('keep', 'Hero')
    expect(find('[data-frame-compare]')).toBeUndefined()
  })

  it('close on Escape, with nothing decided', async () => {
    await show([changed('Hero')])
    await press(labelled('Compare Hero before and after'))
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(find('[data-frame-compare]')).toBeUndefined()
    expect(decide).not.toHaveBeenCalled()
  })
})
