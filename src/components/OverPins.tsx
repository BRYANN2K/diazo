import { useContext, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import type { Frame } from '../../shared/types'
import { PinLayer } from './PinLayer'
import { cn } from '@/lib/utils'

/** The box of a frame in the layer of the pins. That layer is over every frame, so what stands
 *  in a frame and has to stay over a pin is drawn here, at its rank among them. */
export function OverPins({ frame, rank, className, ...props }: ComponentProps<'div'> & { frame: Frame; rank: number }) {
  const layer = useContext(PinLayer)
  if (!layer) return null
  const { x, y, width, height, rotation } = frame
  return createPortal(
    <div
      {...props}
      className={cn('pointer-events-none absolute', className)}
      style={{
        left: x,
        top: y,
        width,
        height,
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
        zIndex: rank,
      }}
    />,
    layer,
  )
}
