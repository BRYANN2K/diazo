import { useEffect, useRef } from 'react'
import { useReducedMotion } from '@/lib/motion'
import { cn } from '@/lib/utils'
import {
  createJellyClock,
  JellyField,
  jellyOptions,
  pickPalette,
  shouldAnimate,
  type JellyClock,
  type JellyLayer,
  type JellyPaletteName,
  type JellySpec,
  type JellyVariant,
} from './jellyField'
import { useDocumentDark } from './useDocumentDark'

export interface AsciiJellyfishProps {
  /** `hero`: a background field of jellies rising slowly (Sign in, Home).
   *  `mini`: one jelly of dots pulsing in place (an avatar, an indicator). */
  variant?: JellyVariant
  /** hero: how many jellies share the field (5) */
  count?: number
  /** hero: glyph grid density, 1 = a 7x11px cell, 2 halves it (1) */
  density?: number
  /** hero: a jelly's base radius in px (90) */
  size?: number
  /** hero: the share of violet jellies (0.2) */
  violet?: number
  /** the same seed draws the same field on every load (7) */
  seed?: number
  /** hero: horizontal bands kept clear, as fractions of the width, e.g. the
   *  composer's column: [[0.3, 0.7]] */
  avoid?: readonly (readonly [number, number])[]
  /** hero: where the first jellies start (fractions of the field, `R` in px),
   *  in place of the seeded shoal; they rise and come back as usual */
  jellies?: readonly JellySpec[]
  /** force a palette; by default it follows the theme (`.dark` on <html>) */
  palette?: JellyPaletteName
  /** hold one still frame, as under reduced motion */
  still?: boolean
  className?: string
}

/* One clock for every field on the page (see createJellyClock). */
let sharedClock: JellyClock | null = null
function clock(): JellyClock {
  sharedClock ??= createJellyClock({
    request: (callback) => window.requestAnimationFrame(callback),
    cancel: (handle) => window.cancelAnimationFrame(handle),
  })
  return sharedClock
}

function makeLayer(width: number, height: number): JellyLayer | null {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  return ctx ? { image: canvas, ctx } : null
}

/**
 * The agent's living signature: an ASCII jellyfish field drawn into a canvas
 * that fills its box. It owns the canvas: sized to its box and the device
 * pixel ratio (ResizeObserver), drawn at most 30 times a second on one shared
 * clock, paused while the tab is hidden or the canvas is off screen, and a
 * single still frame under reduced motion. Decorative: hidden from assistive
 * tech. `data-jelly-state` says whether it is running, paused or still.
 *
 * Cyan life is the agent's colour: show a jellyfish only where the agent is
 * (its working indicator, its avatar, the hero of Sign in and Home).
 */
export function AsciiJellyfish({
  variant = 'hero',
  count,
  density,
  size,
  violet,
  seed,
  avoid,
  jellies,
  palette,
  still = false,
  className,
}: AsciiJellyfishProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const dark = useDocumentDark()
  const reducedMotion = useReducedMotion()
  const paletteName = pickPalette({ dark, palette })
  const avoidKey = JSON.stringify(avoid ?? [])
  const jelliesKey = JSON.stringify(jellies ?? [])

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const bands = JSON.parse(avoidKey) as [number, number][]
    const placed = JSON.parse(jelliesKey) as JellySpec[]
    let field: JellyField | null = null
    let fieldWidth = 0
    let onScreen = true
    let unsubscribe: (() => void) | null = null
    let alive = true

    const draw = () => field?.render(ctx)
    const fit = () => {
      const box = canvas.getBoundingClientRect()
      if (box.width < 1 || box.height < 1) return
      /* the mini jelly is drawn to its box, so a new width is a new jelly */
      if (!field || (variant === 'mini' && Math.round(box.width) !== fieldWidth)) {
        fieldWidth = Math.round(box.width)
        const options = jellyOptions({
          variant,
          palette: paletteName,
          width: box.width,
          count,
          density,
          size,
          violet,
          seed,
          avoid: bands,
          jellies: placed,
        })
        field = new JellyField(options, makeLayer)
      }
      field.resize(box.width, box.height, window.devicePixelRatio || 1)
      const bitmap = field.bitmap
      if (canvas.width !== bitmap.width) canvas.width = bitmap.width
      if (canvas.height !== bitmap.height) canvas.height = bitmap.height
      draw()
    }
    const sync = () => {
      const held = reducedMotion || still
      const run = !!field && shouldAnimate({ reducedMotion: held, hidden: document.hidden, onScreen })
      canvas.dataset.jellyState = run ? 'running' : held ? 'still' : 'paused'
      if (run && !unsubscribe)
        unsubscribe = clock().subscribe((dt) => {
          field?.advance(dt)
          draw()
        })
      else if (!run && unsubscribe) {
        unsubscribe()
        unsubscribe = null
      }
    }

    fit()
    sync()
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => (fit(), sync())) : null
    resize?.observe(canvas)
    const visible =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            onScreen = entries[entries.length - 1]?.isIntersecting ?? true
            sync()
          })
        : null
    visible?.observe(canvas)
    document.addEventListener('visibilitychange', sync)
    /* the glyphs are Geist Mono: redraw once it has loaded */
    void document.fonts?.ready.then(() => {
      if (alive) draw()
    })
    return () => {
      alive = false
      unsubscribe?.()
      resize?.disconnect()
      visible?.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [variant, count, density, size, violet, seed, avoidKey, jelliesKey, paletteName, reducedMotion, still])

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-jelly={variant}
      data-jelly-palette={paletteName}
      className={cn('block size-full', className)}
    />
  )
}
