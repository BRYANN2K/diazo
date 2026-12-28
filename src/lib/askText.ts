/**
 * What the agent writes, as the Ask panel sets it: paragraphs, headings and
 * lists, with **bold**, `code`, links and short “quotes” told apart, and, where
 * there is a box for them, tables and blocks of code. Models write a little
 * Markdown; this reads the part of it a chat line needs and leaves everything
 * else as the words it is. It never yields HTML.
 */

export type ProseSpan =
  { kind: 'text' | 'strong' | 'code' | 'quote'; text: string } | { kind: 'link'; text: string; href: string }

export type ProseBlock =
  | { kind: 'paragraph' | 'heading'; spans: ProseSpan[] }
  | { kind: 'list'; ordered: boolean; start: number; items: ProseSpan[][] }
  | { kind: 'code'; text: string }
  | { kind: 'table'; head: ProseSpan[][]; rows: ProseSpan[][][]; aligns: CellAlign[] }

export type CellAlign = 'left' | 'center' | 'right'

/** A quote longer than this is a passage, not a phrase to pick out. */
const QUOTE_MAX = 80

/* in order: `code`, **bold**, [label](address), a bare address, “a phrase”
   and "a phrase" */
const SPAN = new RegExp(
  [
    '`([^`\\n]+)`',
    '\\*\\*(?=\\S)([^*]+?)\\*\\*',
    '\\[([^\\]\\n]+)\\]\\((https?://[^\\s)]+)\\)',
    '(https?://[^\\s<>"“”]*[^\\s<>"“”.,;:!?)\\]\'’])',
    `“[^”\\n]{1,${QUOTE_MAX}}”`,
    `"[^"\\s][^"\\n]{0,${QUOTE_MAX - 1}}"`,
  ].join('|'),
  'g',
)

function spansOf(text: string): ProseSpan[] {
  const spans: ProseSpan[] = []
  let at = 0
  for (const match of text.matchAll(SPAN)) {
    if (match.index > at) spans.push({ kind: 'text', text: text.slice(at, match.index) })
    const [whole, code, strong, label, href, url] = match
    if (code !== undefined) spans.push({ kind: 'code', text: code })
    else if (strong !== undefined) spans.push({ kind: 'strong', text: strong })
    else if (href !== undefined) spans.push({ kind: 'link', text: label ?? href, href })
    else if (url !== undefined) spans.push({ kind: 'link', text: url, href: url })
    /* a phrase keeps its quotation marks */
    else spans.push({ kind: 'quote', text: whole })
    at = match.index + whole.length
  }
  if (at < text.length) spans.push({ kind: 'text', text: text.slice(at) })
  return spans
}

const HEADING = /^#{1,6}\s+(.*?)\s*#*$/
const BULLET = /^\s*[-*•]\s+(.*)$/
const NUMBER = /^\s*(\d{1,3})[.)]\s+(.*)$/

/** A stream cut in the middle of a mark: `**bol` reads as bold already, and
 *  the lone mark that opens one is not shown. */
function closed(text: string): string {
  const line = text.slice(text.lastIndexOf('\n') + 1)
  if ((line.match(/\*\*/g)?.length ?? 0) % 2 === 1)
    return /\*\*\s*$/.test(line) ? text.replace(/\*\*\s*$/, '') : `${text}**`
  if ((line.match(/`/g)?.length ?? 0) % 2 === 1) return /`\s*$/.test(line) ? text.replace(/`\s*$/, '') : `${text}\``
  return text
}

/* a block of code is between two fences: ``` or ~~~, and more of them to hold one of those */
const FENCE = /^(\s*)(`{3,}|~{3,})[^`]*$/

/** The end of the block of code that `fence` opens: a fence like it, as long or longer. */
const closes = (line: string, fence: string) => {
  const mark = line.trim()
  return mark.length >= fence.length && mark === fence.charAt(0).repeat(mark.length)
}

/** The cells of one line of a table: what is between its bars, `\|` being a bar that is written. */
function cellsOf(line: string): string[] {
  const inside = line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
  return inside.split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'))
}

const RULE = /^:?-+:?$/
/** A bar that parts two cells, not one that is written. */
const BAR = /(?<!\\)\|/

/** How many columns a table that starts on this line has, 0 when none does: its head,
 *  then a line of dashes for as many. `growing`: that line may still be on its way, and a
 *  head that starts with a bar is one already, so that no line of a table is ever shown
 *  as words first. */
function columnsAt(lines: readonly string[], at: number, growing: boolean): number {
  const head = lines[at] ?? ''
  if (!BAR.test(head)) return 0
  const columns = cellsOf(head).length
  const under = lines[at + 1]
  if (under === undefined) return growing && head.trimStart().startsWith('|') ? columns : 0
  const rules = cellsOf(under)
  if (growing && at + 2 === lines.length && /^[\s|:-]*$/.test(under) && rules.length <= columns) return columns
  return rules.length === columns && rules.every((rule) => RULE.test(rule)) ? columns : 0
}

const alignOf = (rule = ''): CellAlign => (!rule.endsWith(':') ? 'left' : rule.startsWith(':') ? 'center' : 'right')

export interface ProseOptions {
  /** more of it is on its way */
  streaming?: boolean
  /** tables and blocks of code are read as such, for a place that has a box for them */
  boxes?: boolean
}

/** The blocks of a text. */
export function proseBlocks(text: string, { streaming = false, boxes = false }: ProseOptions = {}): ProseBlock[] {
  const blocks: ProseBlock[] = []
  /* the lines of the paragraph being read; a line break inside it stays */
  let paragraph: string[] = []
  const endParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', spans: spansOf(paragraph.join('\n')) })
    paragraph = []
  }
  /* its last line may still become something else */
  const lineOpen = streaming && !/\n[^\S\n]*$/.test(text)
  const lines = (boxes || !streaming ? text : closed(text)).trim().split('\n')
  /* the first marks of a fence say nothing yet */
  if (boxes && streaming && /^\s*(`{1,2}|~{1,2})$/.test(lines.at(-1) ?? '')) lines.pop()
  /** A line that is not code: the one being written has its marks closed. */
  const lineAt = (at: number) => {
    const line = lines[at] ?? ''
    return boxes && streaming && at === lines.length - 1 ? closed(line) : line
  }

  for (let at = 0; at < lines.length; at++) {
    const [, indent = '', fence] = (boxes && FENCE.exec(lines[at]!)) || []
    if (fence) {
      endParagraph()
      const code: string[] = []
      while (++at < lines.length && !closes(lines[at]!, fence))
        code.push(lines[at]!.startsWith(indent) ? lines[at]!.slice(indent.length) : lines[at]!)
      blocks.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    const columns = boxes ? columnsAt(lines, at, streaming) : 0
    if (columns) {
      endParagraph()
      const row = (line: string) => {
        const cells = cellsOf(line)
        return Array.from({ length: columns }, (_, i) => spansOf(cells[i] ?? ''))
      }
      const head = row(lineAt(at))
      const rules = cellsOf(lines[++at] ?? '')
      const rows: ProseSpan[][][] = []
      const isRow = (line = '') => BAR.test(line) && !FENCE.test(line) && !HEADING.test(line)
      while (isRow(lines[at + 1])) rows.push(row(lineAt(++at)))
      /* a line with no bar is text, but while it is written its bar may be on its way: it
         waits for its end, so that nothing shows as text first and then enters the table */
      const next = lines[at + 1]
      if (lineOpen && at + 2 === lines.length && next?.trim() && !FENCE.test(next) && !HEADING.test(next)) at++
      blocks.push({ kind: 'table', head, rows, aligns: Array.from({ length: columns }, (_, i) => alignOf(rules[i])) })
      continue
    }
    const line = lineAt(at)
    const heading = HEADING.exec(line)
    const bullet = BULLET.exec(line)
    const number = NUMBER.exec(line)
    if (!line.trim()) {
      endParagraph()
    } else if (heading) {
      endParagraph()
      blocks.push({ kind: 'heading', spans: spansOf(heading[1] ?? '') })
    } else if (bullet || number) {
      endParagraph()
      const ordered = !bullet
      const item = spansOf((bullet ? bullet[1] : number?.[2]) ?? '')
      const last = blocks.at(-1)
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item)
      else blocks.push({ kind: 'list', ordered, start: Number(number?.[1] ?? 1), items: [item] })
    } else {
      paragraph.push(line)
    }
  }
  endParagraph()
  return blocks
}

/** The end of a text that is being written, `max` characters or a little more: it does not
 *  start inside a table or a block of code, which would read as something else. The line
 *  under a table that is still being written may be one of its rows. */
export function lastWords(text: string, max: number): string {
  const cut = text.length - max
  if (cut <= 0) return text
  let from = 0
  let fence: { mark: string; from: number } | undefined
  let table: number | undefined
  for (const line of text.split('\n')) {
    const to = from + line.length + 1
    if (fence) {
      if (closes(line, fence.mark)) {
        if (to > cut) return text.slice(fence.from)
        fence = undefined
      }
    } else {
      const mark = FENCE.exec(line)?.[2]
      if (mark) fence = { mark, from }
      const inTable = table !== undefined && (BAR.test(line) || (line.trim() && to > text.length))
      table = !mark && (inTable || line.trimStart().startsWith('|')) ? (table ?? from) : undefined
      if (to > cut)
        return fence?.from === from || table !== undefined ? text.slice(table ?? from) : `…${text.slice(cut)}`
    }
    from = to
  }
  return text.slice(fence?.from ?? cut)
}
