import { useT, type PlainMessageKey } from '../../lib/i18n'
import { ALT_KEY } from '../../lib/keys'
import { useMentionList } from '../../lib/mentionList'
import { usePointAgain } from '../../lib/pointAgain'
import { TOOLS, type ToolWithLine } from '../../lib/tools'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { XIcon } from '../ui/icons'
import { Tag } from '../ui/tag'
import { cn } from '@/lib/utils'

const HOW: Record<ToolWithLine, PlainMessageKey> = {
  mark: 'stage.howMark',
  frame: 'stage.howFrame',
  rectangle: 'stage.howRectangle',
  circle: 'stage.howCircle',
  path: 'stage.howPath',
  text: 'stage.howText',
}

/** A path being drawn, which one ends or drops from the line. */
export interface PathInHand {
  canFinish: boolean
  onFinish: () => void
  onCancel: () => void
}

/* white on black, a little tighter with a button at its end, and tighter again where the
   room is short (data-short, on the slot of the line) */
export const LINE =
  'on-black flex h-8 w-max max-w-(--line-room) flex-none animate-enter items-center gap-2 rounded-control px-3.5 text-body whitespace-nowrap has-[button]:gap-1.5 has-[button]:pr-0.5 has-[button]:pl-2.5 in-data-short:has-[button]:gap-1 in-data-short:has-[button]:pl-1.5'

/** How the tool in use works, just above the bar: its name, its first key, one
 *  sentence. Mark has another one once the comment one just left is saved. When the room
 *  is short, only the sentence gives way: Mark's takes a second line, the others end in
 *  "…". The canvas is under it, so nothing but its two buttons takes the pointer. */
export function ToolLine({ tool, path, isSaved }: { tool: ToolWithLine; path: PathInHand | null; isSaved: boolean }) {
  const t = useT()
  const { label, keys } = TOOLS.find(({ id }) => id === tool)!
  const wraps = tool === 'mark'
  const isNaming = useMentionList((s) => s.isOpen) && wraps
  const isPointing = usePointAgain((s) => s.id !== null) && wraps
  const how = isPointing
    ? 'stage.howPointAgain'
    : isNaming
      ? 'stage.howNames'
      : tool === 'mark' && isSaved
        ? 'stage.howMarkSaved'
        : HOW[tool]
  return (
    <div data-tool-line={tool} className={cn(LINE, wraps && 'h-auto min-h-8 py-1.5')}>
      {/* ToolLineSaid is what a screen reader hears */}
      <span aria-hidden data-tool-name="" className="flex-none font-medium text-ink">
        {t(label)}
      </span>
      <Tag aria-hidden tone="you" className="flex-none">
        {isNaming ? '@' : keys[0]}
      </Tag>
      <span aria-hidden data-tool-how="" className={cn('min-w-0 text-ink-2', wraps ? 'whitespace-normal' : 'truncate')}>
        {t(path ? 'stage.howPathDrawn' : how)}
      </span>
      {path && (
        /* takes the pointer for a button that is off: the press would add a point under it */
        <span className="pointer-events-auto flex flex-none items-center">
          <Button
            size="sm"
            variant="primary"
            className="px-2 in-data-short:px-1 disabled:bg-ink/12"
            disabled={!path.canFinish}
            onClick={path.onFinish}
          >
            {t('stage.finish')}
          </Button>
          <Button
            size="sm"
            variant="bare"
            className="px-2 text-ink in-data-short:px-1 in-data-short:md:px-1 hover:bg-ink/12"
            onClick={path.onCancel}
          >
            {t('common.cancel')}
          </Button>
        </span>
      )}
    </div>
  )
}

/** What a pin in the hand does, over whatever tool is in use. */
export function PinLine() {
  const t = useT()
  return (
    <div data-pin-line="" className={cn(LINE, 'h-auto min-h-8 py-1.5 whitespace-normal')}>
      {t('stage.howMovePin')}
    </div>
  )
}

export const IDEAS_LINE_ID = 'two-ideas-how'

/** The keys of the card of two ideas, which names this line for a screen reader. */
export function IdeasLine({ canEdit }: { canEdit: boolean }) {
  const t = useT()
  return (
    <div data-ideas-line="" className={cn(LINE, 'h-auto min-h-8 py-1.5')}>
      <span className="flex-none font-medium text-ink">{t('stage.twoIdeas')}</span>
      <Tag tone="you" className="flex-none">
        Tab
      </Tag>
      <span id={IDEAS_LINE_ID} className="min-w-0 whitespace-normal text-ink-2">
        {t(canEdit ? 'stage.howTwoIdeas' : 'stage.howTwoIdeasLook')}
      </span>
    </div>
  )
}

/** What one can do with the guide in the hand, in the place and the look of a tool's line. The words
 *  are all there: they take a second line where the room is short. */
export function GuideLine() {
  const t = useT()
  return (
    <div data-guide-line="" className={cn(LINE, 'h-auto min-h-8 py-1.5')}>
      <span className="min-w-0 whitespace-normal">{t('stage.guideHow', { key: ALT_KEY.replace('+', '') })}</span>
    </div>
  )
}

/** What somebody who can only comment may do, in the place and the look of a tool's
 *  line. Its cross alone takes the pointer. */
export function CommentLine({ onDismiss }: { onDismiss: () => void }) {
  const t = useT()
  return (
    <div data-comment-line="" className={LINE}>
      {/* AccessNoteSaid is what a screen reader hears */}
      <span aria-hidden className="flex-none font-medium text-ink">
        {t('canvas.commentLine')}
      </span>
      <span aria-hidden data-comment-how="" className="min-w-0 truncate text-ink-2">
        {t('canvas.commentLineHow')}
      </span>
      <IconButton
        size="sm"
        aria-label={t('canvas.dismissBanner')}
        className="pointer-events-auto hover:bg-ink/12"
        onClick={onDismiss}
      >
        <XIcon size="rail" />
      </IconButton>
    </div>
  )
}

/** The same words for a screen reader. The region is always there and follows the
 *  tool alone, so they are said once, when the tool changes. */
export function ToolLineSaid({ tool }: { tool: ToolWithLine | null }) {
  const t = useT()
  const meta = TOOLS.find(({ id }) => id === tool)
  const isPointing = usePointAgain((s) => s.id !== null)
  return (
    <p role="status" data-tool-said="" className="sr-only">
      {tool && meta && `${t(meta.label)}, ${meta.keys[0]}. ${t(isPointing ? 'stage.howPointAgain' : HOW[tool])}`}
    </p>
  )
}
