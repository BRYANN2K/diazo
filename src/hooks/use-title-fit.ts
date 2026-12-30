import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { useStore } from '../lib/store'
import {
  checksFit,
  titleLevel,
  type ChecksFit,
  type TitleLevel,
  type TitlePart,
  type TitleSizes,
} from '../lib/titleFit'

/* a font that lands changes the width of every word: counted once for all the lines */
const lines = new Set<() => void>()
let fontLoads = 0
function fontsLanded() {
  fontLoads++
  for (const changed of lines) changed()
}
function onFonts(changed: () => void): () => void {
  const fonts = 'fonts' in document ? document.fonts : null
  if (lines.size === 0) fonts?.addEventListener('loadingdone', fontsLanded)
  lines.add(changed)
  return () => {
    lines.delete(changed)
    if (lines.size === 0) fonts?.removeEventListener('loadingdone', fontsLanded)
  }
}

/** What a part of the line says of itself to the fit: spread on its element. */
export function titlePart({ mark, leaves }: { mark?: number; leaves?: TitleLevel } = {}) {
  return { 'data-title-part': '', 'data-mark': mark, 'data-leaves': leaves }
}

/* offsetWidth is in the line's own px, which are screen px: the line undoes the zoom */
function sizesOf(line: HTMLElement): TitleSizes {
  const width = (selector: string) => line.querySelector<HTMLElement>(selector)?.offsetWidth ?? 0
  return {
    name: line.querySelector('[data-frame-name]')?.scrollWidth ?? 0,
    parts: [...line.querySelectorAll<HTMLElement>('[data-title-part]')].map((el): TitlePart => {
      const { mark, leaves } = el.dataset
      return {
        full: el.offsetWidth,
        mark: mark ? Number(mark) : el.offsetWidth,
        ...(leaves ? { leaves: Number(leaves) as TitleLevel } : {}),
      }
    }),
    checks: width('[data-checks=full]'),
    checksShort: width('[data-checks=short]'),
  }
}

export interface TitleFit {
  measure: (line: HTMLElement | null) => void
  /** true while everything has to be drawn in full, before the browser paints */
  measuring: boolean
  level: TitleLevel
  checks: ChecksFit
}

/**
 * How far the title line of a frame folds. It is measured in full once for each
 * `content`, before paint; from then on a zoom or a resize is arithmetic, and
 * the line renders again only when it crosses a level.
 */
export function useTitleFit(content: string, frameWidth: number): TitleFit {
  const [line, measure] = useState<HTMLElement | null>(null)
  const fonts = useSyncExternalStore(onFonts, () => fontLoads)
  const key = `${content}|${fonts}`
  const [read, setRead] = useState<{ key: string; sizes: TitleSizes } | null>(null)
  const sizes = read?.key === key ? read.sizes : null

  useLayoutEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- folds after measuring the DOM, before paint
    if (line && !sizes) setRead({ key, sizes: sizesOf(line) })
  }, [line, sizes, key])

  const level = useStore((s) => (sizes ? titleLevel(sizes, frameWidth * s.viewport.zoom) : 0))
  const checks = useStore((s) => (sizes ? checksFit(sizes, frameWidth * s.viewport.zoom) : 'none'))
  return { measure, measuring: !sizes, level, checks }
}
