import { useEffect, useRef } from 'react'
import { useReducedMotion } from '@/lib/motion'
import { cn } from '@/lib/utils'
import {
  createJellyClock,
  createJellyTurns,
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
   *  `mini`: one jelly of dots pulsing in place (an avatar, an indicator).
   *  `sketch`: two small jellies over the sketch of a frame an agent is about
   *  to fill; of all of them on the page, only the first on screen moves. */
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
  /** the field's own size, for a canvas inside something scaled: the field
   *  keeps this size whatever the canvas measures on screen */
  box?: { width: number; height: number }
  /** with `box`: how many screen pixels one of its pixels takes */
  scale?: number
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

/* One moving sketch at a time, whatever number of agents is at work. */
const sketchTurns = createJellyTurns()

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
  box,
  scale = 1,
  className,
}: AsciiJellyfishProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  /* what the effect below reads when it fits the canvas, and that fit: a new
     scale redraws the field sharper, it does not start another one */
  const scaleNow = useRef(scale)
  const refit = useRef<(() => void) | null>(null)
  const dark = useDocumentDark()
  const reducedMotion = useReducedMotion()
  const paletteName = pickPalette({ dark, palette })
  const avoidKey = JSON.stringify(avoid ?? [])
  const jelliesKey = JSON.stringify(jellies ?? [])
  const { width: boxWidth, height: boxHeight } = box ?? {}

  useEffect(() => {
    scaleNow.current = scale
    refit.current?.()
  }, [scale])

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
      const boxed = boxWidth !== undefined && boxHeight !== undefined
      const area = boxed ? { width: boxWidth, height: boxHeight } : canvas.getBoundingClientRect()
      if (area.width < 1 || area.height < 1) return
      /* the mini jelly is drawn to its box, so a new width is a new jelly */
      if (!field || (variant === 'mini' && Math.round(area.width) !== fieldWidth)) {
        fieldWidth = Math.round(area.width)
        const options = jellyOptions({
          variant,
          palette: paletteName,
          width: area.width,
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
      const pixelRatio = window.devicePixelRatio || 1
      field.resize(area.width, area.height, boxed ? pixelRatio * scaleNow.current : pixelRatio)
      const bitmap = field.bitmap
      if (canvas.width !== bitmap.width) canvas.width = bitmap.width
      if (canvas.height !== bitmap.height) canvas.height = bitmap.height
      draw()
    }
    const sync = () => {
      const held = reducedMotion || still
      const able = !!field && shouldAnimate({ reducedMotion: held, hidden: document.hidden, onScreen })
      if (!able) sketchTurns.leave(sync)
      const run = able && (variant !== 'sketch' || sketchTurns.ask(sync))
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
    refit.current = fit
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
      refit.current = null
      sketchTurns.leave(sync)
      unsubscribe?.()
      resize?.disconnect()
      visible?.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [
    variant,
    count,
    density,
    size,
    violet,
    seed,
    avoidKey,
    jelliesKey,
    paletteName,
    reducedMotion,
    still,
    boxWidth,
    boxHeight,
  ])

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
