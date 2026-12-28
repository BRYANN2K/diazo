/**
 * What the title line of a frame shows at a given width. The line is as wide as
 * its frame on the screen, so it folds as one zooms out, in this order: the name
 * is cut, each word becomes its mark, then the marks of a synced and of a GitHub
 * frame leave, the lock, the count of what to keep, the count of the ideas, and
 * last the name. The shape of the status is never part of what leaves.
 */
export const TITLE_LEVEL = { words: 0, marks: 1, noSource: 2, noLock: 3, noKeep: 4, noIdea: 5, noName: 6 } as const
export type TitleLevel = (typeof TITLE_LEVEL)[keyof typeof TITLE_LEVEL]

/** One thing of the line, measured in screen px. */
export interface TitlePart {
  /** its width with its words */
  full: number
  /** its width once its words are a mark; the same for what has no words */
  mark: number
  /** the level it leaves at; unset, it stays */
  leaves?: TitleLevel
}

export interface TitleSizes {
  name: number
  parts: readonly TitlePart[]
  /** the words of the checks under the pointer, and their short form; 0 for none */
  checks: number
  checksShort: number
}

export type ChecksFit = 'full' | 'short' | 'none'

export const TITLE_GAP = 8
/** The room a `RowMark` takes, its edge included. */
export const ROW_MARK = 10
/* what a cut name keeps: about five letters before a word folds, three before a
   mark leaves, and one before the name itself goes */
const NAME_LEAST = { beforeWords: 44, beforeMarks: 28, last: 16 }
const LEVELS = Object.values(TITLE_LEVEL)

/* below this zoom frames get smaller than the line over them; from it up, each has its line */
const EVERY_LINE_FROM = 0.08
/* the line and its gap over the frame, and the least that shows a square and a shape */
const LINE_ROOM = { width: 26, height: 22 }

/** Whether the line over a frame is drawn. A frame lower than its line would
 *  have the line of the frame under it across its own, so there the line goes:
 *  no two of them ever lie on each other below 8%. */
export function hasTitleLine(frame: { width: number; height: number }, zoom: number): boolean {
  if (zoom >= EVERY_LINE_FROM) return true
  return frame.width * zoom >= LINE_ROOM.width && frame.height * zoom >= LINE_ROOM.height
}

function widthAt({ name, parts }: TitleSizes, level: TitleLevel): number {
  const least =
    level === TITLE_LEVEL.words
      ? NAME_LEAST.beforeWords
      : level < TITLE_LEVEL.noIdea
        ? NAME_LEAST.beforeMarks
        : NAME_LEAST.last
  const widths = [
    ...(level < TITLE_LEVEL.noName ? [Math.min(name, least)] : []),
    ...parts
      .filter((part) => part.leaves === undefined || level < part.leaves)
      .map((part) => (level === TITLE_LEVEL.words ? part.full : part.mark)),
  ]
  return widths.reduce((sum, width) => sum + width, 0) + TITLE_GAP * Math.max(0, widths.length - 1)
}

/** The first level at which everything left fits in `width`. */
export function titleLevel(sizes: TitleSizes, width: number): TitleLevel {
  return LEVELS.find((level) => widthAt(sizes, level) <= width) ?? TITLE_LEVEL.noName
}

/** Whether the words of the checks have room beside everything else, without a cut. */
export function checksFit(sizes: TitleSizes, width: number): ChecksFit {
  if (!sizes.checks) return 'none'
  const room = width - widthAt(sizes, titleLevel(sizes, width)) - TITLE_GAP
  if (sizes.checks <= room) return 'full'
  return sizes.checksShort <= room ? 'short' : 'none'
}
