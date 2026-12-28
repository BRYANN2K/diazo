import type { CSSProperties, ReactNode } from 'react'
import { usePaper } from '../../lib/paper'
import { cn } from '@/lib/utils'

/** What is behind the head of a column. With its column under it, nothing: the
 *  head is on that paper. Over the canvas, the colour of the ground, in ink that
 *  shows there (`[data-page-colour]` in src/styles.css). */
export function useHeadGround(onColumn: boolean): { backdrop: object; style: CSSProperties } {
  const paper = usePaper()
  const over = !onColumn && paper.background
  return {
    backdrop: over ? { 'data-page-colour': '', 'data-backdrop': paper.tone } : {},
    style: {
      '--head-ground': onColumn ? 'transparent' : (paper.background ?? 'var(--ground)'),
    } as CSSProperties,
  }
}

/** One thing of the head, on the colour of what is behind the head. */
export function Ground({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span className={cn('pointer-events-auto flex h-7 min-w-0 items-center rounded-row bg-(--head-ground)', className)}>
      {children}
    </span>
  )
}
