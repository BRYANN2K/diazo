import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { FrameSides } from '@/hooks/use-frame-sides'
import { cn } from '@/lib/utils'
import { fitLarge } from '../lib/framePair'
import { useT } from '../lib/i18n'
import { isRead, LEFT_EDGE, NoPicture, sidesOf, StillFrame } from './FramePair'
import { Modal, ModalActions, ModalTitle } from './ui/modal'
import { Skeleton } from './ui/skeleton'

/** The widest the dialog gets, and what it keeps of the window around it. */
const WIDEST = 1400
const MARGIN = 24
/** Its own edges, title, words over the pictures and foot: what is left of
 *  its height is theirs. */
const EDGES = { width: 48, height: 158 }
const CAPTION = 24
const GAP = 16

const onResize = (changed: () => void) => {
  window.addEventListener('resize', changed)
  return () => window.removeEventListener('resize', changed)
}
const windowSize = () => `${window.innerWidth} ${window.innerHeight}`

/** What the pictures may take of the window: the dialog is as tall as Modal
 *  lets it be. */
function useRoom() {
  const [width = 0, height = 0] = useSyncExternalStore(onResize, windowSize).split(' ').map(Number)
  return {
    width: Math.max(160, Math.min(WIDEST, width - MARGIN) - EDGES.width),
    height: Math.max(160, height - (width < 640 ? MARGIN : 96) - EDGES.height),
  }
}

/** Two boxes that scroll as one, however long each page is. */
function useScrollTogether() {
  const boxes = useRef(new Set<HTMLElement>())
  /** where a box was put by the other, so that it does not answer */
  const put = useRef(new WeakMap<HTMLElement, number>())
  const box = useCallback((node: HTMLElement | null) => {
    if (!node) return undefined
    boxes.current.add(node)
    return () => void boxes.current.delete(node)
  }, [])
  const onScroll = useCallback(({ currentTarget: from }: React.UIEvent<HTMLElement>) => {
    if (put.current.get(from) === from.scrollTop) return
    put.current.delete(from)
    for (const other of boxes.current) {
      if (other === from) continue
      other.scrollTo(0, from.scrollTop)
      put.current.set(other, other.scrollTop)
    }
  }, [])
  return { box, onScroll }
}

export interface CompareFramesProps {
  name: string
  /** what changed, in words */
  about: string
  sides: FrameSides
  pending: boolean
  onClose: () => void
  /** the ways to decide, the main one last */
  children?: ReactNode
}

/** A frame before and after, as large as the window lets them be: beside each
 *  other, or one above the other where that draws them bigger. */
export function CompareFrames({ name, about, sides, pending, onClose, children }: CompareFramesProps) {
  const t = useT()
  const room = useRoom()
  const together = useScrollTogether()
  const [opened] = useState(() => document.activeElement)
  const shown = sidesOf(sides, false)
  const { scale, stacked, boxes } = fitLarge(
    shown.map(({ side }) => side).filter(isRead),
    { width: room.width, height: room.height - CAPTION },
    { beside: GAP, above: GAP + CAPTION },
  )
  const spare = boxes[0] ?? { width: Math.min(480, room.width), height: Math.min(300, room.height) }
  let drawn = 0
  return (
    <Modal
      data-frame-compare=""
      aria-describedby={undefined}
      className="w-auto max-w-[min(1400px,calc(100vw-24px))] min-w-[min(440px,calc(100vw-24px))]"
      onClose={onClose}
      onOpenAutoFocus={(event) => {
        /* it is opened to look: no key decides before the person reaches for it */
        event.preventDefault()
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
      }}
      onCloseAutoFocus={(event) => {
        /* back on the picture that opened it, which is not a dialog's trigger */
        if (!(opened instanceof HTMLElement) || !opened.isConnected) return
        event.preventDefault()
        opened.focus()
      }}
    >
      {/* as wide as the pictures, never wider for a long name */}
      <div className="w-0 min-w-full">
        <ModalTitle title={about ? `${name} · ${about}` : name} className="truncate" context={about}>
          {name}
        </ModalTitle>
      </div>
      <div className={cn('mt-3 flex justify-center gap-4', stacked ? 'flex-col items-center' : 'items-start')}>
        {shown.map(({ side, after }) => {
          const { width, height } = side ? boxes[drawn++]! : spare
          const label = t(after ? 'replay.after' : 'replay.before')
          const goesOn = !!side && side.height * scale > height + 1
          return (
            <figure key={label} data-frame-side={after ? 'after' : 'before'} className="m-0 flex flex-none flex-col">
              <figcaption className="h-6 text-meta text-ink-3">{label}</figcaption>
              <div
                ref={together.box}
                {...(goesOn ? { tabIndex: 0, role: 'group', 'aria-label': label } : {})}
                onScroll={together.onScroll}
                className={cn(
                  'overflow-x-hidden overflow-y-auto overscroll-contain rounded-row bg-fill',
                  after && pending ? LEFT_EDGE : 'shadow-ring',
                )}
                style={{ width, height }}
              >
                {side && <StillFrame side={side} scale={scale} title={label} plays />}
                {side === undefined && <Skeleton className="size-full rounded-none" />}
                {side === null && <NoPicture label={t('panels.runFrameNoPicture')} />}
              </div>
            </figure>
          )
        })}
      </div>
      {children && <ModalActions className="mt-4">{children}</ModalActions>}
    </Modal>
  )
}
