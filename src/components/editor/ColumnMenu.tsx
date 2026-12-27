import { useEffect, useState, type ReactNode } from 'react'
import { useQuietReturn } from '../../hooks/use-quiet-return'
import { openAskView } from '../../lib/askOpen'
import { useT } from '../../lib/i18n'
import { refreshLocalRepo, useLocalRepo } from '../../lib/localRepo'
import { canEditOpenCanvas, useStore, type AskView } from '../../lib/store'
import { MenuRow } from '../MainMenu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu'
import {
  BookmarkIcon,
  ClockIcon,
  CommentIcon,
  CopyIcon,
  FolderIcon,
  GaugeIcon,
  LinkIcon,
  MoreHorizontalIcon,
  PlugIcon,
} from '../ui/icons'
import { IconButton } from '../ui/icon-button'
import { Tooltip } from '../ui/tooltip'

/** The "…" beside the tabs of the left column: what is about the whole canvas and is
 *  not on it. Somebody who cannot edit has the conversation there, and what one copies;
 *  a guest only the last. */
export function ColumnMenu({
  canvasId,
  guest,
  onConnect,
  onCopyLink,
  onCopyId,
}: {
  canvasId: string
  guest: boolean
  onConnect: () => void
  onCopyLink: () => void
  onCopyId: () => void
}) {
  const t = useT()
  const loaded = useStore((s) => s.canvas?.id === canvasId)
  const canEdit = useStore(canEditOpenCanvas) && !guest && loaded
  const folder = useFolderRow(canvasId, canEdit)
  const quietReturn = useQuietReturn()
  const view = (of: AskView, label: string, icon: ReactNode, folder = false) => (
    <MenuRow
      icon={icon}
      label={
        folder ? (
          <span title={label} className="block truncate">
            <span className="sr-only">{t('editor.linkedFolder')} </span>
            {label}
          </span>
        ) : (
          label
        )
      }
      textValue={label}
      onSelect={() => {
        /* the keyboard goes to what it opens */
        quietReturn.skip()
        openAskView(canvasId, of)
      }}
    />
  )
  return (
    <DropdownMenu modal={false} onOpenChange={folder.settle}>
      <Tooltip label={t('editor.columnMenu')} side="bottom" align="end">
        <DropdownMenuTrigger asChild>
          <IconButton
            aria-label={t('editor.columnMenu')}
            data-column-menu=""
            className="ml-auto flex-none data-[state=open]:bg-fill-2"
            onPointerEnter={folder.refresh}
          >
            <MoreHorizontalIcon />
          </IconButton>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        width="lg"
        data-column-menu-rows=""
        /* Esc closes the menu alone: what is picked stays picked */
        onEscapeKeyDown={(e) => e.stopPropagation()}
        {...quietReturn.menu}
      >
        {canEdit && (
          <>
            {view('memory', t('editor.memory'), <BookmarkIcon />)}
            {view('usage', t('usage.tab'), <GaugeIcon />)}
            {view('activity', t('editor.everything'), <ClockIcon />)}
            <DropdownMenuSeparator />
            <MenuRow icon={<PlugIcon />} label={t('editor.connectAgent')} onSelect={onConnect} />
            {folder.name && view('memory', folder.name, <FolderIcon />, true)}
            <DropdownMenuSeparator />
          </>
        )}
        {!canEdit && !guest && loaded && (
          <>
            {view('ask', t('ask.log'), <CommentIcon />)}
            <DropdownMenuSeparator />
          </>
        )}
        <MenuRow icon={<LinkIcon />} label={t('editor.copyCanvasLink')} onSelect={onCopyLink} />
        <MenuRow
          icon={<CopyIcon />}
          label={t('editor.copyCanvasId')}
          end={
            <span data-canvas-id="" className="flex-none text-caption text-ink-2">
              {canvasId}
            </span>
          }
          onSelect={onCopyId}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The name of the folder that is linked to the canvas, for its row. The server is asked
 *  before one needs it, and a menu that is open keeps what it had: a row that came late
 *  would push the one that somebody is about to press. */
function useFolderRow(canvasId: string, canEdit: boolean) {
  const [name, setName] = useState<string>()
  const refresh = () => {
    /* a server that does not answer leaves what was known last */
    if (canEdit) void refreshLocalRepo(canvasId).catch(() => {})
  }
  useEffect(() => {
    if (canEdit) void refreshLocalRepo(canvasId).catch(() => {})
  }, [canvasId, canEdit])
  return {
    name,
    refresh,
    settle: (open: boolean) => {
      if (!open) return
      setName(useLocalRepo.getState().status[canvasId]?.link?.name)
      refresh()
    },
  }
}
