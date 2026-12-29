const MAX_REASON_CHARS = 160
const HIDDEN = '…'

/** What the desktop shell says when the CLI gave no reason (`run_cli` in
 *  desktop/src-tauri/src/claude.rs). */
const NO_REASON = /^Claude (did not complete the task|exited without a result)\b/

/** A key by its name or its shape, an address, or a run of characters too long to be a word. */
const SECRETS =
  /\b(?:bearer|basic)\s+\S+|\b(?:sk|pk|gh[a-z]|xox[a-z])[-_][\w-]+|\beyJ[\w.-]+|\S+@\S+\.\w+|(?!claude-)\b(?=[\w+=-]*\d)[\w+=-]{24,}/gi

/** `/login` is a command and `and/or` two words: a path has two slashes, a home
 *  folder, a backslash, or a file name after its slash. */
const isPath = (word: string) => /\\|^~\/|\/.*\/|\/.*\.\w+$/.test(word) && !/^[\d/]+$/.test(word)

/** One path may hold spaces ("Application Support"): it goes on to the last word
 *  with a slash, unless a sign ends it before. */
function withoutPaths(sentence: string): string {
  const words = sentence.split(' ')
  const kept: string[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    if (!isPath(word.replace(/^["'`(]+|["'`),.:;!?]+$/g, ''))) {
      kept.push(word)
      continue
    }
    let end = i
    for (let next = i; next < words.length; next++) {
      if (/[\\/]/.test(words[next]!)) end = next
      if (/["'`),:;]$/.test(words[next]!)) break
    }
    kept.push(HIDDEN + (/[),:;.!?]+$/.exec(words[end]!)?.[0] ?? ''))
    i = end
  }
  return kept.join(' ')
}

/** An API error comes with its JSON: the message in it is the part to read. */
function withoutJson(line: string): string {
  const start = line.search(/[{[]\s*["{]/)
  if (start < 0) return line
  const message = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(line)?.[1] ?? ''
  return `${line.slice(0, start)}${message.replace(/\\./g, ' ')}`
}

/**
 * Why Claude Code says it failed, as one short sentence for a card that everybody
 * on the canvas reads: no key, no address, no path of the person's computer.
 * Undefined when it gave no reason.
 */
export function cliFailure(text: string): string | undefined {
  const line = text
    .split('\n')
    .map((part) => part.trim())
    .find(Boolean)
  if (!line || NO_REASON.test(line)) return undefined
  const said = withoutJson(line)
    /* "usage limit reached|1767020400": the hour it ends, for a program */
    .replace(/\|\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const [sentence = ''] = said.split(/(?<=[.!?])\s/, 1)
  const clean = withoutPaths(sentence.replace(SECRETS, HIDDEN)).trim()
  if (!/\p{L}{2}/u.test(clean)) return undefined
  if (clean.length > MAX_REASON_CHARS) return `${clean.slice(0, MAX_REASON_CHARS - 1).trimEnd()}…`
  return /[.!?…]$/.test(clean) ? clean : `${clean}.`
}
