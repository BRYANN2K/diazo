import { nanoid } from 'nanoid'
import { canvasPages } from '../../../shared/pages'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { keepEscape } from '../../lib/keys'
import { savePages } from '../../lib/pageEdits'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { DiazoMark } from '../Logo'
import { MainMenu } from '../MainMenu'
import { TopBarTitle } from '../TopBar'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { ChevronDownIcon, PlusIcon } from '../ui/icons'
import { Tooltip } from '../ui/tooltip'

/* What says which canvas this is: at the head of the left column on a computer,
   in the island at the top left on a phone. */

/** The Diazo mark, which opens the main menu. */
export function MarkMenu({ guest }: { guest: boolean }) {
  const t = useT()
  return (
    <MainMenu
      guest={guest}
      trigger={
        <Button
          variant="bare"
          size="icon"
          className="press flex-none text-ink data-[state=open]:bg-fill-2"
          aria-label={t('actions.mainMenu')}
          title={t('actions.mainMenu')}
        >
          <DiazoMark size={18} tone="color" className="block" />
        </Button>
      }
    />
  )
}

/** "View only" or "Can comment". */
export function RoleBadge({ role, className }: { role: string; className?: string }) {
  const t = useT()
  return (
    <Badge tone="outline" className={cn('flex-none', className)} title={t('canvas.readOnlyBadgeTitle')}>
      {role === 'comment' ? t('canvas.canComment') : t('canvas.viewOnly')}
    </Badge>
  )
}

/** The room's connection is down. */
export function Reconnecting({ className }: { className?: string }) {
  const t = useT()
  return (
    <span role="status" className={cn('flex-none whitespace-nowrap text-meta text-danger', className)}>
      {t('canvas.reconnecting').replace(/^—\s*/, '')}
    </span>
  )
}

/* The canvas title doubles as its rename field. */
export function CanvasName({ readOnly, wide }: { readOnly: boolean; wide?: boolean }) {
  const canvas = useStore((s) => s.canvas)
  return (
    <TopBarTitle
      editor
      wide={wide}
      readOnly={readOnly}
      loading={!canvas}
      value={canvas?.name ?? ''}
      onCommit={(name) => {
        if (!canvas) return
        api.renameCanvas(canvas.id, name).catch(console.error)
        useStore.getState().renameCanvasLocal(name)
      }}
    />
  )
}

/** "Website ˅": the open page, and a menu of the canvas's pages with "Add
 *  page" at its foot. A long name ends in an ellipsis and shows whole in a
 *  tooltip. Someone who cannot edit a canvas of one page has nothing to pick:
 *  they read the name alone. */
export function PagePicker({ className }: { className?: string }) {
  const pages = useStore((s) => s.canvas?.pages ?? [])
  const activePageId = useStore((s) => s.activePageId)
  const setActivePage = useStore((s) => s.setActivePage)
  const canEdit = useStore(canEditOpenCanvas)
  const t = useT()
  const active = pages.find((page) => page.id === activePageId)
  const name = active?.name ?? ''
  function addPage() {
    const { canvas, pushNotice } = useStore.getState()
    if (!canvas) return
    const id = nanoid(10)
    const current = canvasPages(canvas)
    savePages(canvas, [...current, { id, name: `Page ${current.length + 1}` }], id).catch(() =>
      pushNotice(t('panels.pagesSaveFailed')),
    )
  }
  if (pages.length < 2 && !canEdit)
    return (
      <span
        title={name}
        data-page-name=""
        className={cn('min-w-0 max-w-[200px] truncate px-1.5 text-body text-ink-2 max-sm:hidden', className)}
      >
        {name}
      </span>
    )
  return (
    <DropdownMenu>
      <Tooltip label={name} side="bottom">
        <DropdownMenuTrigger asChild>
          <Button
            variant="bare"
            data-page-picker=""
            className={cn('min-w-0 max-w-[200px] gap-1 px-1.5 font-normal max-sm:hidden', className)}
            aria-label={t('canvas.pagePickerAria', { page: name })}
          >
            <span className="min-w-0 truncate">{name}</span>
            <ChevronDownIcon className="size-3 flex-none" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent width="md" align="start" onEscapeKeyDown={keepEscape}>
        <DropdownMenuRadioGroup value={activePageId ?? ''} onValueChange={setActivePage}>
          {pages.map((page) => (
            <DropdownMenuRadioItem key={page.id} value={page.id}>
              <span className="min-w-0 flex-1 truncate">{page.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {canEdit && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={addPage}>
              <PlusIcon size="rail" /> {t('panels.pagesAdd')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
