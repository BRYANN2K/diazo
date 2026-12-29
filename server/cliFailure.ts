const MAX_REASON_CHARS = 160
/** A reason is in the first words: no need to clean a whole log. */
const MAX_READ_CHARS = 4000
const HIDDEN = '…'

/** What the desktop shell says when the CLI gave no reason (`run_cli` in
 *  desktop/src-tauri/src/claude.rs). */
const NO_REASON = /^Claude (did not complete the task|exited without a result)\b/

/* ---- keys and addresses ---- */

const ADDRESS = /[^\s"'`<>()@]+@[^\s"'`<>()@]+\.\w+/g
const AUTHORIZATION =
  /\b(authorization["']?\s*[:=]?\s*["']?)(?:bearer|basic)\s+(?!tokens?\b)[^\s"',;]+|\b(bearer\s+(?!tokens?\b)|authorization["']?\s*[:=]\s*["']?(?!(?:bearer|basic)\b))[^\s"',;]+/gi
/** `ANTHROPIC_API_KEY=…`, `"access_token": "…"`: a name that says it holds a secret, then its value. */
const NAMED_SECRET =
  /([\w-]*(?:token|key|secret|passw(?:or)?d|pwd|credentials?|cookie|session(?:[_-]?id)?|auth)["']?)(\s*[=:]\s*)(["']?)([^\s"',;]+)/gi
/** The keys that say whose they are by how they start. */
const KNOWN_KEY =
  /\b(?:(?:sk|pk|rk|gh[a-z]|xox[a-z]|glpat|npm|hf)[-_][\w-]+|github_pat_\w+|AIza[\w-]+|ya29\.[\w-]+|eyJ[\w.-]+|A(?:KIA|SIA)[A-Z0-9]{8,})/g
const LONG_RUN = /[\w+=-]{20,}/g

/** Words stuck together, as in `ERR_MODULE_NOT_FOUND` or `AuthenticationError`: a
 *  key changes case every letter or two, or goes on longer than any word. */
function isWords(run: string): boolean {
  const words = run.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g) ?? []
  const letters = words.join('').length
  return !/\d/.test(run) && letters / words.length >= 3.5 && words.every((word) => word.length <= 18)
}

const isKey = (run: string) => !/^claude-/i.test(run) && (/\d/.test(run) ? run.length >= 24 : !isWords(run))

/** After `=` any value goes. After `:` a sentence may go on ("Invalid token: expired"),
 *  unless the name is one of a program (`api_key`). */
const isValue = (name: string, sign: string, value: string) =>
  sign.includes('=') || /[_-]|["']$/.test(name) || /[\d=]/.test(value) || !isWords(value)

const withoutSecrets = (line: string) =>
  line
    .replace(ADDRESS, HIDDEN)
    .replace(AUTHORIZATION, `$1$2${HIDDEN}`)
    .replace(KNOWN_KEY, HIDDEN)
    .replace(NAMED_SECRET, (all: string, name: string, sign: string, quote: string, value: string) =>
      value !== HIDDEN && isValue(name, sign, value) ? `${name}${sign}${quote}${HIDDEN}` : all,
    )
    .replace(LONG_RUN, (run) => (isKey(run) ? HIDDEN : run))

/* ---- paths ---- */

const OPENING = /^["'`(<[{]+/
const CLOSING = /["'`)>\]},.:;!?]+$/
const FILE_NAME = /\.[a-z]\w{0,9}(?::\d+)*$/i
/** `~/x`, `./x`, `$HOME/x`, `%TEMP%\x`, `C:\x`, `C:/x`. */
const ROOTED = /^(?:~\w*|\.{1,2}|\$\{?\w+\}?|%\w+%|[a-z]:)[\\/]/i
const STARTS_PATH = /^(?:\/|\\|\w+:\/\/)/
const COMMAND = /^\/[\w-]+$/

const bare = (word: string) => word.replace(OPENING, '').replace(CLOSING, '')

/** `/login` is a command and `and/or` two words: a path has two slashes, a root of
 *  its own, a backslash, or a file name after its slash. */
function isPath(word: string): boolean {
  if (/^[\d/]+$/.test(word)) return false
  return /\\|\/.*\//.test(word) || ROOTED.test(word) || (word.includes('/') && FILE_NAME.test(word))
}

/** What follows a path in a sentence. A verb ends it. The small words may also be in
 *  the name of a file ("Terms and Conditions.pdf"), so they end it when no file name comes after. */
const VERB =
  /^(?:is|are|was|were|has|have|had|does|do|did|not|cannot|can't|could|couldn't|failed|fails|exists?|doesn't|isn't|already|because|then|but|[A-Z][A-Z_]{3,})$/
const SMALL_WORD =
  /^(?:a|an|and|as|at|be|by|for|from|given|if|in|into|it|missing|must|no|of|on|or|permission|since|so|the|to|when|while|with|without|found|denied)$/i

/** The last word of the path that starts at `start`: a folder or a file may hold spaces. */
function endOfPath(words: readonly string[], start: number): number {
  let end = start
  let next = start
  for (; next < words.length; next++) {
    const word = bare(words[next]!)
    if (next > start) {
      if (VERB.test(word) || COMMAND.test(word) || ROOTED.test(word) || STARTS_PATH.test(word)) break
      /* the name was whole: "/a/b.json or c.json" is two of them */
      if (end === next - 1 && FILE_NAME.test(bare(words[end]!)) && SMALL_WORD.test(word)) return end
    }
    if (/[\\/]/.test(word) || FILE_NAME.test(word)) end = next
    if (/[,;:)\]}"'`]$/.test(words[next]!)) {
      next++
      break
    }
  }
  if (FILE_NAME.test(bare(words[end]!))) return end
  /* a folder: its name goes on until a word that is not of a name */
  while (end + 1 < next && !SMALL_WORD.test(bare(words[end + 1]!))) end++
  return end
}

const QUOTED = /(^|[\s(=:,[{])(["'`])(.+?)\2(?=$|[\s),.:;!?\]}])/g

/** No path of the person's computer. Where its end is not sure, more goes rather than less. */
function withoutPaths(line: string): string {
  let hidden = false
  const hide = () => {
    hidden = true
    return HIDDEN
  }
  const words = line
    .replace(QUOTED, (all: string, before: string, _quote: string, inside: string) =>
      inside.split(' ').some((word) => isPath(bare(word))) ? before + hide() : all,
    )
    .split(' ')
  const kept: string[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    if (!isPath(bare(word))) {
      kept.push(word)
      continue
    }
    /* a quote that nothing closes: the line was cut inside the path */
    const isOpen = /^[(<[{]*["'`]/.test(word) && !/["'`]/.test(word.replace(OPENING, ''))
    i = isOpen ? words.length - 1 : endOfPath(words, i)
    kept.push(hide() + (/[,:;.!?]+$/.exec(words[i]!)?.[0] ?? ''))
  }
  /* what is left of a name that a comma cut */
  return hidden ? kept.map((word) => (FILE_NAME.test(bare(word)) ? HIDDEN : word)).join(' ') : line
}

/* ---- the sentence ---- */

/** The text of a JSON string, or its letters when it is not a whole one. A
 *  backslash that stays is one of a path. */
function unquoted(inside: string): string {
  try {
    return String(JSON.parse(`"${inside}"`))
  } catch {
    return inside.replace(/\\(["\\])/g, '$1')
  }
}

/** An API error comes with its JSON, and at times one more inside: the message in
 *  it is the part to read. */
function withoutJson(line: string, depth = 0): string {
  const start = line.search(/[{[]\s*(?:["{]|$)/)
  if (start < 0) return line
  const message = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(line.slice(start))?.[1] ?? ''
  const said = unquoted(message)
  return line.slice(0, start) + (depth < 3 ? withoutJson(said, depth + 1) : said)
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
    .slice(0, MAX_READ_CHARS)
    /* "usage limit reached|1767020400": the hour it ends, for a program */
    .replace(/\|\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  /* cleaned before it is cut: a folder may have a full stop in its name */
  const clean = withoutPaths(withoutSecrets(said)).replace(/…\.(?=\s|$)/g, HIDDEN)
  const [sentence = ''] = clean.split(/(?<=[.!?])\s|(?<=…)\s(?=\p{Lu}\p{Ll})/u, 1)
  if (!/\p{L}{2}/u.test(sentence)) return undefined
  if (sentence.length > MAX_REASON_CHARS) return `${sentence.slice(0, MAX_REASON_CHARS - 1).trimEnd()}…`
  return /[.!?…]$/.test(sentence) ? sentence : `${sentence}.`
}
