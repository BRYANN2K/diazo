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
const canvasFiles = vi.hoisted(() => ({ uploadImageFrames: vi.fn() }))
vi.mock('../src/lib/frameClipboard', () => canvasFiles)
vi.mock('../src/components/DuelDialog', () => ({
  DuelDialog: ({ brief, onStarted }: { brief: string; onStarted: () => void }) => (
    <button data-duel={brief} onClick={onStarted} />
  ),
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
const { attachBeside, closeBeside, forgetBeside, openBeside, useAskBeside } = await import('../src/lib/askBeside')
const { flushWords, setWordsOwner } = await import('../src/lib/parkedWords')
const { attachImages, pickAskTarget, sendAsk, showAskThread, useAskField } = await import('../src/lib/askField')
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
  let previews = 0
  URL.createObjectURL = vi.fn(() => `blob:${++previews}`)
  URL.revokeObjectURL = vi.fn()
  canvasFiles.uploadImageFrames.mockImplementation(lands())
  forgetBeside()
  flushWords()
  localStorage.clear()
  setWordsOwner('alice')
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
        <AskBeside shell={SHELL} onConnect={() => {}} connecting={false} />
      </TooltipProvider>,
    ),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

type OnFrame = { onFrame: (frame: Frame, index: number) => void }
/** Every picture gets its frame but these, and one that fails fails the whole. */
const lands =
  (...lost: string[]) =>
  async (_: string, files: File[], { onFrame }: OnFrame) => {
    files.forEach((file, index) => !lost.includes(file.name) && onFrame(aFrame(`ref-${file.name}`), index))
    if (files.some((file) => lost.includes(file.name))) throw new Error('No room for it')
  }
const image = (name: string, size = 10) =>
  Object.defineProperty(new File(['x'], name, { type: 'image/png' }), 'size', { value: size })
const attach = (...files: File[]) => act(async () => attachBeside(files))
const uploaded = () => canvasFiles.uploadImageFrames.mock.calls.map(([, files]) => (files as File[]).map((f) => f.name))
const chips = () => [...container.querySelectorAll('[data-ask-beside] [data-ask-chip]')].map((el) => el.textContent)
const tag = () => container.querySelector('[data-ask-beside-tag]')?.textContent
const keptFrom = () => container.querySelector('[data-ask-beside-kept]')?.textContent
const rows = () => [...container.querySelectorAll<HTMLElement>('[data-ask-menu] [role="option"]')]
const choose = async (query: string) => {
  await type(query)
  await press('Enter')
}
/** As after a reload: the browser is all that remembers. */
async function reload() {
  await act(async () => closeBeside())
  flushWords()
  const stored = { ...localStorage }
  await act(async () => forgetBeside())
  for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value)
}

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
    field().setSelectionRange(text.length, text.length)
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

describe('the conversation of Agent, once the server has the request', () => {
  const agent = () => useAskField.getState().threadId
  const idOf = (text: string) => sent().find((one) => one.text === text)!.id
  const ask = async (text: string, thing = 'hero') => {
    await pick([thing])
    await open()
    await type(text)
    await press('Enter')
  }
  beforeEach(() => {
    useAskField.setState({ canvasId: 'c1', threadId: 'before', picks: [], attachments: [] })
    useStore.setState({ composerDrafts: {}, composerSend: null })
  })

  it('is that request, not before it is there, and once however often it was tried', async () => {
    const request = hold()
    await ask('bigger')
    expect(agent()).toBe('before')
    await request.refuse(new Error('No connection'))
    expect(agent()).toBe('before')
    await act(async () => send().click())
    expect(agent()).toBe(idOf('bigger'))
    expect(useStore.getState().chat.map(({ id }) => id)).toEqual([idOf('bigger')])
    /* the next line starts empty, as ever */
    await open()
    expect(field().value).toBe('')
  })

  it('is the last one that was sent, though the first is answered last', async () => {
    const one = hold()
    await ask('hero one')
    const two = hold()
    await ask('prices two', 'pricing')
    await two.answer()
    expect(agent()).toBe(idOf('prices two'))
    await one.answer()
    expect(agent()).toBe(idOf('prices two'))
  })

  it.each([
    ['words', () => useStore.setState({ composerDrafts: { c1: 'half a thought' } })],
    ['a name', () => useAskField.setState({ picks: [{ kind: 'frame', id: 'pricing', name: 'Pricing' }] })],
    ['a picture', () => useAskField.setState({ attachments: [{ file: image('a'), preview: 'blob:a' }] })],
  ] as const)('stays with %s in its field, also when they came after the line was sent', async (_, hold_) => {
    const request = hold()
    await ask('bigger')
    await act(async () => hold_())
    await request.answer()
    expect(agent()).toBe('before')
    expect(line()).toBeNull()
  })

  /* ---- a request on its way from the field of Agent, then one from the line ---- */

  const PRICES = { kind: 'frame', id: 'pricing', name: 'Pricing' } as const
  const draft = () => useStore.getState().composerDrafts.c1
  const inField = (words: string) => act(async () => useStore.getState().setComposerDraft('c1', words))
  /** Sends what the field of Agent holds, as its button does. */
  const sendField = () => act(async () => void sendAsk({ canvasId: 'c1', text: draft()!, allowance: PLENTY }))
  const threadOf = (text: string) =>
    (
      sent()
        .filter((one) => one.text === text)
        .at(-1) as { threadId?: string }
    ).threadId

  it.each([
    ['its words alone', () => {}, {}],
    ['a name too', () => pickAskTarget(PRICES), { frames: ['pricing'] }],
    ['a picture too', () => attachImages([image('a')]), { attachments: ['ref-a'] }],
  ] as const)('is the line’s, sent after one from the field that comes last, with %s', async (_, add, context) => {
    await inField('field one')
    await act(async () => add())
    const one = hold()
    await sendField()
    await ask('line two')
    expect(agent()).toBe(idOf('line two'))
    expect(draft()).toBe('field one')
    await one.answer()
    expect(agent()).toBe(idOf('line two'))
    expect(useStore.getState().chat.map(({ text }) => text)).toContain('field one')
    expect(sent()[0]!.context ?? {}).toMatchObject(context)
    expect(draft()).toBe('')
    expect(useAskField.getState()).toMatchObject({ picks: [], attachments: [] })
  })

  it.each([
    ['words', 'and more', () => useStore.getState().setComposerDraft('c1', 'field one and more')],
    ['a name', '', () => pickAskTarget(PRICES)],
    ['a picture', '', () => attachImages([image('b')])],
  ] as const)(
    'stays when %s came after a send from the field, and that is still there once it is in',
    async (_, left, add) => {
      await inField('field one')
      const one = hold()
      await sendField()
      await act(async () => add())
      const { picks, attachments } = useAskField.getState()
      await ask('line two')
      expect(agent()).toBe('before')
      await one.answer()
      expect(agent()).toBe(idOf('field one'))
      expect(draft()).toBe(left)
      expect(useAskField.getState()).toMatchObject({ picks, attachments })
    },
  )

  it('stays with what the field holds while a suggestion is on its way: that takes nothing from it', async () => {
    await act(async () => pickAskTarget(PRICES))
    const one = hold()
    await act(async () => void sendAsk({ canvasId: 'c1', text: 'a page', allowance: PLENTY, suggested: true }))
    await ask('line two')
    expect(agent()).toBe('before')
    await one.answer()
    expect(useAskField.getState().picks).toEqual([PRICES])
  })

  it.each([
    ['a conversation', 'before', 'before'],
    ['a new one', null, undefined],
  ] as const)(
    'goes back to %s when what was written for it could not be sent, and sends it there',
    async (_, was, to) => {
      useAskField.setState({ threadId: was })
      await inField('field one')
      const one = hold()
      await sendField()
      await ask('line two')
      await ask('line three')
      expect(agent()).toBe(idOf('line three'))
      await one.refuse(new Error('No connection'))
      expect(agent()).toBe(was)
      expect(draft()).toBe('field one')
      await sendField()
      expect(sent().filter(({ text }) => text === 'field one')).toHaveLength(2)
      expect(threadOf('field one')).toBe(to)
      expect(draft()).toBe('')
    },
  )

  it('is the one that somebody went to by hand meanwhile, whatever fails', async () => {
    await inField('field one')
    const one = hold()
    await sendField()
    await ask('line two')
    await act(async () => showAskThread('elsewhere'))
    await one.refuse(new Error('No connection'))
    expect(agent()).toBe('elsewhere')
  })

  it('is there behind a folded column, with the words that a reload left kept for theirs', async () => {
    useAskField.setState({ canvasId: null, threadId: undefined })
    await ask('bigger')
    expect(useAskField.getState()).toMatchObject({ canvasId: 'c1', threadId: idOf('bigger') })
    await act(async () => useStore.getState().setComposerDraft('c1', 'half a thought'))
    flushWords()
    useAskField.setState({ canvasId: null, threadId: undefined })
    useStore.setState({ composerDrafts: {} })
    await ask('smaller')
    expect(agent()).toBeUndefined()
  })

  it('is another canvas’s own when that one was left meanwhile', async () => {
    const request = hold()
    await ask('bigger')
    await act(async () => useStore.setState({ canvas: aCanvas('edit', { id: 'c2' }), chat: [] }))
    useAskField.setState({ canvasId: 'c2', threadId: 'theirs' })
    await request.answer()
    expect(useAskField.getState()).toMatchObject({ canvasId: 'c2', threadId: 'theirs' })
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

describe('its lists', () => {
  const HERO = { kind: 'frame', id: 'hero', name: 'Hero' }

  it('say their name and how many rows they have, and send what was named after the thing', async () => {
    await open()
    await type('like @')
    expect(said()).toBe('Point at a frame or a page, 4 choices')
    expect(rows().map((row) => row.textContent)).toEqual(['Hero', 'Pricing', 'Sales', 'Help'])
    expect(rows()[1]!.getAttribute('aria-setsize')).toBe('4')
    expect(rows()[1]!.getAttribute('aria-posinset')).toBe('2')
    await choose('like @pri')
    await choose('like @hel')
    expect(chips()).toEqual(['Pricing', 'Help'])
    expect(said()).toBe('')
    /* the thing itself, named too, goes once */
    await choose('like @her')
    await type('like these')
    await press('Enter')
    expect(sent()[0]).toMatchObject({ text: 'like these', context: { frames: ['pricing', 'hero'], pages: ['q'] } })
  })

  it('send nothing for their key alone', async () => {
    await open()
    for (const key of ['/', '@']) {
      await type(key)
      expect(container.querySelector<HTMLButtonElement>('[data-ask-beside-send]')!.disabled).toBe(true)
      await press('Escape')
      await press('Enter')
    }
    expect(sent()).toEqual([])
  })

  it('open again for a key typed anew, once Esc closed them', async () => {
    await open()
    await type('/')
    expect(rows()).not.toHaveLength(0)
    await press('Escape')
    await type('/a')
    expect(rows()).toHaveLength(0)
    await type('')
    await type('/')
    expect(rows()).not.toHaveLength(0)
  })

  it('names a page with nothing picked, once each', async () => {
    await pick([])
    await open()
    await choose('@hel')
    await choose('@sal')
    await type('calmer')
    await press('Enter')
    expect(sent()[0]!.context).toEqual({ pages: ['p', 'q'] })
  })

  it('keeps what is picked in the request, and says how much of it goes', async () => {
    const many = Array.from({ length: 12 }, (_, i) => aFrame(`f${i}`, { name: `Screen ${i}` }))
    const others = Array.from({ length: 12 }, (_, i) => aFrame(`o${i}`, { name: `Other ${i}` }))
    await act(async () => useStore.setState({ canvas: showing([...many, ...others]) }))
    await pick(many.map(({ id }) => id))
    await open()
    expect(tag()).toBe('12 frames')
    await choose('@Other 0')
    expect(tag()).toBe('11 of 12 frames')
    /* one of them named too takes no place of its own */
    await choose('@Screen 3')
    expect(tag()).toBe('11 of 12 frames')
    for (let i = 1; i < 12; i++) await choose(`@Other ${i}`)
    /* eleven names at most: one of what is picked always goes */
    expect(chips()).toHaveLength(11)
    await type('the same spacing')
    await press('Enter')
    const { frames } = sent()[0]!.context as { frames: string[] }
    expect(frames).toHaveLength(12)
    expect(frames.some((id) => id.startsWith('f'))).toBe(true)
  })

  it('takes back a name with its cross, and off what the server no longer has', async () => {
    mocks.sendChat.mockRejectedValueOnce(new ApiError(400, { missing: ['pricing'] } as never))
    await open()
    await choose('@pri')
    await choose('@hel')
    await act(async () => container.querySelector<HTMLElement>('[aria-label="Remove Help"]')!.click())
    expect(chips()).toEqual(['Pricing'])
    await type('like it')
    await press('Enter')
    expect(problem()).toMatch(/no longer on the canvas/)
    expect(chips()).toEqual([])
    expect(line()!.picks).not.toContainEqual(HERO)
    await press('Enter')
    expect(sent()[1]!.context).toEqual({ frames: ['hero'] })
  })

  it('close with Esc and keep the words, and the next Esc closes the line', async () => {
    await open()
    await type('like @')
    await press('Escape')
    expect(rows()).toEqual([])
    expect(field().value).toBe('like @')
    await press('Escape')
    expect(line()).toBeNull()
  })

  it('cannot be opened by "+" or "Skills" while the line sends', async () => {
    const off = () =>
      ['[data-ask-plus]', '[data-ask-beside-skills]'].map(
        (one) => container.querySelector<HTMLButtonElement>(one)!.disabled,
      )
    const request = hold()
    await open()
    await type('bigger')
    expect(off()).toEqual([false, false])
    await press('Enter')
    expect(off()).toEqual([true, true])
    await request.refuse(new Error('The server is away'))
    expect(off()).toEqual([false, false])
  })

  it('start a duel with the words, which are not kept once it began', async () => {
    await open()
    await type('two heroes /comp')
    await press('Enter')
    const duel = container.querySelector<HTMLElement>('[data-duel]')!
    expect(duel.dataset.duel).toBe('two heroes ')
    /* a press in that window is not one beside the line */
    await act(async () => void document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    expect(line()).not.toBeNull()
    await act(async () => duel.click())
    expect(line()).toBeNull()
    await open()
    expect(field().value).toBe('')
  })
})

describe('its pictures', () => {
  it('are said when there are too many, one is too big, or it is none', async () => {
    await open()
    await attach(image('big.png', 6 * 1024 * 1024))
    expect(problem()).toContain('“big.png” is over 5 MB')
    await attach(new File(['x'], 'notes.pdf', { type: 'application/pdf' }))
    expect(problem()).toContain('“notes.pdf” is not an image')
    await attach(...['a', 'b', 'c', 'd', 'e'].map((name) => image(name)))
    expect(problem()).toContain('Up to 4 images at a time')
    expect(chips()).toEqual(['a', 'b', 'c', 'd'])
    /* they are the line's, not those of Agent */
    expect(useAskField.getState().attachments).toEqual([])
  })

  it('are uploaded once, also when only one of the two landed', async () => {
    canvasFiles.uploadImageFrames.mockImplementationOnce(lands('b.png'))
    await open()
    await attach(image('a.png'), image('b.png'))
    await type('like these')
    await press('Enter')
    expect(problem()).toBe('No room for it')
    expect(chips()).toEqual(['a.png', 'b.png'])
    expect(sent()).toEqual([])
    mocks.sendChat.mockRejectedValueOnce(new Error('No connection'))
    await press('Enter')
    /* left, and opened again */
    await pick(['pricing'])
    await open()
    expect(chips()).toEqual([])
    await pick(['hero'])
    await open()
    expect(chips()).toEqual(['a.png', 'b.png'])
    await press('Enter')
    expect(uploaded()).toEqual([['a.png', 'b.png'], ['b.png'], []])
    const [first, second] = sent()
    expect(second).toEqual(first)
    expect(second!.context).toEqual({ frames: ['hero'], attachments: ['ref-a.png', 'ref-b.png'] })
  })

  it('keep their frames when the line is left while they go up', async () => {
    let go!: () => void
    canvasFiles.uploadImageFrames.mockImplementationOnce(async (...args: Parameters<ReturnType<typeof lands>>) => {
      await new Promise<void>((resolve) => (go = resolve))
      return lands('b.png')(...args)
    })
    await open()
    await attach(image('a.png'), image('b.png'))
    await type('like these')
    await press('Enter')
    await pick(['pricing'])
    await act(async () => go())
    expect(notices()).toContain('Hero')
    await pick(['hero'])
    await open()
    expect(chips()).toEqual(['a.png', 'b.png'])
    await press('Enter')
    expect(uploaded().at(-1)).toEqual(['b.png'])
  })

  it('make it another request once one was taken off', async () => {
    mocks.sendChat.mockRejectedValueOnce(new Error('No connection'))
    await open()
    await attach(image('a.png'))
    await type('like this')
    await press('Enter')
    await act(async () => container.querySelector<HTMLElement>('[aria-label="Remove a.png"]')!.click())
    await press('Enter')
    const [first, second] = sent()
    expect(second!.id).not.toBe(first!.id)
    expect(second!.context).toEqual({ frames: ['hero'] })
  })
})

describe('what the browser keeps', () => {
  afterEach(() => void vi.useRealTimers())

  it('comes back after a reload with its hour, until one types', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 10, 14, 2) })
    await open()
    await choose('@pri')
    await type('bigger')
    vi.setSystemTime(new Date(2026, 5, 10, 16, 30))
    await reload()
    await open()
    expect(field().value).toBe('bigger')
    expect(chips()).toEqual(['Pricing'])
    expect(keptFrom()).toBe('Kept from 14:02')
    expect(document.getElementById(field().getAttribute('aria-describedby')!)?.textContent).toBe('Kept from 14:02')
    /* nothing was typed: it is still from then */
    vi.setSystemTime(new Date(2026, 5, 11, 9, 0))
    await reload()
    await open()
    expect(keptFrom()).toBe('Kept from Jun 10, 14:02')
    await type('bigger, and')
    expect(keptFrom()).toBeUndefined()
  })

  it('says that a picture did not stay', async () => {
    await open()
    await attach(image('a.png'))
    await type('like this')
    await act(async () => closeBeside())
    await open()
    expect(chips()).toEqual(['a.png'])
    expect(keptFrom()).toMatch(/^Kept from \d\d:\d\d$/)
    await reload()
    await open()
    expect(chips()).toEqual([])
    expect(keptFrom()).toMatch(/, without its picture$/)
  })

  it('is one account’s, also in a page that stays open', async () => {
    await open()
    await type('a secret')
    await act(async () => closeBeside())
    setWordsOwner('bob')
    await open()
    expect(field().value).toBe('')
    await act(async () => closeBeside())
    setWordsOwner('alice')
    await open()
    expect(field().value).toBe('')
  })

  it('goes once the server has it, and is not there again while it is on its way', async () => {
    const request = hold()
    await open()
    await type('bigger')
    await press('Enter')
    await act(async () => closeBeside())
    await open()
    expect(field().value).toBe('')
    await act(async () => closeBeside())
    await request.answer()
    await reload()
    await open()
    expect(field().value).toBe('')
  })

  it('is the same request after a reload, and none when it had arrived', async () => {
    mocks.sendChat.mockRejectedValueOnce(new Error('No connection'))
    await open()
    await type('bigger')
    await press('Enter')
    await reload()
    await open()
    expect(problem()).toBeUndefined()
    await press('Enter')
    const [first, second] = sent()
    expect(second!.id).toBe(first!.id)

    mocks.sendChat.mockRejectedValueOnce(new Error('The answer was lost'))
    await open()
    await type('smaller')
    await press('Enter')
    await reload()
    const { id } = sent().at(-1)!
    useStore.setState({ chat: [asked(id, 'smaller', 1, { canvasId: 'c1', fromUserId: 'alice' })] })
    await open()
    expect(field().value).toBe('')
  })

  it('has the last words of two tabs, and leaves what is on the screen', async () => {
    await open()
    await type('from here')
    flushWords()
    const [key] = Object.keys({ ...localStorage }).filter((one) => one.startsWith('doop:beside-draft:'))
    const other = { ...JSON.parse(localStorage.getItem(key!)!), text: 'from there', at: Date.now() + 60_000 }
    localStorage.setItem(key!, JSON.stringify(other))
    expect(field().value).toBe('from here')
    await act(async () => closeBeside())
    await open()
    expect(field().value).toBe('from there')
  })
})
