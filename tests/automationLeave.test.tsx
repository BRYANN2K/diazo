// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_NAME, type Automation } from '../shared/automations'

/* Leaving an automation that is not saved: the question, its three answers, a
   save that fails, and what asks nothing. Then what one does while a save is on
   its way, which stays. The back and forward buttons and the
   browser's own question need a real browser: automationLeaveBrowser.test.ts. */

const mocks = vi.hoisted(() => ({
  getAutomation: vi.fn(),
  updateAutomation: vi.fn(),
  closeWindow: vi.fn(() => Promise.resolve()),
}))
vi.mock('../src/App', () => import('../src/lib/navigate'))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/shell', async (original) => ({
  ...(await original<typeof import('../src/lib/shell')>()),
  isDesktopShell: () => true,
}))
vi.mock('../src/lib/api', async (original) => {
  const actual = await original<typeof import('../src/lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      getAutomation: mocks.getAutomation,
      updateAutomation: mocks.updateAutomation,
      listCanvases: () => Promise.resolve([]),
      integrations: () => Promise.resolve({}),
      listRuns: () => Promise.resolve([]),
      runAutomation: () => Promise.resolve({ id: 'r1', status: 'running', startedAt: 0 }),
    },
  }
})

const { ApiError } = await import('../src/lib/api')
const { setLocale } = await import('../src/lib/i18n')
const { closeActiveTab, closeAllTabs, closeOtherTabs, closeTab, ensureTab, useTabs } =
  await import('../src/lib/desktop')
const { askBeforeShellLeaves } = await import('../src/lib/desktopHold')
const { leavePage } = await import('../src/lib/navigate')
const { UpdateCard } = await import('../src/components/UpdateCard')
const { AutomationEditor } = await import('../src/pages/AutomationEditor')
const { TooltipProvider } = await import('../src/components/ui/tooltip')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const HERE = '/automations/a1'
const saved: Automation = {
  id: 'a1',
  name: 'Friday review',
  enabled: true,
  trigger: { type: 'schedule' },
  schedule: { kind: 'daily', weekday: 1, hour: 9, minute: 0, tz: 'UTC' },
  steps: [{ id: 's1', type: 'agent', title: 'Review', prompt: 'Look', roles: ['doop'], canvasId: 'c1' }],
  nextRunAt: null,
  lastRun: null,
  createdAt: 0,
  updatedAt: 0,
}

let root: Root
let container: HTMLDivElement

const question = () => document.querySelector('[role="dialog"]')
const buttons = () => Array.from(document.querySelectorAll('button'))
const button = (label: string) => {
  const found = buttons().find((b) => b.textContent === label || b.getAttribute('aria-label') === label)
  if (!found) throw new Error(`no button "${label}"`)
  return found
}
const press = (label: string) => act(async () => button(label).click())
const prompt = () => document.querySelector('textarea')!
const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(async () => {
    const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })

/** A save that waits for the test to answer it. */
function pendingSave() {
  let answer!: (a: Automation) => void
  let refuse!: (err: Error) => void
  mocks.updateAutomation.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        answer = resolve
        refuse = reject
      }),
  )
  return {
    answer: (a: Automation) => act(async () => answer(a)),
    refuse: (err: Error) => act(async () => refuse(err)),
  }
}

beforeEach(async () => {
  setLocale('en')
  history.replaceState(null, '', HERE)
  mocks.getAutomation.mockResolvedValue(saved)
  mocks.updateAutomation.mockReset()
  mocks.updateAutomation.mockImplementation((_id: string, patch: Partial<Automation>) =>
    Promise.resolve({ ...saved, ...patch }),
  )
  mocks.closeWindow.mockClear()
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () =>
    root.render(
      <TooltipProvider>
        <AutomationEditor automationId="a1" />
      </TooltipProvider>,
    ),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useTabs.setState({ tabs: [] })
})

describe('leaving an automation that is not saved', () => {
  it('asks, and Cancel stays with the work', async () => {
    await type(prompt(), 'Look twice')
    await press('Automations')
    expect(question()?.textContent).toContain('Save your changes first?')
    expect(question()?.textContent).toContain('The next run still uses the old version.')
    const answers = Array.from(question()!.querySelectorAll('[data-slot="modal-actions"] button'))
    expect(answers.map((b) => b.textContent)).toEqual(['Cancel', 'Leave without saving', 'Save and leave'])
    await press('Cancel')
    expect(question()).toBeNull()
    expect(location.pathname).toBe(HERE)
    expect(prompt().value).toBe('Look twice')
    expect(mocks.updateAutomation).not.toHaveBeenCalled()
  })

  it('leaves without saving', async () => {
    await type(prompt(), 'Look twice')
    await press('Automations')
    await press('Leave without saving')
    expect(location.pathname).toBe('/automations')
    expect(mocks.updateAutomation).not.toHaveBeenCalled()
  })

  it('saves, then leaves, once, and only when the save has worked', async () => {
    await type(prompt(), 'Look twice')
    await press('Automations')
    const save = pendingSave()
    const answer = button('Save and leave')
    await act(async () => answer.click())
    await act(async () => answer.click())
    expect(location.pathname).toBe(HERE)
    expect(mocks.updateAutomation).toHaveBeenCalledTimes(1)
    const sent = mocks.updateAutomation.mock.calls[0]![1] as Partial<Automation>
    expect(sent.steps![0]).toMatchObject({ prompt: 'Look twice' })
    await save.answer({ ...saved, ...sent })
    expect(location.pathname).toBe('/automations')
  })

  it('stays with the work and says why when the save fails', async () => {
    await type(prompt(), 'Look twice')
    await press('Automations')
    mocks.updateAutomation.mockRejectedValueOnce(new ApiError(400, '{"error":"one of the canvases is not yours"}'))
    await press('Save and leave')
    expect(location.pathname).toBe(HERE)
    expect(question()).toBeNull()
    expect(prompt().value).toBe('Look twice')
    expect(document.querySelector('[data-slot="toast"]')?.textContent).toBe('one of the canvases is not yours')
    /* and the page still holds the work */
    await press('Automations')
    expect(question()).not.toBeNull()
  })

  it('stays when Esc is pressed while it saves', async () => {
    await type(prompt(), 'Look twice')
    await press('Automations')
    const save = pendingSave()
    await press('Save and leave')
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(question()).toBeNull()
    await save.answer({ ...saved, ...(mocks.updateAutomation.mock.calls[0]![1] as Partial<Automation>) })
    expect(location.pathname).toBe(HERE)
  })

  it('asks in Portuguese', async () => {
    await act(async () => setLocale('pt-BR'))
    await type(prompt(), 'Look twice')
    await press('Automações')
    expect(question()?.textContent).toContain('Salvar as alterações antes?')
    expect(question()?.textContent).toContain('A próxima execução ainda usa a versão antiga.')
    const answers = Array.from(question()!.querySelectorAll('[data-slot="modal-actions"] button'))
    expect(answers.map((b) => b.textContent)).toEqual(['Cancelar', 'Sair sem salvar', 'Salvar e sair'])
  })
})

describe('what asks nothing', () => {
  it('nothing changed, or changed back', async () => {
    await type(prompt(), 'Look twice')
    await type(prompt(), 'Look')
    await press('Automations')
    expect(question()).toBeNull()
    expect(location.pathname).toBe('/automations')
  })

  it.each([
    ['the name', () => rename('Monday review')],
    ['the switch', () => act(async () => document.querySelector<HTMLElement>('[role="switch"]')!.click())],
  ])('%s, while its own save is on its way', async (_what, change) => {
    pendingSave()
    await change()
    expect(mocks.updateAutomation).toHaveBeenCalledTimes(1)
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(false)
    await press('Automations')
    expect(question()).toBeNull()
    expect(location.pathname).toBe('/automations')
  })

  it('a name that the server cut', async () => {
    mocks.updateAutomation.mockResolvedValueOnce({ ...saved, name: 'M'.repeat(80) })
    await rename('M'.repeat(90))
    await press('Automations')
    expect(question()).toBeNull()
  })

  async function rename(name: string) {
    const field = document.querySelector<HTMLInputElement>('header input')!
    await act(async () => field.focus())
    await type(field, name)
    await act(async () => field.blur())
  }
})

describe('the tabs of the desktop app', () => {
  const tabs = () => useTabs.getState().tabs.map((tab) => tab.id)
  beforeEach(async () => {
    ensureTab('one', 'One')
    ensureTab('two', 'Two')
    ;(window as { __TAURI__?: unknown }).__TAURI__ = {
      window: { getCurrentWindow: () => ({ close: mocks.closeWindow }) },
    }
    await type(prompt(), 'Look twice')
  })
  afterEach(() => {
    delete (window as { __TAURI__?: unknown }).__TAURI__
  })

  it.each([
    ['all of them', () => closeAllTabs(), [], '/'],
    ['the others', () => closeOtherTabs('two', HERE), ['two'], '/c/two'],
  ])('closing %s asks before a tab goes', async (_what, close, left, address) => {
    await act(async () => close())
    expect(question()).not.toBeNull()
    await press('Cancel')
    expect(tabs()).toEqual(['one', 'two'])
    expect(location.pathname).toBe(HERE)
    await act(async () => close())
    await press('Leave without saving')
    expect(tabs()).toEqual(left)
    expect(location.pathname).toBe(address)
  })

  it('⌘W asks before the window closes', async () => {
    await act(async () => closeActiveTab())
    expect(question()).not.toBeNull()
    expect(mocks.closeWindow).not.toHaveBeenCalled()
    await press('Save and leave')
    expect(mocks.updateAutomation).toHaveBeenCalledTimes(1)
    expect(mocks.closeWindow).toHaveBeenCalledTimes(1)
  })

  it('closing a tab in the background leaves the page alone, so it asks nothing', async () => {
    await act(async () => closeTab('one', HERE))
    expect(question()).toBeNull()
    expect(tabs()).toEqual(['two'])
    expect(location.pathname).toBe(HERE)
  })
})

describe('the desktop app', () => {
  type Handler = (event: { payload: unknown }) => void
  const handlers: Record<string, Handler> = {}
  const invoke = vi.fn((_command: string, _args?: object): Promise<unknown> => Promise.resolve())
  const listen = (name: string, handler: Handler) => {
    handlers[name] = handler
    return Promise.resolve(() => {})
  }
  const sent = (command: string) => invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args)
  /** The shell is asked to quit, or to close the window, and asks the page. */
  const asked = (way: 'quit' | 'close' | 'update') => act(async () => handlers['page-leave']!({ payload: way }))

  beforeEach(async () => {
    invoke.mockClear()
    invoke.mockImplementation(() => Promise.resolve())
    Object.assign(window, {
      __TAURI__: { core: { invoke }, event: { listen } },
      __DIAZO_PAGE_HOLD__: true,
      __DOOP_UPDATE_CARD__: true,
    })
    if (!handlers['page-leave']) await act(async () => askBeforeShellLeaves(leavePage))
  })
  afterEach(() => {
    for (const name of ['__TAURI__', '__DIAZO_PAGE_HOLD__', '__DOOP_UPDATE_CARD__'])
      Reflect.deleteProperty(window, name)
  })

  it('knows when the page holds something, and when it does not any more', async () => {
    expect(sent('page_hold')).toEqual([])
    await type(prompt(), 'Look twice')
    expect(sent('page_hold')).toEqual([{ held: true }])
    await press('Save')
    expect(sent('page_hold')).toEqual([{ held: true }, { held: false }])
  })

  it.each(['quit', 'close'] as const)('%s asks, answers the shell at once, and Cancel stays', async (way) => {
    await type(prompt(), 'Look twice')
    invoke.mockClear()
    await asked(way)
    expect(question()?.textContent).toContain('Save your changes first?')
    expect(sent('page_hold')).toEqual([{ held: true }])
    await press('Cancel')
    expect(sent('page_leave')).toEqual([])
    expect(prompt().value).toBe('Look twice')
    /* and it asks again the next time */
    await asked(way)
    await press('Leave without saving')
    expect(sent('page_leave')).toEqual([{ way }])
    expect(mocks.updateAutomation).not.toHaveBeenCalled()
  })

  it.each([
    ['quit', 'close'],
    ['close', 'quit'],
    ['quit', 'quit'],
  ] as const)('%s, then %s while it asks: one question, and the first way is the one taken', async (first, second) => {
    await type(prompt(), 'Look twice')
    await asked(first)
    invoke.mockClear()
    await asked(second)
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    expect(sent('page_hold')).toEqual([{ held: true }])
    await press('Leave without saving')
    expect(sent('page_leave')).toEqual([{ way: first }])
  })

  it('saves, then quits, and stays when the save fails', async () => {
    await type(prompt(), 'Look twice')
    await asked('quit')
    mocks.updateAutomation.mockRejectedValueOnce(new Error('offline'))
    await press('Save and leave')
    expect(sent('page_leave')).toEqual([])
    await asked('quit')
    const save = pendingSave()
    await press('Save and leave')
    expect(sent('page_leave')).toEqual([])
    await save.answer({ ...saved, ...(mocks.updateAutomation.mock.calls[1]![1] as Partial<Automation>) })
    expect(sent('page_leave')).toEqual([{ way: 'quit' }])
  })

  it('goes at once when nothing is held', async () => {
    await asked('quit')
    expect(question()).toBeNull()
    expect(sent('page_hold')).toEqual([{ held: false }])
    expect(sent('page_leave')).toEqual([{ way: 'quit' }])
  })

  it('Restart to update asks, and an update that fails leaves the page holding the work', async () => {
    const card = document.body.appendChild(document.createElement('div'))
    const cardRoot = createRoot(card)
    await act(async () => cardRoot.render(<UpdateCard />))
    await act(async () => handlers['update-ready']!({ payload: { version: '9.0.0', current: '0.16.0' } }))
    await type(prompt(), 'Look twice')
    invoke.mockImplementation((command) =>
      command === 'update_restart' ? Promise.reject(new Error('refused')) : Promise.resolve(),
    )
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    await press('Restart to update')
    expect(question()).not.toBeNull()
    expect(sent('update_restart')).toHaveLength(0)
    await press('Leave without saving')
    expect(sent('update_restart')).toHaveLength(1)
    error.mockRestore()
    /* still there, with the work: the next way out asks again */
    expect(sent('page_hold').at(-1)).toEqual({ held: true })
    await press('Automations')
    expect(question()).not.toBeNull()
    expect(prompt().value).toBe('Look twice')
    await act(async () => cardRoot.unmount())
    card.remove()
  })
})

describe('what one does while a save is on its way', () => {
  /** The answer of the server to the last save, which cuts and trims. */
  const answered = (change: Partial<Automation> = {}): Automation => {
    const sent = mocks.updateAutomation.mock.calls.at(-1)![1] as Partial<Automation>
    const steps = sent.steps?.map((s) => (s.type === 'agent' ? { ...s, title: s.title.trim() } : s))
    return { ...saved, ...sent, ...(steps && { steps }), ...change }
  }
  const saveLit = () => !button('Save').hasAttribute('disabled')
  const titles = () =>
    Array.from(document.querySelectorAll<HTMLInputElement>('[aria-label="Task title"]')).map((f) => f.value)
  const title = () => document.querySelector<HTMLInputElement>('[aria-label="Task title"]')!
  const key = () =>
    act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, cancelable: true })))

  it.each([
    ['Save', () => press('Save')],
    ['⌘S', key],
    ['Run now', () => press('Run now')],
  ])('%s: the words stay, the rest takes the answer, and Save lights up again', async (_door, door) => {
    await type(title(), ' Review it ')
    await type(prompt(), 'Look twice')
    const save = pendingSave()
    await door()
    await type(prompt(), 'Look twice, then write')
    await save.answer(answered())
    expect(prompt().value).toBe('Look twice, then write')
    expect(title().value).toBe('Review it')
    expect(saveLit()).toBe(true)
    await press('Automations')
    expect(question()).not.toBeNull()
    await press('Save and leave')
    const sent = mocks.updateAutomation.mock.calls.at(-1)![1] as Partial<Automation>
    expect(sent.steps![0]).toMatchObject({ prompt: 'Look twice, then write' })
    expect(location.pathname).toBe('/automations')
  })

  it('Save and leave, then Esc: the words typed after stay', async () => {
    await type(prompt(), 'Look twice')
    await press('Automations')
    const save = pendingSave()
    await press('Save and leave')
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    await type(prompt(), 'Look three times')
    await save.answer(answered())
    expect(location.pathname).toBe(HERE)
    expect(prompt().value).toBe('Look three times')
    expect(saveLit()).toBe(true)
  })

  it('a step added stays, and so does one taken out', async () => {
    await type(prompt(), 'Look twice')
    const first = pendingSave()
    await press('Save')
    await press('+ Add step')
    await act(async () =>
      buttons()
        .find((b) => b.textContent?.includes('Agent task'))!
        .click(),
    )
    await first.answer(answered())
    expect(titles()).toEqual(['Review', ''])
    expect(saveLit()).toBe(true)

    const second = pendingSave()
    await press('Save')
    await press('Remove step')
    await second.answer(answered())
    expect(titles()).toEqual([''])
    expect(saveLit()).toBe(true)
  })

  it('nothing touched: Save goes out, and nothing is asked', async () => {
    await type(title(), ' Review it ')
    const save = pendingSave()
    await press('Save')
    await save.answer(answered())
    expect(title().value).toBe('Review it')
    expect(saveLit()).toBe(false)
    await press('Automations')
    expect(question()).toBeNull()
  })

  it('a save that fails loses nothing', async () => {
    await type(prompt(), 'Look twice')
    const save = pendingSave()
    await press('Save')
    await type(prompt(), 'Look three times')
    await save.refuse(new Error('offline'))
    expect(prompt().value).toBe('Look three times')
    expect(saveLit()).toBe(true)
  })

  it('the switch and the name stay, whichever answer comes last', async () => {
    const toggle = () => document.querySelector<HTMLElement>('[role="switch"]')!
    const name = document.querySelector<HTMLInputElement>('header input')!
    await type(prompt(), 'Look twice')
    const save = pendingSave()
    await press('Save')
    const answer = answered()
    const flipped = pendingSave()
    await act(async () => toggle().click())
    await save.answer(answer)
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    /* the switch was read by the server before the save was written */
    await flipped.answer({ ...saved, enabled: false })
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(prompt().value).toBe('Look twice')
    expect(saveLit()).toBe(false)

    await type(prompt(), 'Look three times')
    const again = pendingSave()
    await press('Save')
    const older = { ...answered(), enabled: false }
    await act(async () => name.focus())
    await type(name, 'Monday review')
    await act(async () => name.blur())
    await again.answer(older)
    expect(name.value).toBe('Monday review')
    expect(saveLit()).toBe(false)
  })

  it('Run now waits for the save, so that one press is one run', async () => {
    await type(prompt(), 'Look twice')
    const save = pendingSave()
    await press('Save')
    expect(button('Run now').hasAttribute('disabled')).toBe(true)
    await save.answer(answered())
    expect(button('Run now').hasAttribute('disabled')).toBe(false)
  })
})

it('the name field stops where the server cuts', () => {
  expect(document.querySelector<HTMLInputElement>('header input')!.maxLength).toBe(MAX_NAME)
})
