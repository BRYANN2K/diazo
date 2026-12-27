// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLANS } from '../shared/billing'
import type { WorkspaceDetail, WorkspaceRole } from '../shared/types'
import { setLocale, type Locale } from '../src/lib/i18n'

/* The window of the plans opens before its workspace is there, and until then
   nobody knows who looks at it. The receipts go to who pays: the owner alone
   reads where. The way to ask for more is everybody's. */

const ME = 'sam@fieldnote.example'

const mocks = vi.hoisted(() => ({ billingPlans: vi.fn(), getWorkspace: vi.fn() }))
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

const WORDS: Record<Locale, { more: string; receipts: string; ask: string; checkout: string }> = {
  en: {
    more: 'Need invoicing, SSO or a bigger team? Talk to us.',
    receipts: `Receipts go to ${ME}.`,
    ask: 'Ask Maya Lindqvist to choose a plan',
    checkout: 'Continue to checkout',
  },
  'pt-BR': {
    more: 'Precisa de faturamento, SSO ou uma equipe maior? Fale com a gente.',
    receipts: `Os recibos vão para ${ME}.`,
    ask: 'Peça a Maya Lindqvist para escolher um plano',
    checkout: 'Continuar para o checkout',
  },
}

let container: HTMLDivElement
let root: Root
let answer: (workspace: WorkspaceDetail) => Promise<void>
let refuse: () => Promise<void>

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.billingPlans.mockResolvedValue({ enabled: true, plans: PLANS, intervals: ['month', 'year'] })
  mocks.getWorkspace.mockReturnValue(
    new Promise<WorkspaceDetail>((resolve, reject) => {
      answer = (workspace) => act(async () => resolve(workspace))
      refuse = () => act(async () => reject(new Error('no answer')))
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
  vi.restoreAllMocks()
})

async function open(locale: Locale) {
  setLocale(locale)
  await act(async () => root.render(<UpgradeModal workspaceId="w1" onClose={() => {}} />))
}

/** What the window says, and what one can do in it. */
function seen(locale: Locale) {
  const dialog = document.querySelector('[role="dialog"]')!
  const text = dialog.textContent!.replace(/\s+/g, ' ')
  const words = WORDS[locale]
  const checkout = [...dialog.querySelectorAll('button')].find((b) => b.textContent === words.checkout)
  return {
    address: text.includes(ME),
    receipts: text.includes(words.receipts),
    ask: text.includes(words.ask),
    more: text.includes(words.more),
    checkout: checkout ? (checkout.disabled ? 'waits' : 'ready') : 'none',
  }
}

const NOBODY_YET = { address: false, receipts: false, ask: false, more: true, checkout: 'waits' }

describe.each(['en', 'pt-BR'] as const)('the window of the plans, in %s', (locale) => {
  it('says nothing of the owner or of a member while the workspace loads', async () => {
    await open(locale)
    expect(seen(locale)).toEqual(NOBODY_YET)
  })

  it('tells the owner where the receipts go', async () => {
    await open(locale)
    await answer(workspaceSeenBy('owner'))
    expect(seen(locale)).toEqual({ address: true, receipts: true, ask: false, more: true, checkout: 'ready' })
  })

  it.each(['member', 'admin'] as const)(
    'sends a person who is %s to the owner, with no word of a receipt',
    async (role) => {
      await open(locale)
      await answer(workspaceSeenBy(role))
      expect(seen(locale)).toEqual({ address: false, receipts: false, ask: true, more: true, checkout: 'none' })
    },
  )
})

it('shows no address when the workspace never comes', async () => {
  await open('en')
  await refuse()
  expect(seen('en')).toEqual(NOBODY_YET)
})
