/* Where the words of one dictation go in a draft that somebody may be typing in
   meanwhile. The recogniser gives back all it heard each time, and changes its mind
   about the last words, so they are written over and over in one place. */

export interface Heard {
  /** the draft with the words in it */
  draft: string
  /** the words, and where they start */
  at: number
  words: string
  /** how many words of the session are the person's own now, and are not written again */
  settled: number
}

const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length

/** The place of the words in a draft that somebody has just changed: told of each change,
 *  it is one change at a time. What is typed before the words moves them, after them does
 *  not. Typed among them, they are the person's own: what is said from here on goes at
 *  the end. */
export function follow(last: Heard, draft: string): Heard {
  const { at, words } = last
  if (draft.startsWith(last.draft.slice(0, at + words.length))) return { ...last, draft }
  const tail = last.draft.slice(at)
  if (draft.endsWith(tail)) return { ...last, draft, at: draft.length - tail.length }
  return { draft, at: draft.length, words: '', settled: last.settled + countWords(words) }
}

/** The draft once `said`, all that this session heard, is in it. `last` is what the
 *  call before gave, or null for the first words: they go after what is there. */
export function hear(last: Heard | null, draft: string, said: string): Heard {
  const now = last ? follow(last, draft) : { draft, at: draft.length, words: '', settled: 0 }
  const words = said.split(/\s+/).filter(Boolean).slice(now.settled).join(' ')
  const before = draft.slice(0, now.at)
  const gap = words && !now.words && before && !/\s$/.test(before) ? ' ' : ''
  return {
    ...now,
    draft: before + gap + words + draft.slice(now.at + now.words.length),
    at: now.at + gap.length,
    words,
  }
}

/** Where a caret of the draft from before stands in the new one: a caret right after
 *  the words stays after them. */
export function moveCaret(caret: number, before: { at: number; words: string }, after: Heard): number {
  const end = before.at + before.words.length
  if (caret >= end) return caret + (after.at + after.words.length - end)
  return Math.min(caret, after.at + after.words.length)
}
