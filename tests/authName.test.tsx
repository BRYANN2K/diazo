// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const refused = () => Promise.resolve({ error: { message: 'Not today' } })
const auth = {
  signUp: { email: vi.fn(refused) },
  signIn: { email: vi.fn(refused), social: vi.fn(refused) },
  requestPasswordReset: vi.fn(() => Promise.resolve({})),
  resetPassword: vi.fn(refused),
}
vi.mock('../src/lib/auth', () => ({ authClient: auth }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { AuthPage } = await import('../src/pages/AuthPage')
const { setLocale } = await import('../src/lib/i18n/locale')

const ASK = 'Enter the name that people will see.'
const EMAIL = 'newcomer@example.test'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ google: true, exists: true })))
  setLocale('en')
  history.replaceState(null, '', '/')
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

const open = (initialMode?: 'signin' | 'signup') => act(async () => root.render(<AuthPage initialMode={initialMode} />))
const field = (autocomplete: string) => container.querySelector<HTMLInputElement>(`[autocomplete="${autocomplete}"]`)!
const lines = () => [...container.querySelectorAll('[data-slot="field-error"]')].map((el) => el.textContent).join('')

function fill(autocomplete: string, value: string) {
  const input = field(autocomplete)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function press(label: string) {
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label)!
  await act(async () => button.click())
}

describe('the name at sign-up', () => {
  it.each([
    ['empty', ''],
    ['made of spaces', '   '],
  ])('is asked for when it is %s, and nothing is sent', async (_what, name) => {
    await open('signup')
    fill('name', name)
    fill('email', EMAIL)
    fill('new-password', 'password12345')
    await press('Sign up')

    expect(auth.signUp.email).not.toHaveBeenCalled()
    expect(lines()).toBe(ASK)
    const input = field('name')
    expect(document.activeElement).toBe(input)
    expect(input.required).toBe(true)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe(ASK)

    fill('name', `${name} `)
    expect(lines()).toBe(ASK)
    fill('name', `${name}N`)
    expect(lines()).toBe('')
    expect(input.hasAttribute('aria-invalid')).toBe(false)

    fill('name', ' New Person ')
    await press('Sign up')
    expect(auth.signUp.email).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: 'New Person', email: EMAIL }),
    )
  })

  it('is asked for in Portuguese', async () => {
    setLocale('pt-BR')
    await open('signup')
    await press('Criar conta')
    expect(lines()).toBe('Digite o nome que as pessoas vão ver.')
  })

  it('leaves no line behind when one goes to sign-in and back', async () => {
    await open('signup')
    await press('Sign up')
    expect(lines()).toBe(ASK)
    await press('Sign in')
    expect(lines()).toBe('')
    await press('Create an account')
    expect(field('name')).toBeTruthy()
    expect(lines()).toBe('')
  })

  it('is not asked for by Google', async () => {
    await open('signup')
    await press('Sign up with Google')
    expect(auth.signIn.social).toHaveBeenCalledOnce()
    expect(lines()).toBe('')
  })
})

describe('the modes without a name', () => {
  it('sign in and send a reset link', async () => {
    await open()
    expect(field('name')).toBeNull()
    fill('email', EMAIL)
    fill('current-password', 'password12345')
    await press('Sign in')
    expect(auth.signIn.email).toHaveBeenCalledExactlyOnceWith({ email: EMAIL, password: 'password12345' })
    await press('Forgot?')
    await press('Send reset link')
    expect(auth.requestPasswordReset).toHaveBeenCalledOnce()
  })

  it('set a new password', async () => {
    history.replaceState(null, '', '/auth/reset?token=abc')
    await open()
    expect(field('name')).toBeNull()
    fill('new-password', 'password12345')
    await press('Set new password')
    expect(auth.resetPassword).toHaveBeenCalledExactlyOnceWith({ newPassword: 'password12345', token: 'abc' })
  })
})
