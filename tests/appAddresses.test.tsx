// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DESKTOP_CONNECT_PATH } from '../shared/desktopConnect'
import { firstCanvasPathAfterSignup } from '../shared/firstCanvas'
import { CODEX_SETUP_PATH, codexDesktopLink, codexSetupTarget } from '../src/lib/codexConnection'
import { desktopHandoffURL, desktopSignInURL } from '../src/lib/desktopAuth'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* Every address of ours, and the page it reaches: the links the app, the
   server, its emails, the desktop app, the iPhone app and the command line
   make. The pages are stand-ins that say their name and the query they were
   opened with; which one App picks is the subject. An address missing from
   src/lib/appPaths.ts sends somebody to "nothing here" by our own link. */

const app = vi.hoisted(() => ({ signedIn: false, capture: vi.fn() }))
const page = vi.hoisted(() => (name: string) => {
  const Page = () => (
    <div data-page={name} data-query={location.search}>
      {name}
    </div>
  )
  return { [name]: Page }
})
const SESSION = vi.hoisted(() => ({ user: { id: 'u1', name: 'Maya', email: 'maya@test.dev' } }))
const ME = vi.hoisted(() => ({ admin: true, impersonating: false }))

vi.mock('../src/lib/auth', () => ({
  authClient: { useSession: () => ({ data: app.signedIn ? SESSION : null, isPending: false, error: null }) },
}))
vi.mock('../src/lib/me', () => ({ useMe: (id?: string) => (id ? ME : null) }))
vi.mock('../src/lib/posthog', () => ({
  posthog: { capture: app.capture, identify: vi.fn(), reset: vi.fn() },
  setSupportWidgetVisible: vi.fn(),
  syncReplayForUser: vi.fn(),
  suspendAnalyticsWhileImpersonating: vi.fn(),
}))
vi.mock('../src/lib/localAgent', () => ({ startLocalAgent: () => undefined }))
vi.mock('../src/lib/acpAgent', () => ({ startAcpAgents: () => undefined }))
vi.mock('../src/lib/localRepo', () => ({ startLocalRepo: () => undefined }))
vi.mock('../src/lib/localDrift', () => ({ startLocalDrift: () => undefined }))
vi.mock('../src/pages/Home', () => page('Home'))
vi.mock('../src/pages/AuthPage', () => page('AuthPage'))
vi.mock('../src/pages/Community', () => page('Community'))
vi.mock('../src/pages/Settings', () => page('Settings'))
vi.mock('../src/pages/CanvasPage', () => page('CanvasPage'))
vi.mock('../src/pages/PrototypePage', () => page('PrototypePage'))
vi.mock('../src/pages/MotionRenderHarness', () => page('MotionRenderHarness'))
vi.mock('../src/pages/DesktopHandoff', () => page('DesktopHandoff'))
vi.mock('../src/pages/DesktopSignIn', () => page('DesktopSignIn'))
vi.mock('../src/pages/DesktopConnect', () => page('DesktopConnect'))
vi.mock('../src/pages/DesktopCodexSetup', () => page('DesktopCodexSetup'))
vi.mock('../src/pages/OAuthConsent', () => page('OAuthConsent'))
vi.mock('../src/pages/Admin', () => page('Admin'))
vi.mock('../src/pages/Automations', () => page('Automations'))
vi.mock('../src/pages/AutomationEditor', () => page('AutomationEditor'))
vi.mock('../src/pages/Integrations', () => page('Integrations'))
vi.mock('../src/pages/Workspace', () => page('Workspace'))
vi.mock('../src/pages/Libraries', () => page('Libraries'))
vi.mock('../src/pages/LibraryPage', () => page('LibraryPage'))

const { App } = await import('../src/App')
const { setLocale } = await import('../src/lib/i18n')

const shell = globalThis as { __DOOP_DESKTOP__?: string }
let root: Root
let host: HTMLDivElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  app.capture.mockReset()
  delete shell.__DOOP_DESKTOP__
  setLocale('en')
})

async function open(address: string, signedIn: boolean) {
  app.signedIn = signedIn
  history.replaceState(null, '', address)
  root = createRoot(host)
  await act(async () => root.render(<App />))
}
/** The page that answered, with the query it found in the address. */
const answered = () => {
  const el = host.querySelector<HTMLElement>('[data-page]')
  return el && [el.dataset.page, el.dataset.query]
}
const nothingHere = () => host.querySelector('[data-slot="page-state-screen"]')

const signIn = { provider: 'google', challenge: '0'.repeat(32), callbackURL: '/', newUserCallbackURL: '/' } as const
const codexLink = codexDesktopLink('https://diazo.test', 'c1')
const local = (url: string) => url.replace('https://diazo.test', '')

/* address, page signed in, page signed out; the sign-in form unless said */
const ADDRESSES: [string, string, string?][] = [
  /* no page of their own */
  ['/', 'Home'],
  ['/index.html', 'Home'], // the file itself, asked for by its name
  ['/auth', 'Home'], // the desktop and iPhone apps open here
  ['/auth/', 'Home'],
  ['/auth?error=desktop_handoff', 'Home'],
  ['/auth/reset', 'Home'],
  ['/auth/reset?token=t1', 'Home'], // the password email
  ['/auth/reset?error=INVALID_TOKEN', 'Home'],
  ['/?redirect_to=%2Fapi%2Fwelcome%3Fconnect%3D1', 'Home'], // server/index.ts, signed out
  ['/?client_id=x&response_type=code&redirect_uri=http%3A%2F%2Flocalhost', 'Home'], // the login page of MCP OAuth
  ['/?signup=google', 'Home'], // server/index.ts, an account with no canvas
  ['/?connect=1&signup=email', 'Home'],
  ['/?scope=ws:w1', 'Home'],
  ['/oauth/consent?client_id=x&consent_code=y', 'OAuthConsent'],
  /* the desktop app */
  [local(desktopSignInURL('https://diazo.test', signIn)), 'DesktopSignIn', 'DesktopSignIn'],
  [desktopHandoffURL(signIn.challenge, '/'), 'DesktopHandoff'],
  [`${DESKTOP_CONNECT_PATH}?provider=linear&code=x`, 'DesktopConnect', 'DesktopConnect'],
  [codexSetupTarget(codexLink)!, 'DesktopCodexSetup'],
  [CODEX_SETUP_PATH, 'DesktopCodexSetup'],
  ['/settings?pane=general&server=choose', 'Settings'],
  /* canvases: the emails, the agents, the command line, the iPhone app */
  ['/c/c1', 'CanvasPage', 'CanvasPage'],
  ['/c/c1?frame=f1&comment=k1', 'CanvasPage', 'CanvasPage'],
  ['/c/c1?signup=google', 'CanvasPage', 'CanvasPage'],
  ['/c/c1?ghInstall=pass', 'CanvasPage', 'CanvasPage'],
  ['/c/c1/proto', 'PrototypePage'],
  ['/c/c1/proto?frame=f1', 'PrototypePage'],
  ['/c/c1/motion-render?page=p1&start=0', 'MotionRenderHarness', 'MotionRenderHarness'],
  /* the rest of the app */
  ['/admin', 'Admin'],
  ['/settings', 'Settings'],
  ['/settings/', 'Settings'],
  ['/settings?pane=agent', 'Settings'],
  ['/community', 'Community'],
  ['/integrations', 'Integrations'],
  ['/integrations?linear=connected', 'Integrations'],
  ['/libraries', 'Libraries'],
  ['/l/l1', 'LibraryPage'],
  ['/l/l1/i/item%201?variant=v', 'LibraryPage'],
  ['/automations', 'Automations'],
  ['/automations/a1', 'AutomationEditor'],
  ['/w/w1', 'Workspace'],
  ['/w/w1?checkout=success&session_id=s1', 'Workspace'],
]

describe('an address of ours', () => {
  for (const [address, signedIn, signedOut = 'AuthPage'] of ADDRESSES) {
    const query = address.includes('?') ? address.slice(address.indexOf('?')) : ''
    it(`${address} reaches its page`, async () => {
      await open(address, false)
      expect(answered()).toEqual([signedOut, query])
      await act(async () => root.unmount())
      await open(address, true)
      expect(answered()).toEqual([signedIn, query])
      expect(nothingHere()).toBeNull()
    })
  }

  it('a new account that lands on Home is still reported, once', async () => {
    expect(firstCanvasPathAfterSignup('google')).toBe('/api/welcome?signup=google')
    await open('/?signup=google', true)
    expect(app.capture.mock.calls).toEqual([['account_signed_up', { method: 'google' }]])
    expect(location.search).toBe('')
  })
})

/* what looks like one of ours is not; /privacy and /terms are the iPhone
   app's links to pages that nobody wrote */
const UNKNOWN = [
  '/nothing-here',
  '/docs',
  '/privacy',
  '/terms',
  '/auth/nothing',
  '/settingsx',
  '/c',
  '/c/',
  '/w/',
  '/l/',
]

describe('an address nobody knows', () => {
  for (const address of UNKNOWN)
    for (const signedIn of [true, false])
      it(`${address} says so, signed ${signedIn ? 'in' : 'out'}`, async () => {
        await open(address, signedIn)
        expect(answered()).toBeNull()
        expect(nothingHere()?.querySelector('h1')?.textContent).toBe('There is nothing here')
      })

  for (const [signedIn, back] of [
    [true, 'Home'],
    [false, 'AuthPage'],
  ] as const)
    it(`has one button, which leads to ${back}`, async () => {
      await open('/nothing-here?a=1', signedIn)
      const buttons = nothingHere()!.querySelectorAll('button')
      expect([...buttons].map((b) => b.textContent)).toEqual(['Back to your canvases'])
      await act(async () => buttons[0]!.click())
      expect(location.pathname + location.search).toBe('/')
      expect(answered()).toEqual([back, ''])
    })

  it('says it in Portuguese', async () => {
    setLocale('pt-BR')
    await open('/nothing-here', false)
    const said = nothingHere()!
    expect(said.querySelector('h1')?.textContent).toBe('Não há nada aqui')
    expect(said.querySelector('p')?.textContent).toBe(
      'Nenhuma página tem este endereço. O link pode estar errado, ou a página pode não existir mais.',
    )
    expect(said.querySelector('button')?.textContent).toBe('Voltar para seus canvases')
  })

  it('keeps the tabs of the desktop app, with none of them open', async () => {
    shell.__DOOP_DESKTOP__ = '1.0.0'
    localStorage.setItem('doop-open-tabs:u1', JSON.stringify([{ id: 'c1', name: 'Landing page' }]))
    await open('/nothing-here', true)
    expect(nothingHere()).not.toBeNull()
    const tabs = [...host.querySelectorAll('[role="tab"]')]
    expect(tabs.map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([['Landing page', 'false']])
  })
})
