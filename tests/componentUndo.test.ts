// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import type { ComponentDef } from '../shared/components'
import type { Canvas, Frame } from '../shared/types'

const api = vi.hoisted(() => ({
  createComponent: vi.fn(),
  changeInstances: vi.fn(),
  insertInstance: vi.fn(),
  updateFrame: vi.fn(),
}))
vi.mock('../src/lib/api', () => ({ api }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
const { useStore } = await import('../src/lib/store')
const { changeInstance, makeComponent, placeComponent } = await import('../src/lib/components')
const { clearHistory, undo } = await import('../src/lib/history')

const frame = (id: string, html: string): Frame => ({
  id,
  canvasId: 'c',
  name: id,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  html,
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'Ana',
})
const canvas: Canvas = {
  id: 'c',
  name: 'Design',
  frames: ['main', 'quiet', 'written'].map((id) => frame(id, `${id}: plain`)),
  createdAt: 0,
  updatedAt: 0,
}

beforeEach(() => {
  vi.clearAllMocks()
  clearHistory()
  useStore.getState().setCanvas(structuredClone(canvas))
  api.updateFrame.mockResolvedValue({})
})

it('undoes a conversion in one step, but not over what somebody else wrote meanwhile', async () => {
  api.createComponent.mockResolvedValue({
    component: { id: 'link', name: 'Link' },
    converted: [
      { frameId: 'quiet', instances: 2 },
      { frameId: 'written', instances: 2 },
    ],
    edited: ['written'],
    frames: [frame('main', 'main: made'), frame('quiet', 'quiet: linked'), frame('written', 'written: linked, by Ben')],
  })
  await makeComponent(canvas.frames[0]!, '#a', 'Link', true)
  await undo()
  expect(api.updateFrame.mock.calls).toEqual([
    ['main', { html: 'main: plain' }],
    ['quiet', { html: 'quiet: plain' }],
  ])
  expect(useStore.getState().canvas!.frames.map((f) => f.html)).toEqual([
    'main: plain',
    'quiet: plain',
    'written: linked, by Ben',
  ])
})

/** The room took this frame away while the answer was on its way. */
const deletedMeanwhile = (id: string, answer: object) => async () => {
  useStore.getState().removeFrame(id)
  return answer
}
const onScreen = () => useStore.getState().canvas!.frames.map((f) => `${f.id} ${f.html}`)

it('leaves a frame deleted while a component is made deleted, and undoes the others', async () => {
  api.createComponent.mockImplementation(
    deletedMeanwhile('quiet', {
      component: { id: 'link', name: 'Link' },
      converted: [
        { frameId: 'quiet', instances: 2 },
        { frameId: 'written', instances: 2 },
      ],
      edited: [],
      frames: [frame('main', 'main: made'), frame('quiet', 'quiet: linked'), frame('written', 'written: linked')],
    }),
  )
  await makeComponent(canvas.frames[0]!, '#a', 'Link', true)
  expect(onScreen()).toEqual(['main main: made', 'written written: linked'])
  await undo()
  expect(api.updateFrame.mock.calls.map(([id]) => id)).toEqual(['main', 'written'])
  expect(onScreen()).toEqual(['main main: plain', 'written written: plain'])
})

it('leaves a frame deleted while an instance changes, or is put in it, deleted', async () => {
  const [main, quiet] = canvas.frames as [Frame, Frame]
  api.changeInstances.mockImplementation(
    deletedMeanwhile('main', { frame: frame('main', 'main: changed'), missing: [] }),
  )
  await changeInstance(main, { instanceId: 'abcdef', props: { label: 'Go' } })
  expect(onScreen()).toEqual(['quiet quiet: plain', 'written written: plain'])

  useStore.getState().select(quiet.id)
  api.insertInstance.mockImplementation(deletedMeanwhile('quiet', { frame: frame('quiet', 'quiet: more') }))
  await placeComponent({ id: 'link', name: 'Link' } as ComponentDef)
  expect(onScreen()).toEqual(['written written: plain'])
  await undo()
  expect(api.updateFrame).not.toHaveBeenCalled()
})
