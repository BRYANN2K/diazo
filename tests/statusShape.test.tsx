// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_FRAME_STATUSES, type FrameStatus } from '../shared/frameStatuses'
import type { Canvas, Frame, FrameApproval } from '../shared/types'
import { FrameStatusMark, statusLook } from '../src/components/FrameApproval'
import { TooltipProvider } from '../src/components/ui/tooltip'
import { setLocale } from '../src/lib/i18n'
import { useStore } from '../src/lib/store'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const preset = (id: string) => DEFAULT_FRAME_STATUSES.find((status) => status.id === id)!
const SHAPES = { draft: 'ring', changes: 'disc', review: 'half', approved: 'tick', done: 'square' }

describe('the shape of a status', () => {
  it('is one of its own for each of the five, in soft ink, fix and ink', () => {
    expect(DEFAULT_FRAME_STATUSES.map((status) => [status.id, statusLook(status)])).toEqual([
      ['draft', { kind: 'ring', color: 'var(--ink-3)' }],
      ['changes', { kind: 'disc', color: 'var(--fix)' }],
      ['review', { kind: 'half', color: 'var(--ink)' }],
      ['approved', { kind: 'tick', color: 'var(--ink)' }],
      ['done', { kind: 'square', color: 'var(--ink)' }],
    ])
  })

  it.each(Object.entries(SHAPES))('stays when a workspace gives %s another name or colour', (id, kind) => {
    expect(statusLook({ ...preset(id), name: 'Ours' })).toEqual(statusLook(preset(id)))
    expect(statusLook({ ...preset(id), color: '#7a3cff' })).toEqual({ kind, color: '#7a3cff' })
  })

  it('is the one of its category for a status a workspace made, in the colour it was given', () => {
    const made = (category: FrameStatus['category']) =>
      statusLook({ id: 'ours', name: 'Ours', color: '#7a3cff', category })
    expect([made('draft'), made('review'), made('approved'), made('done')]).toEqual(
      ['ring', 'half', 'tick', 'square'].map((kind) => ({ kind, color: '#7a3cff' })),
    )
  })
})

describe('what is said of it', () => {
  const THIS_YEAR = new Date().getFullYear()
  const given = (patch: Partial<FrameApproval>): FrameApproval =>
    ({
      status: 'ready_for_dev',
      statusId: 'approved',
      category: 'approved',
      approvedBy: 'Inès',
      approvedByUserId: 'ines',
      approvedAt: new Date(THIS_YEAR, 11, 12, 10).getTime(),
      approvedFrameUpdatedAt: 1,
      ...patch,
    }) as FrameApproval
  const reopened = given({ status: 'needs_review', statusId: undefined, category: 'review', reopened: true })
  let container: HTMLElement
  let root: Root

  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    useStore.setState({ canvas: { id: 'c', name: 'Canvas', frames: [] as Frame[] } as Canvas })
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    act(() => setLocale('en'))
  })

  /** The name a screen reader hears, and the tip once the mark has the pointer. */
  async function read(approval: FrameApproval | undefined, words = false) {
    const frame = { id: 'f', name: 'Pricing', approval } as Frame
    act(() =>
      root.render(
        <TooltipProvider delayDuration={0}>
          <FrameStatusMark frame={frame} words={words} />
        </TooltipProvider>,
      ),
    )
    const mark = container.querySelector<HTMLElement>('[data-status]')!
    await act(async () => {
      mark.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    })
    const tip = document.querySelector('[role=tooltip]')?.textContent
    return { name: mark.getAttribute('aria-label') ?? mark.textContent, tip }
  }

  it('is "Draft" alone for a frame nobody has looked at', async () => {
    expect(await read(undefined)).toEqual({ name: 'Draft', tip: 'Draft' })
  })

  it('names the status, who gave it and when', async () => {
    expect(await read(given({}))).toEqual({ name: 'Approved', tip: 'Approved by Inès on Dec 12' })
    const done = given({ statusId: 'done', category: 'done', approvedVia: 'Claude Code' })
    expect(await read(done)).toEqual({
      name: 'Implemented',
      tip: 'Implemented, set by Inès via Claude Code on Dec 12',
    })
    const before = given({ approvedAt: new Date(2024, 11, 12, 10).getTime() })
    expect((await read(before)).tip).toBe('Approved by Inès on Dec 12, 2024')
  })

  it('is a clock and "Look again" after a change, the clock alone without the words', async () => {
    const tip = 'Approved by Inès on Dec 12, changed since'
    expect(await read(reopened)).toEqual({ name: 'Look again', tip })
    expect(container.textContent).toBe('')
    expect(container.querySelector('[data-look-again]')).not.toBeNull()
    expect(container.querySelector('[data-slot=status-shape]')).toBeNull()
    expect(await read(reopened, true)).toEqual({ name: 'Look again', tip })
    expect(container.textContent).toContain('Look again')
  })

  it('is said in Portuguese too', async () => {
    act(() => setLocale('pt-BR'))
    expect((await read(undefined)).name).toBe('Rascunho')
    expect((await read(given({}))).tip).toBe('Aprovado por Inès em 12 de dez.')
    expect(await read(reopened)).toEqual({
      name: 'Revisar de novo',
      tip: 'Aprovado por Inès em 12 de dez., alterado desde então',
    })
  })
})
