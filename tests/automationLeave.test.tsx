// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Automation } from '../shared/automations'

/* Leaving an automation that is not saved: the question, its three answers, a
   save that fails, and what asks nothing. The back and forward buttons and the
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
    },
  }
})

const { ApiError } = await import('../src/lib/api')
const { setLocale } = await import('../src/lib/i18n')
const { closeActiveTab, closeAllTabs, closeOtherTabs, closeTab, ensureTab, useTabs } =
  await import('../src/lib/desktop')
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
