import { useEffect, useRef, useState, type ReactNode } from 'react'
import { COMMUNITY_CATEGORIES, type Canvas, type CommunityCategory } from '../../shared/types'
import { toLinkAccess, type LinkAccess } from '../../shared/canvasRole'
import { navigate } from '../App'
import type { WorkspaceSummary } from '../../shared/types'
import { api, ApiError, paywalledWorkspace, type CanvasMember } from '../lib/api'
import { PERSONAL_WORKSPACE, UpgradeModal } from './WorkspaceModals'
import { authClient } from '../lib/auth'
import { posthog } from '../lib/posthog'
import { useWhoIs } from '../lib/presence'
import { Avatar } from './ui/avatar'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { BuildingIcon, LinkIcon, UsersIcon, WebIcon } from './ui/icons'
import { Input } from './ui/input'
import { PersonRow } from './ui/list'
import { MenuButton } from './ui/menu-button'
import { Modal, ModalTitle } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Switch } from './ui/switch'
import { Textarea } from './ui/textarea'
import { LibraryVisibilitySection } from './library/LibraryVisibilitySection'
import { useT, type PlainMessageKey } from '@/lib/i18n'

type ShareableCanvas = Pick<
  Canvas,
  | 'id'
  | 'name'
  | 'ownerId'
  | 'linkAccess'
  | 'memberIds'
  | 'workspaceId'
  | 'publishedAt'
  | 'description'
  | 'category'
  | 'library'
>
type SharePatch = Partial<
  Pick<ShareableCanvas, 'linkAccess' | 'memberIds' | 'workspaceId' | 'publishedAt' | 'description' | 'category'>
>

/* What each share-link level grants, as the line under "Anyone with the link" says it. */
const LINK_ACCESS_LABELS: Record<LinkAccess, PlainMessageKey> = {
  none: 'panels.shareLinkNone',
  view: 'panels.shareLinkView',
  comment: 'panels.shareLinkComment',
  edit: 'panels.shareLinkEdit',
}

/* the gallery shelves; the ids are what the server stores */
const CATEGORY_LABELS: Record<CommunityCategory, PlainMessageKey> = {
  website: 'panels.shareCategoryWebsite',
  app: 'panels.shareCategoryApp',
  dashboard: 'panels.shareCategoryDashboard',
  mobile: 'panels.shareCategoryMobile',
  marketing: 'panels.shareCategoryMarketing',
  other: 'panels.shareCategoryOther',
}

const LINK_ACCESS_ORDER: readonly LinkAccess[] = ['none', 'view', 'comment', 'edit']

/* One sharing surface for the canvas and dashboard. The caller owns canvas
   state; this component reports optimistic access changes back to it. */
export function ShareModal({
  canvas,
  onChange,
  onClose,
  onCopied,
}: {
  canvas: ShareableCanvas
  onChange: (patch: SharePatch) => void
  onClose: () => void
  onCopied: () => void
}) {
  const { data: session } = authClient.useSession()
  const meId = session?.user?.id
  const whoOf = useWhoIs()
  const isOwner = !!canvas.ownerId && canvas.ownerId === meId
  const linkAccess = toLinkAccess(canvas.linkAccess)
  const [people, setPeople] = useState<CanvasMember[] | null>(null)
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([])
  const [upgrade, setUpgrade] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const emailField = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const t = useT()

  useEffect(() => {
    let active = true
    api
      .listMembers(canvas.id)
      .then((members) => active && setPeople(members))
      .catch(() => active && setPeople([]))
    api
      .listWorkspaces()
      .then((res) => active && setWorkspaces(res.workspaces))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [canvas.id])

  const workspace = canvas.workspaceId ? workspaces.find((w) => w.id === canvas.workspaceId) : undefined

  async function move(target: string) {
    if (busy) return
    const workspaceId = target || null
    setBusy(true)
    setError(null)
    try {
      await api.moveCanvas(canvas.id, workspaceId)
      posthog.capture('canvas_moved', { into: !!workspaceId })
      onChange({ workspaceId: workspaceId ?? undefined })
    } catch (caught) {
      const walled = paywalledWorkspace(caught)
      if (walled) setUpgrade(walled)
      else
        setError(
          caught instanceof ApiError
            ? String(caught.body.error ?? t('panels.shareMoveFailed'))
            : t('panels.shareMoveFailed'),
        )
    } finally {
      setBusy(false)
    }
  }

  async function invite() {
    const clean = email.trim()
    if (!clean) return emailField.current?.focus()
    if (busy || people === null) return
    setBusy(true)
    setError(null)
    try {
      const member = await api.inviteMember(canvas.id, clean)
      setPeople((current) =>
        current?.some((person) => person.userId === member.userId) ? current : [...(current ?? []), member],
      )
      if (!canvas.memberIds?.includes(member.userId)) {
        onChange({ memberIds: [...(canvas.memberIds ?? []), member.userId] })
      }
      setEmail('')
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? String(caught.body.error ?? t('panels.shareInviteFailed'))
          : t('panels.shareInviteFailed'),
      )
    }
    setBusy(false)
  }

  async function remove(userId: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await api.removeMember(canvas.id, userId)
      setPeople((current) => current?.filter((person) => person.userId !== userId) ?? null)
      onChange({ memberIds: canvas.memberIds?.filter((id) => id !== userId) })
      if (userId === meId && !isOwner) navigate('/')
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? String(caught.body.error ?? t('panels.shareRemoveFailed'))
          : t('panels.shareRemoveFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function setLink(next: LinkAccess) {
    if (busy || next === linkAccess) return
    setBusy(true)
    setError(null)
    try {
      await api.setLinkAccess(canvas.id, next)
      onChange({ linkAccess: next === 'none' ? undefined : next })
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? String(caught.body.error ?? t('panels.shareAccessFailed'))
          : t('panels.shareAccessFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    setError(null)
    try {
      await navigator.clipboard.writeText(`${location.origin}/c/${canvas.id}`)
      posthog.capture('canvas_link_shared')
      onCopied()
    } catch {
      setError(t('panels.shareCopyFailed'))
    }
  }

  const linkSelect = (
    <Select value={linkAccess} disabled={busy} onValueChange={(value) => void setLink(toLinkAccess(value))}>
      <SelectTrigger
        variant="quiet"
        size="auto"
        aria-label={t('panels.shareLinkAria')}
        title={t('panels.shareLinkTitle')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LINK_ACCESS_ORDER.map((level) => (
          <SelectItem key={level} value={level}>
            {t(LINK_ACCESS_LABELS[level])}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <Modal size="sm" onClose={onClose}>
      <ModalTitle className="truncate" context={canvas.name}>
        {t('canvas.share')}
      </ModalTitle>
      {isOwner && (
        <div className="mt-[18px] flex flex-col items-stretch gap-2 sm:flex-row">
          <span className="relative flex-1">
            <Input
              ref={emailField}
              variant="well"
              inputSize="lg"
              className="sm:pr-[84px]"
              autoFocus
              aria-label={t('panels.shareInvitePlaceholder')}
              placeholder={t('panels.shareInvitePlaceholder')}
              value={email}
              disabled={busy}
              onChange={(event) => setEmail(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && invite()}
            />
            {/* what an invite grants, said where the address is typed; a phone's
                field has room for the address alone, so it is said under it */}
            <span className="pointer-events-none mt-1.5 flex items-center px-3 text-body text-ink-2 sm:absolute sm:inset-y-0 sm:right-3 sm:mt-0 sm:px-0">
              {t('panels.shareCanEdit')}
            </span>
          </span>
          <Button
            variant="action"
            className="h-10 rounded-field px-3.5"
            disabled={busy || people === null}
            onClick={() => void invite()}
          >
            {t('panels.shareInvite')}
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-label text-danger">{error}</p>}
      <div className="mt-3.5 flex max-h-[40vh] flex-col overflow-y-auto">
        {(people ?? []).map((person) => (
          <PersonRow
            key={person.userId}
            className="h-[52px] gap-3"
            avatar={
              <Avatar
                name={person.name}
                image={person.image}
                who={whoOf({ userId: person.userId })}
                size={32}
                className="shadow-none"
              />
            }
            name={person.name}
            tag={person.userId === meId ? t('panels.shareYouTag') : undefined}
            detail={<span className="text-body text-ink-3">{person.email}</span>}
            trailing={
              person.owner ? (
                <span className="text-body text-ink-3">{t('panels.shareOwner')}</span>
              ) : isOwner || person.userId === meId ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <MenuButton
                      variant="quiet"
                      className="text-body text-ink-2"
                      disabled={busy}
                      aria-label={t('panels.shareAccessFor', { name: person.name })}
                    >
                      {t('panels.shareCanEdit')}
                    </MenuButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" width="md">
                    <DropdownMenuItem onSelect={() => void remove(person.userId)}>
                      {person.userId === meId ? t('panels.shareLeave') : t('panels.shareRemove', { name: person.name })}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <span className="text-body text-ink-2">{t('panels.shareCanEdit')}</span>
              )
            }
          />
        ))}
        {people === null && <p className="py-2 text-body text-ink-3">{t('common.loading')}</p>}
        {canvas.workspaceId && (
          <PersonRow
            className="h-[52px] gap-3"
            avatar={<ShareGlyph icon={<UsersIcon width={16} height={16} />} />}
            name={
              workspace ? t('panels.shareEveryoneIn', { name: workspace.name }) : t('panels.shareEveryoneInWorkspace')
            }
            detail={
              <span className="text-body text-ink-3">
                {workspace
                  ? t('panels.sharePeople', { count: workspace.memberCount })
                  : t('panels.shareWorkspaceMembers')}
              </span>
            }
            trailing={<span className="text-body text-ink-2">{t('panels.shareCanEdit')}</span>}
          />
        )}
      </div>
      <div className="-mx-6 mt-3 mb-3.5 h-px bg-line-soft" aria-hidden />
      <PersonRow
        className="gap-3"
        avatar={<ShareGlyph icon={<WebIcon width={16} height={16} />} />}
        name={<span className="whitespace-normal">{t('panels.shareAnyone')}</span>}
        detail={
          isOwner ? linkSelect : <span className="text-body text-ink-2">{t(LINK_ACCESS_LABELS[linkAccess])}</span>
        }
        trailing={
          <Button size="lg" className="gap-2 rounded-field" onClick={copy}>
            <LinkIcon className="size-[15px]" />
            {t('panels.shareCopyLink')}
          </Button>
        }
      />
      {/* filing: a workspace canvas is open to the whole team, so the
          choice sits with the access controls rather than in a menu */}
      {isOwner && workspaces.length > 0 && (
        <PersonRow
          className="mt-3 gap-3"
          avatar={<ShareGlyph icon={<BuildingIcon width={16} height={16} />} />}
          name={t('panels.shareWorkspace')}
          detail={
            <Select
              value={canvas.workspaceId ?? PERSONAL_WORKSPACE}
              disabled={busy}
              onValueChange={(value) => void move(value === PERSONAL_WORKSPACE ? '' : value)}
            >
              <SelectTrigger variant="quiet" size="auto" aria-label={t('panels.shareWorkspaceAria')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={PERSONAL_WORKSPACE}>{t('panels.sharePersonal')}</SelectItem>
                {workspaces.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                    {w.active ? '' : ` ${t('panels.shareNeedsPlan')}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      )}
      {canvas.library && (
        <LibraryVisibilitySection
          canvasId={canvas.id}
          library={canvas.library}
          inWorkspace={!!canvas.workspaceId}
          canManage={isOwner}
        />
      )}
      {isOwner && (
        <CommunityListing canvas={canvas} busy={busy} setBusy={setBusy} setError={setError} onChange={onChange} />
      )}
      {upgrade && (
        <UpgradeModal workspaceId={upgrade} reason={t('panels.shareUpgradeReason')} onClose={() => setUpgrade(null)} />
      )}
    </Modal>
  )
}

/** The 32px tile a group, the link or the workspace wears in the list (09). */
function ShareGlyph({ icon }: { icon: ReactNode }) {
  return (
    <span className="grid size-8 flex-none place-items-center rounded-control bg-well text-ink-2" aria-hidden>
      {icon}
    </span>
  )
}

/* The gallery is opt-in and owner-only. Listing hands out previews and
   copies, never access — so it sits apart from the access controls above,
   with its own switch and its own blurb. */
function CommunityListing({
  canvas,
  busy,
  setBusy,
  setError,
  onChange,
}: {
  canvas: ShareableCanvas
  busy: boolean
  setBusy: (busy: boolean) => void
  setError: (error: string | null) => void
  onChange: (patch: SharePatch) => void
}) {
  const published = canvas.publishedAt !== undefined
  const [description, setDescription] = useState(canvas.description ?? '')
  const [category, setCategory] = useState<CommunityCategory>(canvas.category ?? 'website')
  const dirty = published && (description.trim() !== (canvas.description ?? '') || category !== canvas.category)
  const t = useT()

  async function save(next: boolean) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (next) {
        const listing = await api.publishCanvas(canvas.id, { description: description.trim(), category })
        if (!published) posthog.capture('canvas_published')
        onChange(listing)
      } else {
        await api.unpublishCanvas(canvas.id)
        posthog.capture('canvas_unpublished')
        onChange({ publishedAt: undefined, description: undefined, category: undefined })
      }
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? String(caught.body.error ?? t('panels.sharePublishFailed'))
          : t('panels.sharePublishFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 rounded-card bg-fill px-3.5 py-3">
      <div className="flex items-center gap-3">
        <label htmlFor="share-gallery" className="min-w-0 flex-1 cursor-pointer" title={t('panels.shareGalleryTitle')}>
          <span className="block text-body text-ink">{t('panels.shareGallery')}</span>
          <span className="mt-0.5 block text-body text-ink-3">{t('panels.shareGalleryBlurb')}</span>
        </label>
        <Switch id="share-gallery" checked={published} disabled={busy} onCheckedChange={(next) => void save(next)} />
      </div>
      {published && (
        <div className="mt-3 flex flex-col gap-2.5">
          <Textarea
            rows={2}
            maxLength={280}
            variant="well"
            aria-label={t('panels.shareDescriptionPlaceholder')}
            placeholder={t('panels.shareDescriptionPlaceholder')}
            value={description}
            disabled={busy}
            onChange={(event) => setDescription(event.target.value)}
          />
          <div className="flex items-center gap-3">
            <span className="text-body text-ink-2">{t('panels.shareShelf')}</span>
            <Select value={category} disabled={busy} onValueChange={(next) => setCategory(next as CommunityCategory)}>
              <SelectTrigger variant="quiet" size="auto" className="text-ink" aria-label={t('panels.shareShelf')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COMMUNITY_CATEGORIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(CATEGORY_LABELS[value])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {dirty && (
              <Button size="sm" className="ml-auto" disabled={busy} onClick={() => save(true)}>
                {t('panels.shareUpdateListing')}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
