import { Libraries } from './pages/Libraries'
import { LibraryPage } from './pages/LibraryPage'
import { startLocalAgent } from './lib/localAgent'
import { startAcpAgents } from './lib/acpAgent'
import { startLocalRepo } from './lib/localRepo'
import { startLocalDrift } from './lib/localDrift'
import { navigate } from './lib/navigate'
import { useEffect, useRef, useState } from 'react'
import { Home } from './pages/Home'
import { Community } from './pages/Community'
import { Settings } from './pages/Settings'
import { CanvasPage } from './pages/CanvasPage'
import { PrototypePage } from './pages/PrototypePage'
import { MotionRenderHarness } from './pages/MotionRenderHarness'
import { AuthPage } from './pages/AuthPage'
import { DesktopHandoff } from './pages/DesktopHandoff'
import { DesktopSignIn } from './pages/DesktopSignIn'
import { DesktopConnect } from './pages/DesktopConnect'
import { DESKTOP_CONNECT_PATH } from '../shared/desktopConnect'
import { DesktopCodexSetup } from './pages/DesktopCodexSetup'
import { CODEX_SETUP_PATH } from './lib/codexConnection'
import { OAuthConsent } from './pages/OAuthConsent'
import { DESKTOP_HANDOFF_PATH, DESKTOP_SIGNIN_PATH } from './lib/desktopAuth'
import { Admin } from './pages/Admin'
import { Automations } from './pages/Automations'
import { AutomationEditor } from './pages/AutomationEditor'
import { Integrations } from './pages/Integrations'
import { Workspace } from './pages/Workspace'
import { NotFoundPage } from './pages/NotFoundPage'
import { isAppPath } from './lib/appPaths'
import { authClient } from './lib/auth'
import { useStore } from './lib/store'
import { setKeptOwner } from './lib/keptComments'
import { setWordsOwner } from './lib/parkedWords'
import { forgetSliderAsks } from './lib/sliderAsks'
import { setName } from './lib/identity'
import { posthog, setSupportWidgetVisible, syncReplayForUser, suspendAnalyticsWhileImpersonating } from './lib/posthog'
import { useMe } from './lib/me'
import { adminApi } from './lib/api'
import { Button } from './components/ui/button'
import { StoreNotice } from './components/StoreNotice'
import { AuthScreen } from './components/ui/screen'
import { DesktopTabs, ShellDragBar } from './components/DesktopTabs'
import { UnderStrip } from './components/ui/app-inset'
import { useIsNarrow } from './hooks/use-mobile'
import { setTabsUser } from './lib/desktop'
import { isDesktopShell } from './lib/shell'
import { SIGNUP_PARAM, parseSignupMethod } from '../shared/firstCanvas'
import { useT } from './lib/i18n'

export { navigate }

/* A provider sign-in that created the account lands here carrying
   ?signup=<method> (shared/firstCanvas.ts); the email form reports its own
   signups at submit. Report it once the person is identified, then take the
   marker off the URL so a reload or a shared link cannot count it twice. */
function reportProviderSignup() {
  const url = new URL(location.href)
  const method = parseSignupMethod(url.searchParams.get(SIGNUP_PARAM))
  if (!url.searchParams.has(SIGNUP_PARAM)) return
  url.searchParams.delete(SIGNUP_PARAM)
  history.replaceState(history.state, '', url)
  if (method) posthog.capture('account_signed_up', { method })
}

export function App() {
  const [route, setRoute] = useState(location.pathname + location.search)
  const path = route.split('?')[0]!
  const { data: session, isPending, error: sessionError } = authClient.useSession()
  /* parked composer drafts belong to the signed-in account. Set during
     render, not in an effect: the composer reads its parked draft from a
     mount effect, which runs before this component's own. A session that
     failed to load is not a sign-out, so it leaves the owner alone. */
  const draftOwnerChanged = !isPending && !sessionError && setWordsOwner(session?.user.id ?? null)
  /* a signed-out guest on a share link asked for the sign-in form */
  const [guestAuth, setGuestAuth] = useState<'signin' | 'signup' | null>(null)
  const signInRequired = useStore((s) => s.signInRequired)
  const me = useMe(session?.user.id)
  const narrow = useIsNarrow()
  const identifiedUserId = useRef<string | null>(null)

  useEffect(() => {
    const onPop = () => setRoute(location.pathname + location.search)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  /* Reaching /admin mid "view as" — usually the Back button, since /admin
     stays in history when impersonation starts — can only mean "return to
     being the admin": the borrowed session has no admin access, so rendering
     the page would show its not-found screen. End the impersonation and
     arrive as the admin instead. */
  const canvasId = path.match(/^\/c\/([^/]+)/)?.[1]
  /* the support chat bubble stays off the editor, where it would cover the
     zoom bar; every other page keeps it */
  useEffect(() => setSupportWidgetVisible(!canvasId), [canvasId])

  const returningToAdmin = !!me?.impersonating && path.startsWith('/admin')
  useEffect(() => {
    if (!returningToAdmin) return
    adminApi
      .stopImpersonating()
      .then(() => location.assign('/admin'))
      .catch(() => location.assign('/'))
  }, [returningToAdmin])

  /* The session is the auth boundary: this covers both successful login and
     restoring an existing session after a page refresh. */
  useEffect(() => {
    const user = session?.user
    if (!user) {
      if (identifiedUserId.current) {
        posthog.reset()
        identifiedUserId.current = null
      }
      return
    }
    /* Wait for /api/me before identifying anyone. Impersonation swaps the
       session cookie, so `user` here is the person being VIEWED — identifying
       them would write an admin's support session into that customer's
       profile and replay timeline. Only /api/me can tell the two apart. */
    if (!me) return
    if (me.impersonating) {
      suspendAnalyticsWhileImpersonating()
      identifiedUserId.current = null
      return
    }

    if (identifiedUserId.current === user.id) return
    if (identifiedUserId.current) posthog.reset()
    posthog.identify(user.id, { email: user.email, name: user.name })
    syncReplayForUser(user.email)
    identifiedUserId.current = user.id
    reportProviderSignup()
  }, [session?.user, me])

  /* the account name is the identity shown on cursors and in the feed */
  useEffect(() => {
    if (session?.user?.name) setName(session.user.name)
  }, [session?.user?.name])

  /* another account's in-memory drafts must not show either */
  useEffect(() => {
    if (!draftOwnerChanged) return
    useStore.setState({ composerDrafts: {} })
    forgetSliderAsks()
  }, [draftOwnerChanged])

  /* what this account wrote and the server does not have leaves from every page. An admin
     who looks as somebody else is not that person: nothing of theirs is kept or sent here */
  const isBorrowed = !!(session?.session as { impersonatedBy?: string | null } | undefined)?.impersonatedBy
  const writer = session && !isBorrowed ? session.user.id : null
  useEffect(() => {
    if (!isPending && !sessionError) setKeptOwner(writer)
  }, [isPending, sessionError, writer])

  /* the desktop tab strip is per-account state: restore this user's tabs,
     and clear the strip the moment the session goes away */
  useEffect(() => {
    if (!isPending) setTabsUser(session?.user?.id ?? null)
  }, [isPending, session?.user?.id])

  const localAgentUser = !isPending && me && !me.impersonating ? session?.user.id : undefined
  useEffect(() => {
    if (localAgentUser) return startLocalAgent(localAgentUser)
  }, [localAgentUser])
  /* the desktop agents over ACP (Devin, Grok), one poller each */
  useEffect(() => {
    if (localAgentUser) return startAcpAgents(localAgentUser)
  }, [localAgentUser])
  /* the local-project poll answers repo_* reads for whoever is signed in;
     it starts with the app and stands down on sign-out */
  useEffect(() => {
    if (localAgentUser) return startLocalRepo()
  }, [localAgentUser])
  /* the drift bridge answers local-URL capture fetches the same way —
     the server can never reach the user's machine itself */
  useEffect(() => {
    if (localAgentUser) return startLocalDrift()
  }, [localAgentUser])

  if (isPending)
    return (
      <>
        <ShellDragBar />
        <AuthScreen />
      </>
    )
  /* the desktop app sent this browser here to begin a provider sign-in on
     its behalf (src/lib/desktopAuth.ts) — signed in or not, the page itself
     decides where to go next */
  if (path === DESKTOP_SIGNIN_PATH)
    return (
      <>
        <ShellDragBar />
        <DesktopSignIn signedIn={!!session} />
      </>
    )

  /* a provider sent the system browser back for a connection the desktop
     app started (shared/desktopConnect.ts) — the app finishes it under its
     own account, so this browser's session does not matter */
  if (path === DESKTOP_CONNECT_PATH)
    return (
      <>
        <ShellDragBar />
        <DesktopConnect />
      </>
    )

  /* /c/<id>/motion-render mounts without a session: the server render
     worker drives it with a scoped read token (server/motionRender.ts)
     that authorizes the two API reads the harness makes — the page is
     public, the data is not */
  const motionRenderPath = path.match(/^\/c\/([^/]+)\/motion-render\/?$/)?.[1]
  if (motionRenderPath)
    return (
      <>
        <ShellDragBar />
        <MotionRenderHarness canvasId={motionRenderPath} key={motionRenderPath} />
      </>
    )

  /* signed out on a canvas link: the canvas itself, read-only, as long as
     the owner shared it by link (server: guestCanvasRole); a private one
     refuses the join and lands on the sign-in form below. The prototype
     player stays behind sign-in. */
  if (!session && canvasId && !path.includes('/proto') && !signInRequired && !guestAuth)
    return (
      <>
        <ShellDragBar />
        <CanvasPage
          canvasId={canvasId}
          key={canvasId}
          guest
          onSignUp={() => setGuestAuth('signup')}
          onSignIn={() => setGuestAuth('signin')}
        />
      </>
    )

  /* signed out: every path of ours lands on the sign-in form. The marketing site is
     a separate service (see server/marketing.ts) that owns `/` for
     visitors; share links (/c/…) and interrupted MCP OAuth redirects keep
     their URL so the deep link / resume logic survives the sign-in. */
  if (!session)
    return (
      <>
        <ShellDragBar />
        {isAppPath(path) ? <AuthPage initialMode={guestAuth ?? undefined} /> : <NotFoundPage />}
      </>
    )

  /* /admin waits for /api/me: before it answers we can't tell an admin from
     a borrowed "view as" session, and rendering Admin in the latter flashes
     its not-found screen. Also blank while the effect above swaps the
     session back and reloads. */
  if (path.startsWith('/admin') && (!me || returningToAdmin)) return <div className="auth-page" />

  /* /c/<id>/proto: the prototype player, full page */
  const prototypeOf = path.match(/^\/c\/([^/]+)\/proto\/?$/)?.[1]
  const page = !isAppPath(path) ? (
    <NotFoundPage />
  ) : prototypeOf ? (
    <PrototypePage canvasId={prototypeOf} key={prototypeOf} />
  ) : canvasId ? (
    <CanvasPage canvasId={canvasId} key={canvasId} />
  ) : path === CODEX_SETUP_PATH ? (
    <DesktopCodexSetup key={route} />
  ) : path === DESKTOP_HANDOFF_PATH ? (
    <DesktopHandoff />
  ) : path === '/oauth/consent' ? (
    <OAuthConsent email={session.user.email} />
  ) : path.startsWith('/admin') ? (
    <Admin />
  ) : path.startsWith('/settings') ? (
    <Settings />
  ) : path.startsWith('/community') ? (
    <Community />
  ) : path.startsWith('/integrations') ? (
    <Integrations />
  ) : path.match(/^\/w\/([^/]+)/) ? (
    <Workspace workspaceId={path.match(/^\/w\/([^/]+)/)![1]!} key={path} />
  ) : path.match(/^\/l\/([^/]+)/) ? (
    <LibraryPage
      libraryId={path.match(/^\/l\/([^/]+)/)![1]!}
      itemId={decodeURIComponent(path.match(/^\/l\/[^/]+\/i\/([^/?]+)/)?.[1] ?? '') || null}
      key={path.match(/^\/l\/([^/]+)/)![1]!}
    />
  ) : path.startsWith('/libraries') ? (
    <Libraries />
  ) : path.match(/^\/automations\/([^/]+)/) ? (
    <AutomationEditor automationId={path.match(/^\/automations\/([^/]+)/)![1]!} key={path} />
  ) : path.startsWith('/automations') ? (
    <Automations />
  ) : (
    <Home />
  )

  /* The banner is not decoration: an impersonated session looks exactly like
     being signed in as that person, and forgetting you are in one is how
     support tools cause incidents. */
  const body = canvasId ? (
    page
  ) : (
    <>
      {page}
      <StoreNotice />
    </>
  )
  return me?.impersonating ? (
    <>
      <ImpersonationBanner name={session.user.name} />
      {/* --app-inset is the contract with fixed-position screens: the canvas
          workspace is `fixed inset-0` and ignores this padding, so it offsets
          itself by the same variable instead of hardcoding the banner height */}
      <UnderStrip height={narrow ? 56 : 40}>{body}</UnderStrip>
    </>
  ) : isDesktopShell() ? (
    /* the desktop shell's tab strip uses the same --app-inset contract as
       the banner: fixed screens (the canvas workspace) offset themselves */
    <>
      <DesktopTabs path={path} />
      <UnderStrip height={40}>{body}</UnderStrip>
    </>
  ) : (
    body
  )
}
import { AlertIcon } from './components/ui/icons'

function ImpersonationBanner({ name }: { name: string }) {
  const t = useT()
  const [leaving, setLeaving] = useState(false)
  /* a calm bar, but never one to miss: a warning in ink with its glyph and
     the person's name, over every page */
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-[900] flex min-h-14 items-center justify-between gap-2 border-b border-line px-3 py-[7px] text-label text-ink over-fill-2 sm:h-10 sm:min-h-0 sm:justify-center sm:gap-4 sm:text-body"
    >
      <span className="flex items-center gap-2">
        <AlertIcon size="rail" className="flex-none" />
        <span>
          {t('auth.viewingAsBefore')} <span className="font-medium">{name}</span> {t('auth.viewingAsAfter')}
        </span>
      </span>
      <Button
        size="sm"
        disabled={leaving}
        onClick={() => {
          setLeaving(true)
          /* the cookie swaps back to the admin's own session; reload rather
             than reconcile every piece of per-user state in memory */
          adminApi
            .stopImpersonating()
            .then(() => location.assign('/admin'))
            .catch(() => location.assign('/'))
        }}
      >
        {leaving ? t('auth.leaving') : t('auth.stopViewing')}
      </Button>
    </div>
  )
}
