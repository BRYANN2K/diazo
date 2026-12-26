import type { RunState } from '../../shared/runs'

/** The words that say where a run stands, wherever they are written: what waits
 *  for an answer is a tag, black on yellow, finished work that waits for a look is ink
 *  on a fill, a failure is in danger, and the rest keeps the ink around it. */
export function runTone(state: RunState): string {
  if (state === 'needs_input') return 'bg-you px-1 font-label text-on-mark'
  if (state === 'needs_review') return 'bg-fill-2 px-1 text-ink'
  return state === 'failed' ? 'text-danger' : ''
}
