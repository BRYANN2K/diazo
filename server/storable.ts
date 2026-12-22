/**
 * Text as Postgres takes it. A page, a model or a cut in the middle of an
 * emoji can give characters `jsonb` refuses, and one of them is enough to lose
 * the whole value.
 */

/** In JSON text, an escaped NUL or an escaped half of a surrogate pair (a
 *  whole pair is never escaped), after an even number of backslashes. */
const UNSTORABLE = /(?<!\\)((?:\\\\)*)\\u(?:(0000)|d[89a-f][0-9a-f]{2})/g

/** The same value with every string well formed: NUL dropped, half a character
 *  replaced by U+FFFD. */
export function storable<T>(value: T): T {
  const text = JSON.stringify(value)
  if (text === undefined || text.search(UNSTORABLE) < 0) return value
  return JSON.parse(
    text.replace(UNSTORABLE, (_all, before: string, nul?: string) => before + (nul ? '' : '\ufffd')),
  ) as T
}

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** The first `max` units of a text at most, never ending inside a character: an
 *  emoji is kept whole or left out. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text
  let end = 0
  for (const { index, segment } of characters.segment(text)) {
    if (index + segment.length > max) break
    end = index + segment.length
  }
  return text.slice(0, end)
}
