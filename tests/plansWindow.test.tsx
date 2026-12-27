// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLANS } from '../shared/billing'
import type { WorkspaceDetail, WorkspaceRole } from '../shared/types'
import { ApiError } from '../src/lib/api'
import { setLocale, type Locale } from '../src/lib/i18n'
import { en } from '../src/lib/i18n/en'
import { ptBR } from '../src/lib/i18n/pt-BR'

/* The window of the plans opens before its workspace is there, and until then
   nobody knows who looks at it. The receipts go to who pays: the owner alone
   reads where, and how to pay. The way to ask for more is everybody's. When
   the workspace does not come, the window says so and asks again. */

const ME = 'sam@fieldnote.example'

const mocks = vi.hoisted(() => ({ billingPlans: vi.fn(), getWorkspace: vi.fn(), workspaceCheckout: vi.fn() }))
vi.mock('../src/lib/auth', () => ({
  authClient: { useSession: () => ({ data: { user: { id: 'me', name: 'Sam Okafor', email: ME } } }) },
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>()
  return { ...actual, api: { ...actual.api, ...mocks } }
})

const { UpgradeModal } = await import('../src/components/WorkspaceModals')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const OWNER = { userId: 'maya', name: 'Maya Lindqvist', email: 'maya@fieldnote.example' }
const SAM = { userId: 'me', name: 'Sam Okafor', email: ME }

function workspaceSeenBy(role: WorkspaceRole): WorkspaceDetail {
  const owner = role === 'owner' ? SAM : OWNER
  return {
    id: 'w1',
    name: 'Fieldnote',
    ownerId: owner.userId,
    role,
    status: 'inactive',
    active: false,
    plan: null,
    interval: null,
    seats: 0,
    memberCount: 2,
    canvasCount: 0,
    cancelAtPeriodEnd: false,
    frameStatuses: [],
    frameStatusesCustom: false,
    createdAt: 0,
    updatedAt: 0,
    members: [{ ...owner, role: 'owner', addedAt: 0 }, ...(role === 'owner' ? [] : [{ ...SAM, role, addedAt: 1 }])],
    invites: [],
    billing: { enabled: true, portal: false },
  }
}

const WORDS: Record<
  Locale,
  { more: string; receipts: string; ask: string; checkout: string; payment: string; failed: string; retry: string }
> = {
  en: {
    more: 'Need invoicing, SSO or a bigger team? Talk to us.',
    receipts: `Receipts go to ${ME}.`,
    ask: 'Ask Maya Lindqvist to choose a plan',
    checkout: 'Continue to checkout',
    payment: 'You’ll set up payment on Stripe’s secure checkout.',
    failed: 'Could not load the plans of this workspace.',
    retry: 'Try again',
  },
  'pt-BR': {
    more: 'Precisa de faturamento, SSO ou uma equipe maior? Fale com a gente.',
    receipts: `Os recibos vão para ${ME}.`,
    ask: 'Peça a Maya Lindqvist para escolher um plano',
    checkout: 'Continuar para o checkout',
    payment: 'Você vai configurar o pagamento no checkout seguro do Stripe.',
    failed: 'Não foi possível carregar os planos deste workspace.',
    retry: 'Tentar de novo',
  },
}

let container: HTMLDivElement
let root: Root
let answer: (workspace: WorkspaceDetail) => Promise<void>
let refuse: (error?: Error) => Promise<void>

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.billingPlans.mockResolvedValue({ enabled: true, plans: PLANS, intervals: ['month', 'year'] })
  mocks.getWorkspace.mockReset().mockImplementation(
    () =>
      new Promise<WorkspaceDetail>((resolve, reject) => {
        answer = (workspace) => act(async () => resolve(workspace))
        refuse = (error = new TypeError('Failed to fetch')) => act(async () => reject(error))
      }),
  )
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  setLocale('en')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function open(locale: Locale) {
  setLocale(locale)
  await act(async () => root.render(<UpgradeModal workspaceId="w1" onClose={() => {}} />))
}

const dialogNow = () => document.querySelector('[role="dialog"]')!
const button = (words: string) => [...dialogNow().querySelectorAll('button')].find((b) => b.textContent === words)

/** What the window says, and what one can do in it. */
function seen(locale: Locale) {
  const dialog = dialogNow()
  const text = dialog.textContent!.replace(/\s+/g, ' ')
  const words = WORDS[locale]
  const checkout = button(words.checkout)
  return {
    address: text.includes(ME),
    receipts: text.includes(words.receipts),
    payment: text.includes(words.payment),
    ask: text.includes(words.ask),
    more: text.includes(words.more),
    checkout: checkout ? (checkout.disabled ? 'waits' : 'ready') : 'none',
  }
}

const NOBODY_YET = { address: false, receipts: false, payment: false, ask: false, more: true, checkout: 'none' }

describe.each(['en', 'pt-BR'] as const)('the window of the plans, in %s', (locale) => {
  it('says nothing of the owner or of a member while the workspace loads', async () => {
    await open(locale)
    expect(seen(locale)).toEqual(NOBODY_YET)
  })

  it('tells the owner where the receipts go', async () => {
    await open(locale)
    await answer(workspaceSeenBy('owner'))
    expect(seen(locale)).toEqual({
      address: true,
      receipts: true,
      payment: true,
      ask: false,
      more: true,
      checkout: 'ready',
    })
  })

  it.each(['member', 'admin'] as const)(
    'sends a person who is %s to the owner, with no word of a receipt or a payment',
    async (role) => {
      await open(locale)
      await answer(workspaceSeenBy(role))
      expect(seen(locale)).toEqual({ ...NOBODY_YET, ask: true })
    },
  )
})

it('shows no address when the workspace never comes', async () => {
  await open('en')
  await refuse()
  expect(seen('en')).toEqual(NOBODY_YET)
})

describe('when the workspace does not load', () => {
  const failure = () => dialogNow().querySelector('[role="alert"]')?.textContent ?? null
  const failed = (locale: Locale) => WORDS[locale].failed + WORDS[locale].retry
  const waiting = () => dialogNow().textContent!.includes(en.home.countingSeats)

  it.each([
    { why: 'the server answers an error', error: new ApiError(500, '{"error":"workspace not found"}') },
    { why: 'there is no network', error: new TypeError('Failed to fetch') },
  ])('says so and offers to try again: $why', async ({ error }) => {
    await open('pt-BR')
    expect(failure()).toBeNull()
    await refuse(error)
    expect(failure()).toBe(failed('pt-BR'))
    expect(dialogNow().textContent).not.toContain(ptBR.home.countingSeats)
    expect(seen('pt-BR')).toEqual(NOBODY_YET)
  })

  it('says so when the plans do not come, with nothing left that looks like loading', async () => {
    mocks.billingPlans.mockRejectedValue(new ApiError(502, ''))
    await open('en')
    await answer(workspaceSeenBy('owner'))
    expect(failure()).toBe(failed('en'))
    expect(dialogNow().querySelector('[data-slot="skeleton"]')).toBeNull()
  })

  it('says so when no answer comes, and takes the one that comes late', async () => {
    vi.useFakeTimers()
    await open('en')
    await act(async () => vi.advanceTimersByTime(9_000))
    expect([failure(), waiting()]).toEqual([null, true])
    await act(async () => vi.advanceTimersByTime(1_000))
    expect([failure(), waiting()]).toEqual([failed('en'), false])
    await answer(workspaceSeenBy('owner'))
    expect(failure()).toBeNull()
    expect(seen('en').checkout).toBe('ready')
  })

  it('is as if it had loaded the first time after Try again, with the keyboard on the same row', async () => {
    await open('en')
    await answer(workspaceSeenBy('owner'))
    const loaded = dialogNow().textContent
    act(() => root.unmount())
    root = createRoot(container)

    await open('en')
    await refuse()
    button(WORDS.en.retry)!.focus()
    await act(async () => button(WORDS.en.retry)!.click())
    expect([failure(), waiting()]).toEqual([null, true])
    const row = document.activeElement!
    await refuse()
    expect(row.contains(button(WORDS.en.retry)!)).toBe(true)
    await act(async () => button(WORDS.en.retry)!.click())
    await answer(workspaceSeenBy('owner'))
    expect(dialogNow().textContent).toBe(loaded)
    expect(document.activeElement).toBe(row)
    expect(row.contains(button(WORDS.en.checkout)!)).toBe(true)
  })
})

describe('the words of the window', () => {
  /** every text the window shows or a screen reader hears */
  function texts() {
    const all = [...dialogNow().querySelectorAll('*'), dialogNow()].flatMap((el) => [
      ...[...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent!),
      ...['aria-label', 'title', 'placeholder', 'alt'].map((name) => el.getAttribute(name) ?? ''),
    ])
    return all.map((text) => text.trim()).filter((text) => /\p{L}/u.test(text))
  }
  const forms = (catalog: object) =>
    Object.values(catalog).flatMap((m: string | { one: string; other: string }) =>
      typeof m === 'string' ? [m] : [m.one, m.other],
    )
  /** the texts that no Portuguese message of the window can have made */
  function notPortuguese() {
    const known = [...forms(ptBR.home), ...forms(ptBR.workspace), ...forms(ptBR.common)]
      .filter((message) => message.replace(/\{\w+\}/g, '').replace(/[^\p{L}]/gu, '').length > 3)
      .map((message) => {
        const words = message.trim().split(/\{\w+\}/)
        return new RegExp(`^${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`)
      })
    return texts().filter((text) => !known.some((message) => message.test(text)))
  }

  it('are Portuguese in each state, for the owner and a member', async () => {
    await open('pt-BR')
    expect(notPortuguese()).toEqual([])
    await refuse()
    expect(notPortuguese()).toEqual([])
    await act(async () => button(WORDS['pt-BR'].retry)!.click())
    await answer(workspaceSeenBy('owner'))
    expect(notPortuguese()).toEqual([])
    const yearly = [...dialogNow().querySelectorAll('button')].find((b) => b.textContent!.startsWith('Anual'))!
    await act(async () => yearly.click())
    expect(notPortuguese()).toEqual([])
    act(() => root.unmount())
    root = createRoot(container)
    await open('pt-BR')
    await answer(workspaceSeenBy('member'))
    expect(notPortuguese()).toEqual(['Maya Lindqvist'])
  })

  it('are in English what the server says of its plans', async () => {
    await open('en')
    expect(texts()).toEqual(expect.arrayContaining(PLANS.flatMap((p) => [p.name, p.tagline, ...p.features])))
  })

  it('are those of the server for a plan the page does not know', async () => {
    const plan = { id: 'studio', name: 'Studio', tagline: 'For studios.', features: ['Ten seats'] }
    mocks.billingPlans.mockResolvedValue({ enabled: true, plans: [plan], intervals: ['month'] })
    await open('pt-BR')
    expect(texts()).toEqual(expect.arrayContaining(['Studio', 'For studios.', 'Ten seats']))
  })

  it.each([
    { status: 403, says: ptBR.workspace.ownerHoldsBilling },
    { status: 404, says: ptBR.workspace.notFound },
    { status: 409, says: ptBR.home.planAlready },
    { status: 502, says: ptBR.home.checkoutFailed },
  ])('say in Portuguese why the checkout did not open: $status', async ({ status, says }) => {
    mocks.workspaceCheckout.mockRejectedValue(new ApiError(status, '{"error":"no Stripe price configured"}'))
    await open('pt-BR')
    await answer(workspaceSeenBy('owner'))
    await act(async () => button(WORDS['pt-BR'].checkout)!.click())
    expect(texts()).toContain(says)
    expect(notPortuguese()).toEqual([])
  })
})
