import { useEffect, useState } from 'react'
import {
  adminApi,
  type AdminAgentFeedback,
  type AdminAgentFeedbackPage,
  type AdminCanvas,
  type AdminStats,
  type AdminUser,
} from '../lib/api'
import { navigate } from '../App'
import { timeAgo } from '../lib/time'
import { AppRail, railLayout } from '../components/AppRail'
import { SignInSettings } from '../components/SignInSettings'
import { Button } from '../components/ui/button'
import { Pressable } from '../components/ui/pressable'
import { ConfirmDialog } from '../components/ui/alert-dialog'
import { Badge } from '../components/ui/badge'
import type { AgentFeedbackKind } from '../../shared/agentFeedback'
import { SearchField } from '../components/ui/search-field'
import { MetaLine, Tile, TileBody, TileCover } from '../components/ui/tile'
import { Skeleton } from '../components/ui/skeleton'
import { FramePreview } from '../components/FramePreview'
import { DashLayout, DashMain } from '../components/ui/dash'
import { PageBody, PageHeader, PageState, PageTab, PageTabs } from '../components/ui/page'
import { cn } from '@/lib/utils'
import type { LinkAccess } from '../../shared/canvasRole'
import { useT, type PlainMessageKey } from '../lib/i18n'

type SharedAccess = Exclude<LinkAccess, 'none'>

/* a shared canvas's link level: the badge, and the sentence its tooltip says */
const LINK_BADGE = {
  view: 'admin.linkView',
  comment: 'admin.linkComment',
  edit: 'admin.linkEdit',
} as const satisfies Record<SharedAccess, PlainMessageKey>

const LINK_TITLE = {
  view: 'admin.linkAccessView',
  comment: 'admin.linkAccessComment',
  edit: 'admin.linkAccessEdit',
} as const satisfies Record<SharedAccess, PlainMessageKey>

type Tab = 'canvases' | 'users' | 'feedback' | 'signin'

/* the header's search, for the tabs that are lists */
const SEARCH_LABEL: Partial<Record<Tab, PlainMessageKey>> = {
  canvases: 'admin.searchCanvases',
  users: 'admin.searchAccounts',
  feedback: 'admin.searchFeedback',
}

/**
 * The instance index: every canvas, every account. Read-only — the way to
 * look inside someone's canvas is "view as", which hands you a real (but
 * read-only, 15-minute) session as its owner rather than granting admins a
 * privileged read path through the canvas gate.
 *
 * It wears the shell every secondary page wears (Abyss): the slim rail, a
 * quiet title with the instance's counts, its panes as text tabs, and the
 * search in the header while a pane is a list.
 */
export function Admin() {
  const t = useT()
  const [data, setData] = useState<{ total: number; canvases: AdminCanvas[] } | null>(null)
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [tab, setTab] = useState<Tab>('canvases')
  /* the ban/unban awaiting "are you sure" — an in-app dialog, since
     window.confirm is a silent "cancel" in the desktop shell's webview */
  const [confirmBan, setConfirmBan] = useState<{ user: AdminUser; banned: boolean } | null>(null)
  const [q, setQ] = useState('')
  const [denied, setDenied] = useState(false)

  useEffect(() => {
    adminApi
      .canvases()
      .then(setData)
      .catch(() => setDenied(true))
    adminApi
      .stats()
      .then(setStats)
      .catch(() => {})
    adminApi
      .users()
      .then(setUsers)
      .catch(() => {})
  }, [])

  async function viewAs(userId: string) {
    await adminApi.impersonate(userId)
    /* the session cookie has been replaced — every piece of client state now
       belongs to the wrong person. Reload rather than reconcile. */
    location.assign('/')
  }

  async function setBanned(u: AdminUser, banned: boolean) {
    try {
      if (banned) await adminApi.ban(u.id)
      else await adminApi.unban(u.id)
      setUsers((list) => (list ? list.map((x) => (x.id === u.id ? { ...x, banned } : x)) : list))
    } catch (e) {
      console.error(e)
    }
  }

  if (denied) {
    return (
      <DashLayout className={railLayout}>
        <AppRail active={null} />
        <DashMain className="overflow-y-auto [background:var(--ground)]">
          <PageState
            title={t('admin.notFound')}
            description={t('admin.notFoundBody')}
            action={
              <Button variant="glass" className="h-9 rounded-pill px-3.5" onClick={() => navigate('/')}>
                {t('admin.back')}
              </Button>
            }
          />
        </DashMain>
      </DashLayout>
    )
  }

  const searchLabel = SEARCH_LABEL[tab]
  const needle = q.trim().toLowerCase()
  const canvases = (data?.canvases ?? []).filter(
    (c) =>
      !needle ||
      c.name.toLowerCase().includes(needle) ||
      c.owner?.name.toLowerCase().includes(needle) ||
      c.owner?.email.toLowerCase().includes(needle),
  )
  const shownUsers = (users ?? []).filter(
    (u) => !needle || u.name.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle),
  )

  return (
    <DashLayout className={railLayout}>
      <AppRail active={null} />

      <DashMain className="overflow-y-auto [background:var(--ground)]">
        <PageHeader
          title={t('admin.admin')}
          meta={
            stats
              ? `${t('admin.accountCount', { count: stats.users })} · ${t('admin.canvasCount', {
                  count: stats.canvases,
                })} · ${t('admin.frameCount', { count: stats.frames })}`
              : undefined
          }
        >
          {searchLabel && (
            <SearchField
              size="header"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`${t(searchLabel)}…`}
              aria-label={t(searchLabel)}
            />
          )}
        </PageHeader>

        <PageBody>
          <PageTabs aria-label={t('admin.instance')}>
            <PageTab active={tab === 'canvases'} count={stats?.canvases} onClick={() => setTab('canvases')}>
              {t('admin.canvases')}
            </PageTab>
            <PageTab active={tab === 'users'} count={stats?.users} onClick={() => setTab('users')}>
              {t('admin.accounts')}
            </PageTab>
            <PageTab active={tab === 'feedback'} count={stats?.agentFeedback} onClick={() => setTab('feedback')}>
              {t('admin.feedbackNav')}
            </PageTab>
            <PageTab active={tab === 'signin'} onClick={() => setTab('signin')}>
              {t('admin.signInNav')}
            </PageTab>
          </PageTabs>

          {tab === 'canvases' ? (
            <>
              {data && data.total > data.canvases.length && (
                <p className="mt-6 text-caption text-ink-3">
                  {t('admin.showingRecent', { shown: data.canvases.length, total: data.total })}
                </p>
              )}
              <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-7 xs:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
                {data === null && [0, 1, 2, 3].map((i) => <Skeleton key={i} index={i} shape="tile" aspect="4/3" />)}
                {canvases.map((c) => (
                  <Tile key={c.id} tone="solid">
                    <TileCover aspect="4/3">
                      <FramePreview frameId={c.previewFrameId} />
                    </TileCover>
                    <TileBody className="flex flex-1 flex-col">
                      <div className="truncate text-body font-medium text-ink">{c.name}</div>
                      <MetaLine
                        className="mt-[5px] min-h-0 flex-wrap content-start xs:min-h-[30px]"
                        trailing={
                          c.linkAccess !== 'none' && (
                            <Badge tone="outline" title={t(LINK_TITLE[c.linkAccess])}>
                              {t(LINK_BADGE[c.linkAccess])}
                            </Badge>
                          )
                        }
                      >
                        <span>{c.owner ? c.owner.name : t('admin.unclaimed')}</span>
                        <span>{t('admin.frameCount', { count: c.frameCount })}</span>
                        <span>{timeAgo(c.updatedAt)}</span>
                        {c.memberCount > 0 && <span>{t('admin.invited', { count: c.memberCount })}</span>}
                      </MetaLine>
                      {c.owner && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="mt-auto -ml-[9px] self-start"
                          onClick={() => viewAs(c.owner!.id)}
                        >
                          {t('admin.viewAsName', { name: c.owner.name.split(' ')[0] ?? '' })}
                        </Button>
                      )}
                    </TileBody>
                  </Tile>
                ))}
              </div>
            </>
          ) : tab === 'feedback' ? (
            <AgentFeedbackList q={q} />
          ) : tab === 'signin' ? (
            <div className="max-w-[880px]">
              <SignInSettings />
            </div>
          ) : (
            <div className="mt-6 max-w-[880px]">
              {users === null && <p className="text-body text-ink-2">…</p>}
              {shownUsers.map((u) => (
                <div
                  key={u.id}
                  className="flex min-h-[60px] flex-col items-stretch justify-between gap-2.5 border-t border-line-soft py-3 md:flex-row md:items-center md:gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-body font-medium text-ink">
                      {u.name}
                      {u.role === 'admin' && <Badge tone="admin">{t('admin.roleAdmin')}</Badge>}
                      {u.banned && <Badge tone="banned">{t('admin.banned')}</Badge>}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-caption text-ink-3">
                      <span>{u.email}</span>
                      <span aria-hidden>·</span>
                      <span>{t('admin.canvasCount', { count: u.canvasCount })}</span>
                      <span aria-hidden>·</span>
                      <span>{t('admin.joined', { time: timeAgo(u.createdAt) })}</span>
                    </div>
                  </div>
                  {u.role !== 'admin' && (
                    <div className="flex flex-wrap items-center gap-2">
                      {!u.banned && (
                        <Button variant="ghost" size="sm" onClick={() => viewAs(u.id)}>
                          {t('admin.viewAs')}
                        </Button>
                      )}
                      <Button
                        variant={u.banned ? 'ghost' : 'default'}
                        size="sm"
                        onClick={() => setConfirmBan({ user: u, banned: !u.banned })}
                      >
                        {u.banned ? t('admin.unban') : t('admin.ban')}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </PageBody>
      </DashMain>
      <ConfirmDialog
        open={!!confirmBan}
        onOpenChange={(open) => !open && setConfirmBan(null)}
        title={t(confirmBan?.banned ? 'admin.banTitle' : 'admin.unbanTitle', {
          name: confirmBan?.user.name ?? '',
          email: confirmBan?.user.email ?? '',
        })}
        description={confirmBan?.banned ? t('admin.banDescription') : undefined}
        confirmLabel={confirmBan?.banned ? t('admin.ban') : t('admin.unban')}
        destructive={confirmBan?.banned}
        onConfirm={() => {
          const target = confirmBan
          setConfirmBan(null)
          if (target) void setBanned(target.user, target.banned)
        }}
      />
    </DashLayout>
  )
}

type KindFilter = 'all' | AgentFeedbackKind

/** What agents sent the Doop team: issues (report_issue) and ideas or praise
 *  (share_feedback). Search and the kind filter run on the server, so older
 *  reports stay findable; the list loads a page at a time. */
function AgentFeedbackList({ q }: { q: string }) {
  const [kind, setKind] = useState<KindFilter>('all')
  const [search, setSearch] = useState(q.trim())
  /* one request per pause in typing, not per keystroke */
  useEffect(() => {
    const timer = setTimeout(() => setSearch(q.trim()), 250)
    return () => clearTimeout(timer)
  }, [q])
  /* a new filter or search starts the pages over: a fresh FeedbackPages */
  return <FeedbackPages key={`${kind}\n${search}`} kind={kind} search={search} onKind={setKind} />
}

function FeedbackPages({
  kind,
  search,
  onKind,
}: {
  kind: KindFilter
  search: string
  onKind: (kind: KindFilter) => void
}) {
  const t = useT()
  const [reports, setReports] = useState<AdminAgentFeedback[]>([])
  const [page, setPage] = useState<AdminAgentFeedbackPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  function load(before?: AdminAgentFeedback) {
    setLoading(true)
    setFailed(false)
    adminApi
      .agentFeedback({ kind: kind === 'all' ? undefined : kind, q: search || undefined, before })
      .then((next) => {
        setPage(next)
        setReports((shown) => (before ? [...shown, ...next.reports] : next.reports))
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }

  // oxlint-disable-next-line react/exhaustive-deps -- the first page loads once; a new filter remounts this component
  useEffect(() => load(), [])

  const counts = page?.counts
  const total = counts ? counts.issue + counts.feedback : null
  if (total === 0 && !search) return <p className="mt-6 text-body text-ink-2">{t('admin.feedbackEmpty')}</p>
  const filters: { value: KindFilter; label: string }[] = [
    { value: 'all', label: t('admin.feedbackAll', { count: total ?? '…' }) },
    { value: 'issue', label: t('admin.feedbackIssues', { count: counts?.issue ?? '…' }) },
    { value: 'feedback', label: t('admin.feedbackIdeas', { count: counts?.feedback ?? '…' }) },
  ]
  return (
    <div className="max-w-[880px]">
      {/* the kind filter, quiet like Home's scope: colour says which is on */}
      <div role="group" aria-label={t('admin.feedbackKind')} className="mt-6 flex flex-wrap items-center gap-3.5">
        {filters.map((f) => (
          <Pressable
            key={f.value}
            layout="inline"
            focus="ring"
            aria-pressed={kind === f.value}
            className={cn(
              'h-7 whitespace-nowrap rounded-row text-body transition-colors duration-fast',
              kind === f.value ? 'text-ink' : 'text-ink-2 hover:text-ink',
            )}
            onClick={() => onKind(f.value)}
          >
            {f.label}
          </Pressable>
        ))}
      </div>
      {reports.length > 0 && (
        <div className="mt-3">
          {reports.map((f) => (
            <div key={f.id} className="border-t border-line-soft py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={f.kind === 'issue' ? 'caution' : 'ok'}>
                  {f.kind === 'issue' ? t('admin.feedbackIssue') : t('admin.feedbackIdea')}
                </Badge>
                <Badge tone="outline">{f.category.replaceAll('_', ' ')}</Badge>
                {f.tool && <span className="font-mono text-caption text-ink-3">{f.tool}</span>}
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-copy text-ink">{f.message}</p>
              <MetaLine className="mt-1.5">
                <span>{f.agentName ?? t('admin.unnamedAgent')}</span>
                <span>{f.source === 'resident' ? 'Diazo Agent' : (f.client ?? 'MCP')}</span>
                {f.user && <span>{f.user.email}</span>}
                {f.canvasId && <span className="font-mono">{f.canvasId}</span>}
                <span>{timeAgo(f.at)}</span>
              </MetaLine>
            </div>
          ))}
        </div>
      )}
      {page && !loading && !failed && reports.length === 0 && (
        <p className="mt-4 text-body text-ink-2">{t('admin.feedbackNoMatch')}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2.5 text-body text-ink-3">
        {failed ? (
          <>
            <span className="text-danger">{t('admin.feedbackLoadFailed')}</span>
            <Button variant="ghost" size="sm" onClick={() => load(reports.at(-1))}>
              {t('admin.tryAgain')}
            </Button>
          </>
        ) : loading ? (
          <span>{t('admin.loading')}</span>
        ) : (
          page?.hasMore && (
            <>
              <span>
                {t('admin.showingNewest', {
                  shown: reports.length,
                  total: (kind === 'all' ? total : kind === 'issue' ? counts?.issue : counts?.feedback) ?? '…',
                })}
              </span>
              <Button variant="ghost" size="sm" onClick={() => load(reports.at(-1))}>
                {t('admin.loadOlder')}
              </Button>
            </>
          )
        )}
      </div>
    </div>
  )
}
