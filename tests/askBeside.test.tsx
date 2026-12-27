// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Frame } from '../shared/types'
import { aCanvas, aFrame, asked } from './askRows'

/* The line beside what is picked, its field and its requests, with a server that is
   told when to answer. Where it stands and what covers what need a real page:
   tests/askBesideBrowser.test.ts. */

const mocks = vi.hoisted(() => ({
  sendChat: vi.fn(),
  agentAllowance: vi.fn(),
  ensureElementId: vi.fn(),
}))
vi.mock('../src/lib/api', () => ({
  api: { ...mocks, agentRunners: () => Promise.resolve({ runners: [] }) },
  ApiError: class ApiError extends Error {
    constructor(
      readonly status: number,
      readonly body: Record<string, unknown>,
    ) {
      super(`${status}`)
    }
  },
  errorMessage: (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback),
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: { user: { id: 'alice' } } }) } }))

const { ApiError } = await import('../src/lib/api')
const { closeBeside, forgetBeside, openBeside, useAskBeside } = await import('../src/lib/askBeside')
const { sendAsk, useAskField } = await import('../src/lib/askField')
const { useStore } = await import('../src/lib/store')
const { AskBeside } = await import('../src/components/ask/AskBeside')
const { TooltipProvider } = await import('../src/components/ui/tooltip')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PLENTY = { used: 0, limit: 5, connected: false, byoModel: false, onOwnAccount: false }
const NONE = { ...PLENTY, used: 5 }
const TITLE = 'body:nth-of-type(1) > h1:nth-of-type(1)'
const hero = (html = '<body><h1>Title</h1></body>') => aFrame('hero', { name: 'Hero', html })
const pricing = aFrame('pricing', { name: 'Pricing' })
const PAGES = [
  { id: 'p', name: 'Sales' },
  { id: 'q', name: 'Help' },
]
const showing = (frames: Frame[]) => aCanvas('edit', { id: 'c1', frames, pages: PAGES })

let container: HTMLDivElement
let root: Root

type Shell = Parameters<typeof AskBeside>[0]['shell']
const SHELL = {
  shows: { left: 292, top: 0, right: 320, bottom: 60 },
  column: { left: 0, top: 0, width: 292 },
  head: { right: 0, top: 0, width: 320 },
  bar: { middle: 700 },
} as Shell

beforeEach(async () => {
  vi.clearAllMocks()
  mocks.agentAllowance.mockResolvedValue(PLENTY)
  mocks.ensureElementId.mockResolvedValue({ elementId: 'abc123' })
  mocks.sendChat.mockImplementation((canvasId: string, { id, text }: { id: string; text: string }) =>
    Promise.resolve(asked(id, text, Date.now(), { canvasId, fromUserId: 'alice' })),
  )
  forgetBeside()
  useStore.setState({ canvas: aCanvas('edit', { id: 'elsewhere' }) })
  useStore.setState({
    canvas: showing([hero(), pricing]),
    activePageId: 'p',
    selectedIds: ['hero'],
    selectedElement: null,
    streams: {},
    chat: [],
    notice: null,
    limitWall: false,
    uiHidden: false,
    flyTo: null,
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <TooltipProvider>
        <AskBeside shell={SHELL} />
      </TooltipProvider>,
    ),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

const open = () => act(async () => openBeside())
const line = () => useAskBeside.getState().line
const field = () => container.querySelector<HTMLTextAreaElement>('[data-ask-beside] textarea')!
const send = () => container.querySelector<HTMLButtonElement>('[data-ask-beside-send]')!
const problem = () => container.querySelector('[data-ask-beside-problem]')?.textContent
const said = () => container.querySelector('[data-ask-beside] [role="status"]')?.textContent
const notices = () => JSON.stringify(useStore.getState().notice)
const pick = (selectedIds: string[]) => act(async () => useStore.setState({ selectedIds, selectedElement: null }))
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), text)
    field().dispatchEvent(new Event('input', { bubbles: true }))
  })
const press = async (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  await act(async () => void field().dispatchEvent(event))
  return event
}
const sent = () => mocks.sendChat.mock.calls.map(([, input]) => input as { id: string; text: string; context: unknown })
/** The next request waits until it is told what became of it. */
function hold() {
  let answer!: () => void
  let refuse!: (err: Error) => void
  mocks.sendChat.mockImplementationOnce(
    (canvasId: string, { id, text }: { id: string; text: string }) =>
      new Promise((resolve, reject) => {
        answer = () => resolve(asked(id, text, Date.now(), { canvasId, fromUserId: 'alice' }))
        refuse = reject
      }),
  )
  return { answer: () => act(async () => answer()), refuse: (err: Error) => act(async () => refuse(err)) }
}

describe('the field', () => {
  it('has the cursor, and the name of the thing for a screen reader', async () => {
    await open()
    expect(document.activeElement).toBe(field())
    expect(field().getAttribute('aria-label')).toBe('Ask about Hero')
    expect(container.querySelector('[data-ask-beside-tag]')?.getAttribute('title')).toBe('Hero')
  })

  it('sends with Enter, and not with Shift, nor while a word is composed, nor empty', async () => {
    await open()
    expect(send().disabled).toBe(true)
    await press('Enter')
    await type('  ')
    expect(send().disabled).toBe(true)
    await press('Enter')
    await type('bigger')
    expect((await press('Enter', { shiftKey: true })).defaultPrevented).toBe(false)
    await press('Enter', { isComposing: true })
    expect(sent()).toEqual([])
    expect(send().disabled).toBe(false)
    await press('Enter')
    expect(sent()).toMatchObject([{ text: 'bigger', context: { frames: ['hero'] } }])
    expect(line()).toBeNull()
  })

  it('says that it is sending, and closes only once the server has it', async () => {
    const request = hold()
    await open()
    await type('bigger')
    await press('Enter')
    expect(said()).toMatch(/Sending/)
    expect(send().disabled).toBe(true)
    await press('Enter')
    expect(sent()).toHaveLength(1)
    await request.answer()
    expect(line()).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })
})

describe('what closes it', () => {
  const closes = async (change: () => void) => {
    await open()
    expect(line()).not.toBeNull()
    await act(async () => change())
    expect(line()).toBeNull()
  }

  it('is another pick, another page, ⌘., or the end of the right to edit', async () => {
    await closes(() => useStore.setState({ selectedIds: ['pricing'] }))
    await closes(() => useStore.setState({ selectedIds: [], activePageId: 'q' }))
    await closes(() => useStore.getState().toggleUiHidden())
    /* `/` brings everything back first */
    await open()
    expect(useStore.getState().uiHidden).toBe(false)
    expect(line()).not.toBeNull()
    await act(async () => useStore.setState({ canvas: { ...showing([hero(), pricing]), role: 'comment' } }))
    expect(line()).toBeNull()
    await open()
    expect(line()).toBeNull()
  })
})

describe('the words that were not sent', () => {
  it('come back on the same thing, and never on another', async () => {
    await open()
    await type('for the hero')
    await pick(['pricing'])
    await open()
    expect(field().value).toBe('')
    await type('for the prices')
    await pick(['hero'])
    await open()
    expect(field().value).toBe('for the hero')
    await pick([])
    await open()
    expect(field().value).toBe('')
    await pick(['pricing'])
    await open()
    expect(field().value).toBe('for the prices')
  })

  it('are kept for an element under its id, and not where it can have none', async () => {
    const element = { selectedIds: ['hero'], selectedElement: { frameId: 'hero', selector: TITLE } }
    const again = async () => {
      await act(async () => useStore.setState(element))
      await open()
      const { value } = field()
      await act(async () => closeBeside())
      return value
    }
    await act(async () => useStore.setState(element))
    await open()
    await type('larger')
    await act(async () => closeBeside())
    expect(mocks.ensureElementId).toHaveBeenCalledTimes(1)
    expect(await again()).toBe('larger')

    await act(async () => forgetBeside())
    mocks.ensureElementId.mockRejectedValue(new ApiError(409, '{}'))
    await open()
    await type('larger')
    await act(async () => closeBeside())
    expect(await again()).toBe('')
  })
})

describe('a request that fails', () => {
  it('leaves the words and says why, and "Try again" is the same request', async () => {
    mocks.sendChat.mockRejectedValueOnce(new Error('No connection'))
    await open()
    await type('bigger')
    await press('Enter')
    expect(problem()).toBe('No connection')
    expect(field().value).toBe('bigger')
    expect(send().textContent).toBe('Try again')
    await act(async () => send().click())
    const [first, second] = sent()
    expect(second!.id).toBe(first!.id)
    expect(line()).toBeNull()
  })

  it('is another request once its words changed', async () => {
    mocks.sendChat.mockRejectedValueOnce(new Error('No connection'))
    await open()
    await type('bigger')
    await press('Enter')
    await type('smaller')
    expect(problem()).toBeUndefined()
    expect(send().textContent).toBe('Send')
    await press('Enter')
    const [first, second] = sent()
    expect(second!.id).not.toBe(first!.id)
  })

  it('has arrived when the room told its line, though its answer was lost', async () => {
    const request = hold()
    await open()
    await type('bigger')
    await press('Enter')
    const { id } = sent()[0]!
    await act(async () =>
      useStore.getState().upsertChat(asked(id, 'bigger', 1, { canvasId: 'c1', fromUserId: 'alice' })),
    )
    await request.refuse(new Error('Failed to fetch'))
    expect(line()).toBeNull()
    await open()
    expect(field().value).toBe('')
  })

  it('shows the wall when no task is left, and sends nothing', async () => {
    mocks.agentAllowance.mockResolvedValue(NONE)
    await act(async () => useStore.getState().allowanceChanged())
    await open()
    await act(async () => {})
    await type('bigger')
    await press('Enter')
    expect(useStore.getState().limitWall).toBe(true)
    expect(sent()).toEqual([])
    expect(field().value).toBe('bigger')
  })

  it('is told in a notice once the line was left, and its words are there', async () => {
    const request = hold()
    await open()
    await type('bigger')
    await press('Enter')
    await pick(['pricing'])
    expect(notices()).not.toContain('Hero')
    await request.refuse(new Error('No connection'))
    expect(notices()).toContain('Hero')
    await pick(['hero'])
    await open()
    expect(field().value).toBe('bigger')
    expect(problem()).toBe('No connection')
  })

  it('goes before what was written since on the same thing', async () => {
    const request = hold()
    await open()
    await type('first')
    await press('Enter')
    await act(async () => closeBeside())
    await open()
    expect(field().value).toBe('')
    await type('second')
    await request.refuse(new Error('No connection'))
    expect(field().value).toBe('first\nsecond')
  })
})

describe('several at once', () => {
  it('each go on their own, whichever is answered first', async () => {
    const [one, other] = [hold(), null]
    await open()
    await type('hero one')
    await press('Enter')
    await pick(['pricing'])
    const second = hold()
    await open()
    await type('prices two')
    await press('Enter')
    expect(sent().map(({ text }) => text)).toEqual(['hero one', 'prices two'])
    expect(other).toBeNull()
    /* the answer to the first leaves the line of the second as it is */
    await one.answer()
    expect(line()?.name).toBe('Pricing')
    expect(said()).toMatch(/Sending/)
    await second.answer()
    expect(line()).toBeNull()
  })
})

describe('the thing it is about', () => {
  it('was deleted: it says so, and sends nothing', async () => {
    await open()
    await type('bigger')
    await act(async () => useStore.setState({ canvas: showing([pricing]) }))
    expect(problem()).toMatch(/deleted/)
    expect(send().disabled).toBe(true)
    await press('Enter')
    expect(sent()).toEqual([])
    expect(field().value).toBe('bigger')
  })

  it('may be drawn again by an agent meanwhile, and it stays', async () => {
    const element = { selectedElement: { frameId: 'hero', selector: TITLE } }
    await act(async () => useStore.setState(element))
    await open()
    await type('bigger')
    await act(async () => useStore.setState({ streams: { hero: { name: 'Diazo' } } as never }))
    await act(async () => useStore.setState({ canvas: showing([hero('<body></body>'), pricing]) }))
    expect(problem()).toBeUndefined()
    const now = '<body><p>New</p><h1 data-doop-id="abc123">Another title</h1></body>'
    await act(async () => useStore.setState({ streams: {}, canvas: showing([hero(now), pricing]) }))
    expect(problem()).toBeUndefined()
    await press('Enter')
    expect(sent()[0]!.context).toEqual({ element: { frameId: 'hero', selector: '[data-doop-id="abc123"]' } })
  })
})

describe('the camera', () => {
  const delivered = () => act(async () => useStore.setState({ canvas: showing([hero(), pricing, aFrame('new')]) }))
  const askInAgent = async () => {
    useAskField.setState({ canvasId: 'c1', threadId: undefined, picks: [], attachments: [] })
    await act(async () => void (await sendAsk({ canvasId: 'c1', text: 'a page', allowance: PLENTY } as never)))
  }

  it('goes to what Agent made, as it did', async () => {
    await askInAgent()
    await delivered()
    expect(useStore.getState().flyTo).toMatchObject({ frameId: 'new' })
  })

  it('never moves once the line has asked, whatever Agent asked before', async () => {
    await askInAgent()
    await open()
    await type('bigger')
    await press('Enter')
    await delivered()
    expect(useStore.getState().flyTo).toBeNull()
  })
})
