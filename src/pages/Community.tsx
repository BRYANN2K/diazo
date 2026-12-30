import { useEffect, useMemo, useRef, useState } from 'react'
import {
  COMMUNITY_CATEGORIES,
  PREVIEW_MAX_HEIGHT,
  type CommunityCategory,
  type CommunityItem,
} from '../../shared/types'
import { api } from '../lib/api'
import { navigate } from '../App'
import { timeAgo } from '../lib/time'
import { AppRail, railLayout } from '../components/AppRail'
import { FramePreview } from '../components/FramePreview'
import { posthog } from '../lib/posthog'
import { openCanvasTab } from '../lib/desktop'
import { Button } from '../components/ui/button'
import { Badge } from '../components/ui/badge'
import { Kbd } from '../components/ui/kbd'
import { Pressable } from '../components/ui/pressable'
import { SearchField } from '../components/ui/search-field'
import { MetaLine, Tile, TileBody, TileCover } from '../components/ui/tile'
import { EmptyState } from '../components/ui/empty-state'
import { Skeleton } from '../components/ui/skeleton'
import { Segmented, SegmentedItem } from '../components/ui/segmented'
import { Modal, ModalEyebrow, ModalTitle } from '../components/ui/modal'
import { CopyIcon } from '../components/ui/icons'
import { Toast } from '../components/ui/toast'
import { DashLayout, DashMain } from '../components/ui/dash'
import { PageBody, PageHeader } from '../components/ui/page'
import { cn } from '@/lib/utils'
import { PublicLibrariesShelf } from '../components/library/PublicLibrariesShelf'
import { useT, type PlainMessageKey } from '../lib/i18n'
import { MOD_KEY } from '../lib/keys'

type Shelf = 'all' | CommunityCategory
type Sort = 'trending' | 'newest'

const CATEGORY_LABEL = {
  website: 'community.categoryWebsite',
  app: 'community.categoryApp',
  dashboard: 'community.categoryDashboard',
  mobile: 'community.categoryMobile',
  marketing: 'community.categoryMarketing',
  other: 'community.categoryOther',
} as const satisfies Record<CommunityCategory, PlainMessageKey>

/** The community gallery: designs people have published for others to
 *  preview and copy. Browsing is read-only by construction — a card shows
 *  rendered frame images, and the only way in is a copy of your own. */
export function Community() {
  const t = useT()
  const [items, setItems] = useState<CommunityItem[] | null>(null)
  const [shelf, setShelf] = useState<Shelf>('all')
  const [sort, setSort] = useState<Sort>('trending')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<CommunityItem | null>(null)
  const [copyingId, setCopyingId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.listCommunity().then(setItems).catch(console.error)
    posthog.capture('community_viewed')
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      } else if (e.key === 'Escape' && document.activeElement === searchRef.current) {
        searchRef.current?.blur()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function copy(item: CommunityItem) {
    if (copyingId) return
    setCopyingId(item.id)
    try {
      const canvas = await api.copyCommunityCanvas(item.id)
      posthog.capture('community_canvas_copied', { source: item.id, category: item.category })
      /* the count went up server-side; reflect it without a refetch */
      setItems((list) => list?.map((i) => (i.id === item.id ? { ...i, copyCount: i.copyCount + 1 } : i)) ?? null)
      setOpen(null)
      if (!openCanvasTab(canvas.id, canvas.name)) navigate(`/c/${canvas.id}`)
    } catch (error) {
      console.error(error)
      showToast(t('community.copyFailed'))
    } finally {
      setCopyingId(null)
    }
  }

  function showToast(message: string) {
    setToast(message)
    window.setTimeout(() => setToast(null), 2400)
  }

  const counts = useMemo(() => {
    const map = new Map<Shelf, number>([['all', items?.length ?? 0]])
    for (const item of items ?? []) map.set(item.category, (map.get(item.category) ?? 0) + 1)
    return map
  }, [items])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (items ?? [])
      .filter((item) => shelf === 'all' || item.category === shelf)
      .filter(
        (item) =>
          !q ||
          item.name.toLowerCase().includes(q) ||
          (item.description ?? '').toLowerCase().includes(q) ||
          item.authorName.toLowerCase().includes(q),
      )
      .sort((a, b) =>
        sort === 'trending'
          ? b.copyCount - a.copyCount || b.publishedAt - a.publishedAt
          : b.publishedAt - a.publishedAt,
      )
  }, [items, shelf, query, sort])

  /* shelves with nothing on them stay out of the rail — an empty gallery
     should read as one quiet invitation, not six */
  const shelves = COMMUNITY_CATEGORIES.filter((c) => (counts.get(c) ?? 0) > 0)
  const empty = items !== null && items.length === 0

  return (
    <DashLayout className={railLayout}>
      <AppRail active="community" searchShortcut={false} />

      <DashMain className="overflow-y-auto">
        <PageHeader
          title={t('community.title')}
          meta={items === null ? '…' : t('community.subtitle', { count: items.length })}
        >
          <SearchField
            ref={searchRef}
            size="header"
            className="max-md:order-last"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('community.searchGallery')}
            aria-label={t('community.searchGallery')}
            trailing={<Kbd className="hidden md:inline-flex">{MOD_KEY}K</Kbd>}
          />
        </PageHeader>

        <PageBody className="pt-3">
          <PublicLibrariesShelf />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {shelves.length > 0 && (
              <div
                role="group"
                aria-label={t('community.shelf')}
                className="flex flex-wrap items-center gap-x-3.5 gap-y-1"
              >
                {(['all', ...shelves] as Shelf[]).map((c) => (
                  <Pressable
                    key={c}
                    layout="inline"
                    focus="ring"
                    aria-pressed={shelf === c}
                    className={cn(
                      'h-7 whitespace-nowrap rounded-row text-body transition-colors duration-fast',
                      shelf === c ? 'text-ink' : 'text-ink-3 hover:text-ink',
                    )}
                    onClick={() => setShelf(c)}
                  >
                    {c === 'all'
                      ? t('community.allCount', { count: counts.get('all') ?? 0 })
                      : t('community.shelfCount', { shelf: t(CATEGORY_LABEL[c]), count: counts.get(c) ?? 0 })}
                  </Pressable>
                ))}
              </div>
            )}
            <Segmented
              className="ml-auto flex-none"
              aria-label={t('community.sort')}
              value={sort}
              onValueChange={(next) => setSort(next as Sort)}
            >
              <SegmentedItem value="trending">{t('community.trending')}</SegmentedItem>
              <SegmentedItem value="newest">{t('community.newest')}</SegmentedItem>
            </Segmented>
          </div>

          {empty ? (
            <EmptyState
              className="mt-8"
              title={t('community.emptyTitle')}
              description={t('community.emptyDescription')}
              action={
                <Button variant="action" size="lg" onClick={() => navigate('/')}>
                  {t('community.pickCanvas')}
                </Button>
              }
            />
          ) : (
            <>
              {items !== null && (query.trim() || shelf !== 'all') && (
                <div className="mt-4 text-caption text-ink-3">
                  {t('community.visibleOf', { visible: visible.length, total: items.length })}
                </div>
              )}
              {items !== null && visible.length === 0 ? (
                <p className="mt-7 text-body text-ink-2">{t('community.noMatch')}</p>
              ) : (
                <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-7 xs:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
                  {items === null &&
                    [0, 1, 2, 3].map((i) => <Skeleton key={i} index={i} shape="tile" aspect="16/10" />)}
                  {visible.map((item) => (
                    <GalleryCard
                      key={item.id}
                      item={item}
                      copying={copyingId === item.id}
                      onOpen={() => setOpen(item)}
                      onCopy={() => copy(item)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </PageBody>
      </DashMain>

      {open && (
        <DesignModal
          key={open.id}
          item={open}
          copying={copyingId === open.id}
          onCopy={() => copy(open)}
          onClose={() => setOpen(null)}
        />
      )}
      {toast && <Toast>{toast}</Toast>}
    </DashLayout>
  )
}

function GalleryCard({
  item,
  copying,
  onOpen,
  onCopy,
}: {
  item: CommunityItem
  copying: boolean
  onOpen: () => void
  onCopy: () => void
}) {
  const t = useT()
  const cover = item.frames[0]
  return (
    <Tile>
      <Pressable focus="ring" className="rounded-cover" onClick={onOpen}>
        <TileCover aspect="16/10">
          <FramePreview frameId={cover?.id} empty={t('community.noPreview')} />
          {item.frames.length > 1 && (
            <Badge className="absolute left-2 top-2 bg-surface text-ink-2 shadow-ring">
              {t('community.frames', { count: item.frames.length })}
            </Badge>
          )}
        </TileCover>
        <TileBody>
          <div className="truncate text-body font-medium text-ink">{item.name}</div>
          {item.description && <p className="mt-0.5 line-clamp-2 text-caption text-ink-2">{item.description}</p>}
          <MetaLine className="mt-1">
            <span className="truncate">{t('community.byAuthor', { name: item.authorName })}</span>
            <span className="flex-none">{t('community.copies', { count: item.copyCount })}</span>
          </MetaLine>
        </TileBody>
      </Pressable>
      <Button
        size="sm"
        variant="glass"
        disabled={copying}
        onClick={onCopy}
        className="absolute right-2 top-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
      >
        <CopyIcon className="size-3.5" /> {copying ? t('community.copying') : t('community.useThis')}
      </Button>
    </Tile>
  )
}

/** One listing up close: every frame the owner published, at a glance,
 *  and the one action the gallery offers. */
function DesignModal({
  item,
  copying,
  onCopy,
  onClose,
}: {
  item: CommunityItem
  copying: boolean
  onCopy: () => void
  onClose: () => void
}) {
  const t = useT()
  return (
    <Modal size="xl" onClose={onClose}>
      <div className="min-w-0">
        <ModalEyebrow>{t(CATEGORY_LABEL[item.category])}</ModalEyebrow>
        <ModalTitle className="mt-1.5 truncate">{item.name}</ModalTitle>
        <p className="mt-1 text-caption text-ink-faint">
          {t('community.published', {
            name: item.authorName,
            time: timeAgo(item.publishedAt),
            copies: t('community.copies', { count: item.copyCount }),
          })}
        </p>
      </div>
      {item.description && <p className="mt-3 text-copy text-ink-soft">{item.description}</p>}
      <div className="-mx-5 mt-4 flex gap-3 overflow-x-auto px-5 pb-2">
        {item.frames.map((frame) => (
          <figure key={frame.id} className="flex-none">
            {/* one shared height so mixed artboards read as a row, not a
                staircase. The box takes the shape of the image it holds: the
                preview render clips tall frames at PREVIEW_MAX_HEIGHT, so a
                6000px landing page arrives as a landscape shot of its top —
                sizing to the frame's real height would squeeze that into a
                portrait sliver and crop the sides away. */}
            <div
              className="h-[300px] max-w-[min(520px,80vw)] overflow-hidden rounded-card border border-line bg-paper-deep"
              style={{ aspectRatio: `${frame.width} / ${Math.min(frame.height, PREVIEW_MAX_HEIGHT)}` }}
            >
              <FramePreview frameId={frame.id} />
            </div>
            <figcaption className="mt-1.5 truncate text-caption text-ink-faint">
              {frame.name} · {Math.round(frame.width)}×{Math.round(frame.height)}
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="mt-4 flex flex-col items-stretch gap-2.5 border-t border-line-soft pt-4 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-caption text-ink-faint">{t('community.copyNote')}</span>
        <Button variant="primary" className="justify-center" disabled={copying} onClick={onCopy}>
          <CopyIcon className="size-4" /> {copying ? t('community.copying') : t('community.copyToMine')}
        </Button>
      </div>
    </Modal>
  )
}

/** A published frame through the public image pipeline. The frame id is
 *  all the gallery holds; a render that fails says so instead of leaving a
 *  blank tile that looks like an empty design. */
