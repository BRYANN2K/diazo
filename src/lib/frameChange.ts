/**
 * What changed between two states of a frame, told from their HTML alone: the
 * words that came, went or are said differently, else its size, else its look.
 * Nothing is guessed: a change that has no words to it says just that.
 */
import type { FrameSide } from './framePair'
import type { Translate } from './i18n'

export type FrameChange =
  | { of: 'words'; added: readonly string[]; removed: readonly string[] }
  | { of: 'size'; width: number; height: number }
  | { of: 'look' }
  | { of: 'nothing' }

/** What a page holds that nobody reads on it. */
const UNREAD = 'script, style, template, noscript, title, desc, select, [hidden], [aria-hidden="true"]'
/** Marks inside a word or a sentence: they part nothing. */
const INLINE = 'a, abbr, b, bdi, bdo, cite, code, del, em, i, ins, kbd, mark, q, s, small, strong, sub, sup, u, wbr'
const FIELD = 'input:not([type=hidden], [type=checkbox], [type=radio], [type=password]), textarea'

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Words, and not a rule, a bullet or a picture made of characters. */
function isRead(text: string): boolean {
  const letters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
  return letters > 0 && letters * 2 >= text.replace(/\s/g, '').length
}

/** All an element says, a space kept between what stands apart in it. */
function wordsOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? ''
  if (!(node instanceof Element) || node.matches(UNREAD)) return ''
  const apart = node.matches(INLINE) ? '' : ' '
  return apart + [...node.childNodes].map(wordsOf).join('') + apart
}

/** The texts of a page in its order. A line with a bold word in it is one. */
function textsOf(html: string): string[] {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  const texts: string[] = []
  const say = (text: string) => {
    const words = tidy(text)
    if (isRead(words)) texts.push(words)
  }
  const visit = (el: Element) => {
    if (el.matches(UNREAD)) return
    if (el.matches(FIELD)) return say(el.getAttribute('value') || el.getAttribute('placeholder') || '')
    const speaks = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && tidy(node.nodeValue ?? ''))
    if (speaks) return say(wordsOf(el))
    for (const child of el.children) visit(child)
  }
  visit(body)
  return texts
}

/** What `texts` says that `others` does not, once each. */
function without(texts: readonly string[], others: readonly string[]): string[] {
  const left = new Map<string, number>()
  for (const text of others) left.set(text, (left.get(text) ?? 0) + 1)
  const extra = texts.filter((text) => {
    const count = left.get(text) ?? 0
    if (count) left.set(text, count - 1)
    return !count
  })
  return [...new Set(extra)]
}

export function frameChange(before: FrameSide, after: FrameSide): FrameChange {
  const resized = before.width !== after.width || before.height !== after.height
  const size: FrameChange = { of: 'size', width: Math.round(after.width), height: Math.round(after.height) }
  if (before.html === after.html) return resized ? size : { of: 'nothing' }
  const was = textsOf(before.html)
  const is = textsOf(after.html)
  const added = without(is, was)
  const removed = without(was, is)
  if (added.length || removed.length) return { of: 'words', added, removed }
  return resized ? size : { of: 'look' }
}

/** The longest a text is quoted: the rest of it is on the frame. */
const QUOTE_MAX = 44

function cut(text: string): string {
  if (text.length <= QUOTE_MAX) return text
  const head = text.slice(0, QUOTE_MAX - 1)
  const word = head.lastIndexOf(' ')
  return `${(word > QUOTE_MAX / 2 ? head.slice(0, word) : head).replace(/[\s,;:.]+$/, '')}…`
}

function quoted(texts: readonly string[], t: Translate): string {
  const [first = '', second = ''] = texts.map(cut)
  if (texts.length === 1) return t('panels.runFrameText', { text: first })
  if (texts.length === 2) return t('panels.runFrameTexts', { first, second })
  return t('panels.runFrameTextsMore', { text: first, count: texts.length - 1 })
}

/** The change in one line: "Adds “Monthly” and “Yearly · save 20%”". */
export function changeWords(change: FrameChange, t: Translate): string {
  switch (change.of) {
    case 'words':
      if (!change.added.length) return t('panels.runFrameRemoves', { texts: quoted(change.removed, t) })
      return t(change.removed.length ? 'panels.runFrameSays' : 'panels.runFrameAdds', {
        texts: quoted(change.added, t),
      })
    case 'size':
      return t('panels.runFrameSize', { width: change.width, height: change.height })
    case 'look':
      return t('panels.runFrameLook')
    case 'nothing':
      return t('panels.runFrameSame')
  }
}
