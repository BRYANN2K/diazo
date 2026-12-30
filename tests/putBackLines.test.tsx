// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PutBackFacts } from '../shared/putBack'
import type { Canvas, ElementComment } from '../shared/types'

/* The two lines of a comment that an agent did (src/components/PutBackLines.tsx), and the window
   that asks before more is taken away (PutBackAsk.tsx): who has them, when they are off, what they
   are called and what they say. The press itself is in tests/putBackBrowser.test.ts. */

const calls = vi.hoisted(() => ({ putBackFacts: vi.fn(), putBack: vi.fn(), frameVersion: vi.fn() }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>()
  return { ...actual, api: { ...actual.api, ...calls } }
})

const { ApiError } = await import('../src/lib/api')
const { setLocale } = await import('../src/lib/i18n')
const { useStore } = await import('../src/lib/store')
const { usePutBackAsking } = await import('../src/lib/putBack')
const { PutBackLines } = await import('../src/components/PutBackLines')
const { PutBackAsk } = await import('../src/components/PutBackAsk')
const { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } =
  await import('../src/components/ui/context-menu')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const AGENT = 'Claude Code'
const comment = (id: string, extra: Partial<ElementComment> = {}): ElementComment => ({
  id,
  canvasId: 'c',
  frameId: 'one',
  from: 'Ann',
  text: `Words of ${id}`,
  at: 1,
  snippet: '',
  claimedBy: AGENT,
  resolvedBy: AGENT,
  resolvedAt: 2,
  ...extra,
})
const FACTS: PutBackFacts = {
  told: 't1',
  before: [{ frameId: 'one', versionId: 'v1' }],
  along: [],
  since: { commentIds: [], agents: [] },
  changedBy: [],
  goingComments: 0,
}

let root: Root
let container: HTMLDivElement

async function see(comments: ElementComment[], role: 'edit' | 'comment' | 'view' = 'edit') {
  await act(async () => {
    useStore.setState({ canvas: { id: 'c', role, frames: [] } as unknown as Canvas, comments, notice: null })
    root.render(
      <>
        <ContextMenu>
          <ContextMenuTrigger>Menu</ContextMenuTrigger>
          <ContextMenuContent>
            <PutBackLines comment={comments[0]!}>
              <ContextMenuItem>Say one more thing</ContextMenuItem>
            </PutBackLines>
          </ContextMenuContent>
        </ContextMenu>
        <PutBackAsk />
      </>,
    )
  })
  /* a menu that is open stays: the next look finds it */
  if (!document.querySelector('[role="menu"]'))
    await act(async () => {
      const at = { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }
      container.querySelector('span')!.dispatchEvent(new MouseEvent('contextmenu', at))
    })
}
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const lines = () => items().map((el) => el.textContent)
const look = () => document.querySelector<HTMLElement>('[data-look-before]')!
const put = () => document.querySelector<HTMLElement>('[data-put-back]')!
const isOff = (el: HTMLElement) => el.getAttribute('aria-disabled') === 'true'
const dialog = () => document.querySelector('[data-slot="confirm-dialog"]')
const sentences = () => [...(dialog()?.querySelectorAll('span.block') ?? [])].map((el) => el.textContent)
const yes = () =>
  [...dialog()!.querySelectorAll('button')].find((button) => button.textContent === 'Put it back')!.click()
const refused = (body: object) => new ApiError(409, JSON.stringify({ error: 'no', ...body }))

beforeEach(() => {
  vi.resetAllMocks()
  calls.putBackFacts.mockResolvedValue({ facts: FACTS })
  calls.frameVersion.mockResolvedValue({ html: '<p>before</p>' })
  calls.putBack.mockResolvedValue({ restored: [], deleted: [] })
  usePutBackAsking.setState({ asking: null })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

describe('the two lines', () => {
  it('stand first and last around the others, and are off until the version is here', async () => {
    let answer: (facts: object) => void = () => {}
    let bring: (version: object) => void = () => {}
    calls.putBackFacts.mockReturnValue(new Promise((done) => (answer = done)))
    calls.frameVersion.mockReturnValue(new Promise((done) => (bring = done)))
    await see([comment('a')])
    expect(lines()).toEqual(['Look at beforeAs long as you press', 'Say one more thing', 'Put it back'])
    expect([isOff(look()), isOff(put())]).toEqual([true, true])
    expect(calls.putBackFacts).toHaveBeenCalledWith('c', ['a'])
    await act(async () => answer({ facts: FACTS }))
    expect([isOff(look()), isOff(put())]).toEqual([true, false])
    expect(calls.frameVersion).toHaveBeenCalledWith('one', 'v1')
    await act(async () => bring({ html: '<p>before</p>' }))
    expect(isOff(look())).toBe(false)
  })

  it('speak of the sketch when the comment is one, in both languages', async () => {
    const ink = { sketch: { parts: [] } } as unknown as ElementComment['ink']
    await see([comment('a', { ink })])
    expect(lines()).toEqual(['Look at my sketchAs long as you press', 'Say one more thing', 'Back to my sketch'])
    await act(async () => setLocale('pt-BR'))
    try {
      expect([look().textContent, put().textContent]).toEqual([
        'Ver meu esboçoEnquanto você pressiona',
        'Voltar ao meu esboço',
      ])
    } finally {
      await act(async () => setLocale('en'))
    }
  })

  it('are not for who cannot edit, nor for a comment that no agent did, nor without a page from before', async () => {
    for (const role of ['comment', 'view'] as const) {
      await see([comment('a')], role)
      expect(lines()).toEqual(['Say one more thing'])
    }
    await see([comment('a', { claimedBy: undefined, resolvedBy: 'Ann' })])
    expect(lines()).toEqual(['Say one more thing'])
    expect(calls.putBackFacts).not.toHaveBeenCalled()
    calls.putBackFacts.mockResolvedValue({ facts: null })
    await see([comment('a')])
    expect(lines()).toEqual(['Say one more thing'])
  })

  it('name the comments that go back with this one', async () => {
    const others = [comment('b', { text: 'A softer title' }), comment('c'), comment('d')]
    const said = async (along: string[]) => {
      calls.putBackFacts.mockResolvedValue({ facts: { ...FACTS, told: along.join(), along } })
      await see([comment('a'), ...others])
      return put().textContent
    }
    expect(await said(['b'])).toBe('Put it backPuts back “A softer title” too')
    await act(async () => root.render(null))
    expect(await said(['b', 'c'])).toBe('Put it backPuts back “A softer title” and “Words of c” too')
    await act(async () => root.render(null))
    expect(await said(['b', 'c', 'd'])).toBe('Put it backPuts back “A softer title” and 2 more too')
  })
})

describe('"Put it back"', () => {
  it('asks nothing when only the work of the comment goes', async () => {
    await see([comment('a')])
    await act(async () => put().click())
    expect(dialog()).toBeNull()
    expect(calls.putBack).toHaveBeenCalledExactlyOnceWith('c', ['a'], 't1')
  })

  it('says each thing that goes with it, and asks again when the server has another', async () => {
    const first: PutBackFacts = {
      ...FACTS,
      since: { commentIds: ['b', 'c'], agents: [AGENT] },
      goingComments: 2,
    }
    calls.putBackFacts.mockResolvedValue({ facts: first })
    await see([comment('a')])
    await act(async () => put().click())
    expect(sentences()).toEqual([
      'Claude Code did 2 other comments here since. They go too, and open again.',
      'This page has 2 comments. They go with it.',
    ])
    expect(calls.putBack).not.toHaveBeenCalled()

    const second: PutBackFacts = {
      ...FACTS,
      told: 't2',
      changedBy: [
        { name: 'Ann', isYou: true },
        { name: 'Inès', isYou: false },
      ],
      since: { commentIds: ['b'], agents: [AGENT, 'Codex'] },
    }
    calls.putBack.mockRejectedValueOnce(refused({ facts: second }))
    await act(async () => yes())
    expect(sentences()).toEqual([
      'You and Inès changed this frame since. Putting it back takes that away too.',
      'Claude Code and Codex did 1 other comment here since. It goes too, and opens again.',
    ])
    await act(async () => yes())
    expect(calls.putBack).toHaveBeenLastCalledWith('c', ['a'], 't2')
    expect(dialog()).toBeNull()
  })

  it('says "you" alone, and says why when nothing can be put back', async () => {
    calls.putBackFacts.mockResolvedValue({ facts: { ...FACTS, changedBy: [{ name: 'Ann', isYou: true }] } })
    await see([comment('a')])
    await act(async () => put().click())
    expect(sentences()).toEqual(['You changed this frame since. Putting it back takes that away too.'])
    for (const [body, words] of [
      [{ busy: AGENT }, 'Claude Code is still on this page.'],
      [{ gone: true }, 'The page before this comment is not here any more.'],
    ] as const) {
      calls.putBack.mockRejectedValueOnce(refused(body))
      await act(async () => yes())
      expect(useStore.getState().notice?.text).toBe(words)
      expect(dialog()).toBeNull()
      await see([comment('a')])
      await act(async () => put().click())
    }
  })
})
