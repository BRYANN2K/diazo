import { useRef, useState } from 'react'
import type { Frame } from '../../shared/types'
import { phoneLayout } from '../hooks/use-mobile'
import { openBeside } from '../lib/askBeside'
import { openAskField } from '../lib/askOpen'
import { copyElementLink } from '../lib/elementLink'
import type { ElementTarget } from '../lib/frameExport'
import { useT } from '../lib/i18n'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore } from '../lib/store'
import { TOOLS } from '../lib/tools'
import { RowsFromButton } from './ContextMenuRow'
import { AskWords, askKey } from './editor/AskWords'
import { ElementMenuItems, type LiveHit } from './ElementContextMenu'
import { FrameExportModal } from './FrameExportModal'
import { SmallBar, SmallBarButton, SmallBarGlyph, SmallBarLine } from './SmallBar'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { CodeIcon, CommentIcon, LinkIcon, MoreHorizontalIcon, TextIcon } from './ui/icons'
import { Tooltip } from './ui/tooltip'

/* of the two keys of Mark, C is the one that says Comment */
const COMMENT_KEY = TOOLS.find(({ id }) => id === 'mark')!.keys.at(-1)!

type Picked = LiveHit & { selector: string }

/**
 * The small bar over the element that is picked: Ask, then a comment, its words, its code
 * and its link, then "…", the menu of a right click. Somebody who can only comment has the
 * comment, the code and the link; somebody who can only look, the code and the link.
 */
export function ElementTools({
  frame,
  picked,
  codeOpen,
  onComment,
  onEditText,
  onCode,
}: {
  frame: Frame
  picked: Picked
  codeOpen: boolean
  onComment: () => void
  /** none where there are no words to change */
  onEditText: (() => void) | undefined
  onCode: () => void
}) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const canComment = useStore(canCommentOpenCanvas)
  return (
    <SmallBar label={t('stage.elementTools')} data-element-bar="">
      {canEdit && (
        <>
          <Button
            variant="ghost"
            size="sm"
            aria-keyshortcuts={askKey()}
            className="h-7 gap-2 rounded-row px-2 text-body text-ink"
            onClick={askAboutPicked}
          >
            <AskWords />
          </Button>
          <SmallBarLine />
        </>
      )}
      {canComment && (
        <SmallBarButton name={t('stage.elementComment')} keys={COMMENT_KEY} onClick={onComment}>
          <CommentIcon />
        </SmallBarButton>
      )}
      {onEditText && (
        <SmallBarButton name={t('stage.editText')} onClick={onEditText}>
          <TextIcon />
        </SmallBarButton>
      )}
      <SmallBarButton name={t('stage.code')} aria-expanded={codeOpen} onClick={onCode}>
        <CodeIcon />
      </SmallBarButton>
      <SmallBarButton name={t('stage.copyLinkToElement')} onClick={() => void copyElementLink(frame, picked)}>
        <LinkIcon />
      </SmallBarButton>
      {canEdit && (
        <>
          <SmallBarLine />
          <MoreMenu frame={frame} picked={picked} />
        </>
      )}
    </SmallBar>
  )
}

/** As Ask in the bar of the editor does: the line beside it, or on a phone the conversation. */
function askAboutPicked() {
  if (phoneLayout()) openAskField()
  else openBeside()
}

/** "…": the rows of a right click on the same element, under a button. */
function MoreMenu({ frame, picked: { selector, snippet, elementId } }: { frame: Frame; picked: Picked }) {
  const t = useT()
  /* the document it opened on: in another one, the same place may hold another element */
  const [openedOn, setOpenedOn] = useState<string | null>(null)
  const [exporting, setExporting] = useState<ElementTarget | null>(null)
  const pressed = useRef(false)
  return (
    <>
      <DropdownMenu onOpenChange={(open) => setOpenedOn(open ? frame.html : null)}>
        <Tooltip label={t('editor.more')}>
          <DropdownMenuTrigger asChild>
            <SmallBarGlyph aria-label={t('editor.more')} data-element-more="">
              <MoreHorizontalIcon />
            </SmallBarGlyph>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent
          align="start"
          width="md"
          /* Esc closes the menu, and lets go of nothing on the canvas */
          onEscapeKeyDown={(event) => event.stopPropagation()}
          onPointerUp={() => {
            pressed.current = true
          }}
          onKeyDown={() => {
            pressed.current = false
          }}
          onCloseAutoFocus={(event) => {
            /* "…" has the keyboard back after a key. After a pointer it is the canvas that has
               it, as after a right click, and the window of the export has its own */
            if (pressed.current || exporting) event.preventDefault()
            pressed.current = false
          }}
        >
          <RowsFromButton>
            {openedOn !== null && openedOn !== frame.html ? (
              <DropdownMenuItem disabled>{t('stage.frameChangedMore')}</DropdownMenuItem>
            ) : (
              <ElementMenuItems
                frame={frame}
                selector={selector}
                hit={{ snippet, ...(elementId ? { elementId } : {}) }}
                onExport={setExporting}
              />
            )}
          </RowsFromButton>
        </DropdownMenuContent>
      </DropdownMenu>
      {exporting && (
        /* a right click in that window is not one on the frame */
        <div className="contents" onContextMenu={(event) => event.stopPropagation()}>
          <FrameExportModal frame={frame} element={exporting} onClose={() => setExporting(null)} />
        </div>
      )}
    </>
  )
}
