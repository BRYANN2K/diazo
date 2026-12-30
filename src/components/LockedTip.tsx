import { rotatedBounds } from '../../shared/frameRotation'
import type { Frame } from '../../shared/types'
import { useT } from '../lib/i18n'

/* screen px between the tip and the corner of its frame */
const AIR = 6

/** Over a locked frame, why a press does nothing there and the two ways to unlock it. It is in
 *  the frame's top right corner, or as near to it as the room between the columns lets it be.
 *  Drawn in the Stage's label layer, in screen px. */
export function LockedTip({ frame }: { frame: Frame }) {
  const t = useT()
  const { x, y, width } = rotatedBounds(frame, frame.rotation ?? 0)
  const start = `var(--chrome-left, 0px) + ${AIR}px`
  return (
    <div
      data-locked-tip=""
      className="absolute flex justify-end"
      style={{
        left: `calc(${start})`,
        /* as far as the corner, and never less than the words take */
        width: `calc(min(var(--vx, 0px) + ${x + width}px * var(--zoom, 1), 100% - var(--chrome-right, 0px)) - ${AIR}px - (${start}))`,
        minWidth: 'max-content',
        top: `max(calc(var(--vy, 0px) + ${y}px * var(--zoom, 1)), var(--chrome-top, 0px))`,
        marginTop: AIR,
      }}
    >
      <span
        role="tooltip"
        className="min-h-6 rounded-row on-black px-2 py-[3.5px] text-caption whitespace-nowrap text-ink"
      >
        {t('stage.lockedTip')}
      </span>
    </div>
  )
}
