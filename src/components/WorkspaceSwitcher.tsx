import type { ReactNode } from 'react'
import type { WorkspaceSummary } from '../../shared/types'
import { navigate } from '../lib/navigate'
import { useT } from '../lib/i18n'
import { workspacePanesFor, type WorkspacePane } from './AppRail'
import { MenuButton } from './ui/menu-button'
import {
  DropdownMenu,
  DropdownMenuCaption,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { CreditCardIcon, FolderPlusIcon, GearIcon, LockIcon, TextIcon, UsersIcon } from './ui/icons'

/** every canvas, or one workspace's */
export type Space = 'all' | `ws:${string}`

const PANE_LABELS = {
  members: 'rail.workspacePeople',
  fonts: 'rail.workspaceFonts',
  billing: 'rail.workspaceBilling',
  general: 'rail.workspaceSettings',
} as const satisfies Record<WorkspacePane, string>

const PANE_ICONS = {
  members: <UsersIcon size="rail" />,
  fonts: <TextIcon size="rail" />,
  billing: <CreditCardIcon size="rail" />,
  general: <GearIcon size="rail" />,
} satisfies Record<WorkspacePane, ReactNode>

/**
 * Home's workspace switcher (Abyss 03): a quiet label and a chevron at the top
 * of the content. Its menu picks what Home lists — every canvas, or one
 * workspace's — opens the picked workspace's people, fonts, plan and settings
 * (owners and admins see the last two), and makes a new workspace. These were
 * the old rail's Workspaces group.
 */
export function WorkspaceSwitcher({
  space,
  workspaces,
  onSpace,
  onCreateWorkspace,
}: {
  space: Space
  workspaces: readonly WorkspaceSummary[]
  onSpace: (space: Space) => void
  onCreateWorkspace: () => void
}) {
  const t = useT()
  const current = space === 'all' ? undefined : workspaces.find((w) => `ws:${w.id}` === space)
  const label = current?.name ?? t('rail.allCanvases')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <MenuButton
          variant="quiet"
          aria-label={t('rail.switchWorkspace', { name: label })}
          className="h-9 min-w-0 md:h-7 shrink gap-1.5 px-1 md:px-2 text-body font-medium text-ink [&>svg:last-child]:text-ink-3"
        >
          <span className="truncate">{label}</span>
        </MenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" width="lg">
        <DropdownMenuCaption>{t('rail.workspaces')}</DropdownMenuCaption>
        <DropdownMenuRadioGroup value={space} onValueChange={(next) => onSpace(next as Space)}>
          <DropdownMenuRadioItem value="all">{t('rail.allCanvases')}</DropdownMenuRadioItem>
          {workspaces.map((w) => (
            <DropdownMenuRadioItem
              key={w.id}
              value={`ws:${w.id}`}
              description={w.active ? undefined : t('rail.noPlanYet')}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate">{w.name}</span>
                {w.active ? null : <LockIcon width={12} height={12} className="flex-none text-ink-3" aria-hidden />}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {current ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCaption>{current.name}</DropdownMenuCaption>
            {workspacePanesFor(current.role).map((pane) => (
              <DropdownMenuItem key={pane} onSelect={() => navigate(`/w/${current.id}?pane=${pane}`)}>
                {PANE_ICONS[pane]} {t(PANE_LABELS[pane])}
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onCreateWorkspace}>
          <FolderPlusIcon size="rail" /> {workspaces.length ? t('rail.newWorkspace') : t('rail.createWorkspace')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
