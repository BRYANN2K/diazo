import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import type { CanvasMeta, WorkspaceSummary } from '../../shared/types'
import { api } from '../lib/api'
import { authClient } from '../lib/auth'
import { navigate } from '../lib/navigate'
import { useRailDrawer } from '../lib/railDrawer'
import { timeAgo } from '../lib/time'
import { openCanvasTab } from '../lib/desktop'
import { useT } from '../lib/i18n'
import { MOD_KEY } from '../lib/keys'
import { Logo } from './Logo'
import { AccountMenu } from './DashShell'
import { CanvasSearchModal } from './CanvasSearchModal'
import { ConnectModal } from './ConnectModal'
import { Avatar } from './ui/avatar'
import { DashNavItem, DashSectionLabel, DashSidebar, DashSidebarBrand } from './ui/dash'
import { IconButton } from './ui/icon-button'
import { Sheet, SheetContent, SheetTitle } from './ui/sheet'
import { Tooltip } from './ui/tooltip'
import { DropdownMenuCaption, DropdownMenuItem, DropdownMenuSeparator } from './ui/dropdown-menu'
import {
  BlocksIcon,
  CirclePlusIcon,
  CompassIcon,
  CreditCardIcon,
  GearIcon,
  GridIcon,
  HomeIcon,
  LibraryIcon,
  SettingsIcon,
  SearchIcon,
  TextIcon,
  UsersIcon,
  ZapIcon,
} from './ui/icons'
import { RowMark } from './ui/row-mark'

/**
 * The signed-in shell's rail, as Abyss draws it (03 · Home): a 64px column of
 * glyphs on the ground with no edge. The Diazo mark goes home; then Home,
 * search (⌘K), Shared with me, Libraries, Automations and Community; Settings
 * and the account face sit at the bottom. Every dashboard page mounts the same
 * one, so the chrome cannot drift between Home, Libraries, Automations,
 * Integrations, Community and Workspace.
 *
 * What the old labelled rail listed and this one has no glyph for lives one
 * step away: the workspaces and their panes in Home's workspace switcher
 * (WorkspaceSwitcher), Integrations, the recent agents and "Connect an agent"
 * in the account menu. On the Workspace page the workspace's own panes join
 * the rail as a group of glyphs, so the page keeps its navigation.
 *
 * It owns the search palette, the connect-an-agent modal and the phone menu.
 * A page that needs its own group passes it as children (DashNavItem rows):
 * glyphs here, labelled rows in the phone menu.
 *
 * Below md the rail is a menu: a drawer of labelled rows over the page, opened
 * from the header's brand row (DashBrand); any row that leads somewhere closes it.
 */

/** which glyph is lit: a home scope, a workspace, or one of the other pages */
export type RailActive =
  | 'all'
  | 'mine'
  | 'shared'
  | 'automations'
  | 'integrations'
  | 'community'
  | 'libraries'
  | 'settings'
  | `ws:${string}`
  | null

/** the Workspace page's panes, in the order the rail lists them */
export type WorkspacePane = 'members' | 'fonts' | 'billing' | 'general'

const WORKSPACE_PANES: readonly WorkspacePane[] = ['members', 'fonts', 'billing', 'general']

/** the panes a workspace role may open: billing and settings are for its owner and admins */
export function workspacePanesFor(role: WorkspaceSummary['role'] | undefined): WorkspacePane[] {
  return WORKSPACE_PANES.filter((p) => role !== 'member' || p === 'members' || p === 'fonts')
}

/** an agent that worked this recently is treated as still at the desk */
export const LIVE_WINDOW = 5 * 60 * 1000

type RailLists = { canvases: CanvasMeta[]; workspaces: WorkspaceSummary[] }

/* the lists the last rail showed: moving between pages remounts the rail, and
   starting from these instead of empty keeps the search palette and the agents
   from blinking out until the next fetch answers */
let lastLists: RailLists | null = null

/** the agents that worked on these canvases, most recent first */
export function recentAgents(list: readonly CanvasMeta[], max = 5) {
  const map = new Map<string, { name: string; lastAt: number; canvases: number }>()
  for (const c of list) {
    for (const a of c.agents ?? []) {
      const e = map.get(a.name)
      if (e) {
        e.canvases += 1
        e.lastAt = Math.max(e.lastAt, a.lastAt ?? 0)
      } else map.set(a.name, { name: a.name, lastAt: a.lastAt ?? 0, canvases: 1 })
    }
  }
  return [...map.values()].sort((x, y) => y.lastAt - x.lastAt).slice(0, max)
}

export function AppRail({
  active,
  canvases,
  workspaces,
  onScope,
  workspacePane,
  onWorkspacePane,
  searchShortcut = true,
  children,
}: {
  active: RailActive
  /** the lists the rail reads agents and the search palette from: fetched here when a page passes none
   *  (undefined); null while the page is still loading its own, which shows the last lists drawn */
  canvases?: CanvasMeta[] | null
  workspaces?: WorkspaceSummary[] | null
  /** Home filters in place; any other page goes home with the scope in the URL */
  onScope?: (scope: 'all' | 'shared') => void
  /** the pane the Workspace page shows; unset elsewhere */
  workspacePane?: WorkspacePane
  /** the Workspace page switches panes in place; with it, the workspace's panes join the rail */
  onWorkspacePane?: (pane: WorkspacePane) => void
  /** off on a page whose own search owns ⌘K (the community gallery) */
  searchShortcut?: boolean
  children?: ReactNode
}) {
  const t = useT()
  const [own, setOwn] = useState<RailLists | null>(() => lastLists)
  const needsOwn = canvases === undefined || workspaces === undefined
  useEffect(() => {
    if (!needsOwn) return
    Promise.all([api.listCanvases(), api.listWorkspaces()])
      .then(([c, w]) => setOwn({ canvases: c, workspaces: w.workspaces }))
      .catch(console.error)
  }, [needsOwn])
  const list = useMemo(() => canvases ?? own?.canvases ?? [], [canvases, own])
  const spaces = useMemo(() => workspaces ?? own?.workspaces ?? [], [workspaces, own])
  /* only real lists are kept: a page still loading passes null, never an empty stand-in */
  useEffect(() => {
    if ((canvases ?? own?.canvases) && (workspaces ?? own?.workspaces))
      lastLists = { canvases: list, workspaces: spaces }
  }, [canvases, workspaces, own, list, spaces])

  const drawer = useRailDrawer((s) => s.open)
  const setDrawer = useRailDrawer((s) => s.setOpen)
  const setMounted = useRailDrawer((s) => s.setMounted)
  /* tells DashHeader a rail is here to open; before paint, so the phone's
     brand row does not pop in a frame after the rest of the header */
  useLayoutEffect(() => {
    setMounted(true)
    return () => setMounted(false)
  }, [setMounted])
  /* widening past md hides the drawer panel but not its backdrop, so the
     drawer closes the moment the desktop rail takes over */
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 56.25rem)')
    function onChange(e: MediaQueryListEvent) {
      if (e.matches) setDrawer(false)
    }
    desktop.addEventListener('change', onChange)
    return () => desktop.removeEventListener('change', onChange)
  }, [setDrawer])
  const [searching, setSearching] = useState(false)
  const [connecting, setConnecting] = useState(false)
  /* a clock the render can read: an agent that just worked shows as live */
  const [now, setNow] = useState(0)
  useEffect(() => {
    const start = window.setTimeout(() => setNow(Date.now()), 0)
    const tick = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => {
      window.clearTimeout(start)
      window.clearInterval(tick)
    }
  }, [])

  /* ⌘K opens the search palette from anywhere in the shell */
  useEffect(() => {
    if (!searchShortcut) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setSearching(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [searchShortcut])

  /* every row that leads somewhere also puts the phone menu away */
  function go(path: string) {
    setDrawer(false)
    navigate(path)
  }

  function scope(next: 'all' | 'shared') {
    setDrawer(false)
    if (onScope) onScope(next)
    else navigate(next === 'all' ? '/' : `/?scope=${next}`)
  }

  function openPane(workspaceId: string, pane: WorkspacePane) {
    setDrawer(false)
    if (onWorkspacePane) onWorkspacePane(pane)
    else navigate(`/w/${workspaceId}?pane=${pane}`)
  }

  function openSearch() {
    setDrawer(false)
    setSearching(true)
  }

  function connect() {
    setDrawer(false)
    setConnecting(true)
  }

  function openCanvas(c: CanvasMeta) {
    if (!openCanvasTab(c.id, c.name)) navigate(`/c/${c.id}`)
  }

  const agents = useMemo(() => recentAgents(list), [list])

  /* the workspace whose panes join the rail: only on the Workspace page */
  const paneSpace =
    onWorkspacePane && active?.startsWith('ws:') ? spaces.find((w) => `ws:${w.id}` === active) : undefined

  const paneRows = {
    members: { label: t('rail.workspacePeople'), icon: <UsersIcon size={19} /> },
    fonts: { label: t('rail.workspaceFonts'), icon: <TextIcon size={19} /> },
    billing: { label: t('rail.workspaceBilling'), icon: <CreditCardIcon size={19} /> },
    general: { label: t('rail.workspaceSettings'), icon: <GearIcon size={19} /> },
  } satisfies Record<WorkspacePane, { label: string; icon: ReactNode }>

  /* the destinations, in the order both the rail and the phone menu list them */
  const home = active === 'all' || active === 'mine' || (!!active?.startsWith('ws:') && !paneSpace)
  const destinations: { key: string; label: string; icon: ReactNode; on: boolean; run: () => void }[] = [
    { key: 'home', label: t('rail.home'), icon: <HomeIcon size={19} />, on: home, run: () => scope('all') },
    {
      key: 'search',
      label: t('rail.searchCanvasesShortcut', { mod: MOD_KEY }),
      icon: <SearchIcon size={19} />,
      on: false,
      run: openSearch,
    },
    {
      key: 'shared',
      label: t('rail.sharedWithMe'),
      icon: <UsersIcon size={19} />,
      on: active === 'shared',
      run: () => scope('shared'),
    },
    {
      key: 'libraries',
      label: t('rail.libraries'),
      icon: <LibraryIcon size={19} />,
      on: active === 'libraries',
      run: () => go('/libraries'),
    },
    {
      key: 'automations',
      label: t('rail.automations'),
      icon: <ZapIcon size={19} />,
      on: active === 'automations',
      run: () => go('/automations'),
    },
    {
      key: 'community',
      label: t('rail.community'),
      icon: <CompassIcon size={19} />,
      on: active === 'community',
      run: () => go('/community'),
    },
  ]

  /* the account menu's own rows: what the old rail listed with no glyph here */
  const accountRows = (
    <>
      <DropdownMenuItem onSelect={() => go('/integrations')}>
        <BlocksIcon size="rail" /> {t('rail.integrations')}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuCaption>{t('rail.agents')}</DropdownMenuCaption>
      {agents.map((a) => (
        <DashNavItem
          key={a.name}
          as="div"
          density="rail"
          className="h-[30px] px-2.5"
          title={t('rail.agentCanvases', { count: a.canvases })}
          icon={<Avatar name={a.name} who="agent" size={18} className="shadow-none" />}
          trailing={
            a.lastAt > 0 && now - a.lastAt < LIVE_WINDOW ? (
              <span title={t('rail.workingNow')} className="flex items-center">
                <RowMark who="agent" />
                <span className="sr-only">{t('rail.workingNow')}</span>
              </span>
            ) : (
              <span className="text-caption text-ink-3">{a.lastAt > 0 ? timeAgo(a.lastAt) : ''}</span>
            )
          }
        >
          {a.name}
        </DashNavItem>
      ))}
      <DropdownMenuItem onSelect={connect}>
        <CirclePlusIcon size="rail" /> {t('rail.connectAgent')}
      </DropdownMenuItem>
    </>
  )

  const modals = (
    <>
      {connecting && <ConnectModal onClose={() => setConnecting(false)} />}
      {searching && (
        <CanvasSearchModal
          canvases={list}
          onClose={() => setSearching(false)}
          onOpen={(c) => {
            setSearching(false)
            openCanvas(c)
          }}
        />
      )}
    </>
  )

  return (
    <>
      <DashSidebar variant="slim" data-icon-motion aria-label={t('rail.navigation')}>
        <Tooltip label={t('ui.doopHome')} side="right">
          <IconButton
            aria-label={t('ui.doopHome')}
            title=""
            className="mb-3 size-10 rounded-control md:size-10 hover:bg-transparent"
            onClick={() => go('/')}
          >
            <Logo size={24} />
          </IconButton>
        </Tooltip>
        <nav className="flex flex-col items-center gap-1.5">
          {destinations.map((d) => (
            <RailButton key={d.key} label={d.label} on={d.on} onClick={d.run}>
              {d.icon}
            </RailButton>
          ))}
        </nav>
        {paneSpace ? (
          <div role="group" aria-label={paneSpace.name} className="flex flex-col items-center gap-1.5">
            <RailRule />
            <RailButton
              label={`${paneSpace.name}: ${t('rail.workspaceCanvases')}`}
              on={false}
              onClick={() => (onScope ? onScope('all') : navigate(`/?scope=ws:${paneSpace.id}`))}
            >
              <GridIcon size={19} />
            </RailButton>
            {workspacePanesFor(paneSpace.role).map((p) => (
              <RailButton
                key={p}
                label={`${paneSpace.name}: ${paneRows[p].label}`}
                on={workspacePane === p}
                onClick={() => openPane(paneSpace.id, p)}
              >
                {paneRows[p].icon}
              </RailButton>
            ))}
          </div>
        ) : null}
        {children ? (
          <>
            <RailRule />
            {/* the page's own group, as glyphs: labels stay for screen readers */}
            <div data-rail="narrow" className="flex w-full flex-col items-center gap-0.5">
              {children}
            </div>
          </>
        ) : null}
        <div className="mt-auto flex flex-col items-center gap-1.5 pt-4">
          <RailButton label={t('shell.settings')} on={active === 'settings'} onClick={() => go('/settings')}>
            <SettingsIcon size={19} />
          </RailButton>
          <div className="mt-1.5">
            <AccountMenu face side="right" align="end">
              {accountRows}
            </AccountMenu>
          </div>
        </div>
      </DashSidebar>
      {/* on a phone the rail is a menu over the page, opened from the header */}
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="glass-strong w-[280px] max-w-[85vw] gap-0 overflow-y-auto px-3 pb-3 pt-3.5 text-ink md:hidden"
        >
          <SheetTitle className="sr-only">{t('rail.navigation')}</SheetTitle>
          <div className="flex min-h-full flex-col">
            <DashSidebarBrand onHome={() => go('/')} />
            <nav className="flex flex-col gap-0.5">
              {destinations.map((d) => (
                <DashNavItem key={d.key} density="rail" icon={d.icon} active={d.on} onClick={d.run}>
                  {d.key === 'search' ? t('rail.searchCanvases') : d.label}
                </DashNavItem>
              ))}
              <DashNavItem
                density="rail"
                icon={<BlocksIcon size={19} />}
                active={active === 'integrations'}
                onClick={() => go('/integrations')}
              >
                {t('rail.integrations')}
              </DashNavItem>
              <DashNavItem
                density="rail"
                icon={<SettingsIcon size={19} />}
                active={active === 'settings'}
                onClick={() => go('/settings')}
              >
                {t('shell.settings')}
              </DashNavItem>
            </nav>
            {paneSpace ? (
              <>
                <DashSectionLabel density="rail">{paneSpace.name}</DashSectionLabel>
                <nav className="flex flex-col gap-0.5">
                  {workspacePanesFor(paneSpace.role).map((p) => (
                    <DashNavItem
                      key={p}
                      density="rail"
                      icon={paneRows[p].icon}
                      active={workspacePane === p}
                      onClick={() => openPane(paneSpace.id, p)}
                    >
                      {paneRows[p].label}
                    </DashNavItem>
                  ))}
                </nav>
              </>
            ) : null}
            {/* a page's own group keeps the menu's contract: a pick puts it away */}
            <div
              className="contents"
              onClick={(e) => {
                if (e.target instanceof Element && e.target.closest('button, a')) setDrawer(false)
              }}
            >
              {children}
            </div>
            <div className="mt-auto flex items-center gap-2.5 px-1 pt-4">
              <AccountMenu face side="top" align="start">
                {accountRows}
              </AccountMenu>
              <AccountName />
            </div>
          </div>
        </SheetContent>
      </Sheet>
      {modals}
    </>
  )
}

/** the DashLayout column spec that lets the rail set its own width */
export const railLayout = 'md:grid-cols-[auto_1fr]'

/** One glyph of the rail: a quiet 40px tile, its label in a tooltip to the right. */
function RailButton({
  label,
  on,
  onClick,
  children,
}: {
  label: string
  on: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip label={label} side="right">
      <IconButton
        aria-label={label}
        title=""
        on={on}
        aria-current={on ? 'page' : undefined}
        className="size-10 rounded-control md:size-10 data-[on]:shadow-none"
        onClick={onClick}
      >
        {children}
      </IconButton>
    </Tooltip>
  )
}

function RailRule() {
  return <div aria-hidden className="my-1.5 h-px w-6 bg-line" />
}

function AccountName() {
  const { data: session } = authClient.useSession()
  return <span className="truncate text-body text-ink-2">{session?.user.name}</span>
}
