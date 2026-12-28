import { parseArgs, type ParseArgsConfig } from 'node:util'

/** Parsed command line: the command words, its positional arguments and the flags. */
export interface Invocation {
  command: string
  args: string[]
  flags: Flags
}

export interface Flags {
  url?: string
  canvas?: string
  output?: string
  frame?: string
  limit?: number
  /** wait: the one agent to wait for */
  agent?: string
  /** wait: seconds before giving up (0 = no limit) */
  timeout?: number
  /** wait: seconds between two looks at the canvas */
  interval?: number
  json: boolean
  all: boolean
  yes: boolean
  force: boolean
  dryRun: boolean
  matchCase: boolean
  help: boolean
  version: boolean
}

export class UsageError extends Error {}

/** Commands and how many positional arguments each takes (min, max). */
const COMMANDS: Record<string, [number, number]> = {
  help: [0, 1],
  config: [0, 0],
  link: [1, 1],
  open: [0, 1],
  find: [1, 1],
  pull: [1, 1],
  push: [1, 1],
  wait: [0, 0],
  'mcp install': [0, 3],
}

/** Turns argv (without the runtime and script) into an invocation, or throws a UsageError. */
export function parseInvocation(argv: string[]): Invocation {
  let parsed: ReturnType<typeof parse>
  try {
    parsed = parse(argv)
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error))
  }
  const { values, positionals } = parsed
  const flags: Flags = {
    url: values.url,
    canvas: values.canvas,
    output: values.output,
    frame: values.frame,
    limit: values.limit === undefined ? undefined : parseLimit(values.limit),
    agent: values.agent === undefined ? undefined : parseAgent(values.agent),
    timeout: values.timeout === undefined ? undefined : parseSeconds(values.timeout, 'timeout', 0),
    interval: values.interval === undefined ? undefined : parseSeconds(values.interval, 'interval', 1),
    json: values.json ?? false,
    all: values.all ?? false,
    yes: values.yes ?? false,
    force: values.force ?? false,
    dryRun: values['dry-run'] ?? false,
    matchCase: values['match-case'] ?? false,
    help: values.help ?? false,
    version: values.version ?? false,
  }
  const [first, ...rest] = positionals
  if (!first) return { command: 'help', args: [], flags }
  if (first === 'mcp') {
    const [sub, ...args] = rest
    if (sub !== 'install') throw new UsageError('unknown mcp command; did you mean `diazo mcp install`?')
    return checkArity({ command: 'mcp install', args, flags })
  }
  if (!(first in COMMANDS)) throw new UsageError(`unknown command "${first}"`)
  return checkArity({ command: first, args: rest, flags })
}

/** The flags parseArgs knows; separateIds reads the same list. */
const OPTIONS = {
  url: { type: 'string' },
  canvas: { type: 'string', short: 'c' },
  output: { type: 'string', short: 'o' },
  frame: { type: 'string', short: 'f' },
  limit: { type: 'string', short: 'n' },
  agent: { type: 'string' },
  timeout: { type: 'string', short: 't' },
  interval: { type: 'string' },
  json: { type: 'boolean' },
  all: { type: 'boolean', short: 'a' },
  yes: { type: 'boolean', short: 'y' },
  force: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  'match-case': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const satisfies NonNullable<ParseArgsConfig['options']>

function parse(argv: string[]) {
  return parseArgs({ args: separateIds(argv), allowPositionals: true, strict: true, options: OPTIONS })
}

const ENTRIES = Object.entries(OPTIONS) as [string, { type: 'string' | 'boolean'; short?: string }][]
const LONG = new Map(ENTRIES.map(([name, o]) => [name, o.type]))
const SHORT = new Map(ENTRIES.flatMap(([name, o]) => (o.short ? [[o.short, { name, type: o.type }] as const] : [])))

/** A server id that starts with "-": ids are nanoids of 8 or more characters. */
const DASH_ID = /^-[\w-]{7,}$/

/**
 * Ids are nanoids, whose alphabet has "-": one id in 64 starts with it, and
 * parseArgs read it as short flags (`diazo link -bCdEfGh` failed on an
 * unknown -b). This pass hands parseArgs every option with its value
 * attached (`--canvas=<v>`) and every positional after `--`, in order, so an
 * id is never taken for a flag:
 * - the word after an option that takes a value is that value when it does
 *   not start with "-" or is shaped like an id;
 * - an id-shaped word that is not a set of known boolean short flags is a
 *   positional;
 * - an id-shaped short option with its value attached (`-cAbCdEfGh`) stays an
 *   option, unless the command is then an argument short: it was the id.
 * Anything else goes through as it came, so parseArgs still reports unknown
 * flags and missing values.
 */
function separateIds(argv: string[]): string[] {
  interface Word {
    at: number
    text: string
  }
  const options: Word[] = []
  const positionals: Word[] = []
  /* `-cAbCdEfGh`: the option text, and the word itself should it be the id */
  const attached: { option: Word; word: Word }[] = []
  const takesValue = (next: string | undefined): next is string =>
    next !== undefined && (!next.startsWith('-') || DASH_ID.test(next))
  for (let at = 0; at < argv.length; at++) {
    const word = argv[at]!
    if (word === '--') {
      argv.slice(at + 1).forEach((text, i) => positionals.push({ at: at + 1 + i, text }))
      break
    }
    if (word.startsWith('--')) {
      const next = argv[at + 1]
      if (LONG.get(word.slice(2)) === 'string' && takesValue(next)) options.push({ at: at++, text: `${word}=${next}` })
      else options.push({ at, text: word })
      continue
    }
    if (!word.startsWith('-') || word.length < 2) {
      positionals.push({ at, text: word })
      continue
    }
    const short = SHORT.get(word[1]!)
    if (short?.type === 'string') {
      const next = argv[at + 1]
      if (word.length > 2) {
        const option = { at, text: `--${short.name}=${word.slice(2)}` }
        if (DASH_ID.test(word)) attached.push({ option, word: { at, text: word } })
        else options.push(option)
      } else if (takesValue(next)) options.push({ at: at++, text: `--${short.name}=${next}` })
      else options.push({ at, text: word })
      continue
    }
    const booleans = [...word.slice(1)].every((letter) => SHORT.get(letter)?.type === 'boolean')
    if (!booleans && DASH_ID.test(word)) positionals.push({ at, text: word })
    else options.push({ at, text: word })
  }
  /* an argument short: the attached short options were ids, first ones first */
  const ordered = (words: Word[]) => words.sort((a, b) => a.at - b.at)
  const [first, second] = ordered(positionals).map((w) => w.text)
  const command = first === 'mcp' ? `mcp ${second ?? ''}` : (first ?? '')
  const given = positionals.length - (first === 'mcp' ? 2 : 1)
  const short = Math.max(0, (COMMANDS[command]?.[0] ?? 0) - given)
  attached.forEach(({ option, word }, i) => (i < short ? positionals : options).push(i < short ? word : option))
  return [...options.map((w) => w.text), '--', ...ordered(positionals).map((w) => w.text)]
}

function parseLimit(raw: string): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > 500) throw new UsageError('--limit takes a whole number from 1 to 500')
  return n
}

function parseAgent(raw: string): string {
  const name = raw.trim()
  if (!name) throw new UsageError('--agent takes the name of an agent')
  return name
}

/** A number of seconds, at least `min`; `--timeout 0` waits without limit. */
function parseSeconds(raw: string, flag: string, min: number): number {
  const n = Number(raw)
  if (!/^\d+(\.\d+)?$/.test(raw.trim()) || !Number.isFinite(n) || n < min)
    throw new UsageError(`--${flag} takes a number of seconds${min > 0 ? ` (at least ${min})` : ''}, got "${raw}"`)
  return n
}

function checkArity(invocation: Invocation): Invocation {
  if (invocation.flags.help) return invocation
  const [min, max] = COMMANDS[invocation.command] ?? [0, 0]
  const n = invocation.args.length
  if (n < min) throw new UsageError(`diazo ${invocation.command}: missing argument`)
  if (n > max) throw new UsageError(`diazo ${invocation.command}: too many arguments`)
  return invocation
}

/** Accepts a bare id or a doop link (`/c/<canvas>?frame=<frame>`) and returns the ids it names. */
export function parseDoopRef(input: string): { canvas?: string; frame?: string } {
  const trimmed = input.trim()
  const pathMatch = /\/c\/([\w-]+)/.exec(trimmed)
  if (pathMatch) {
    const frame = /[?&]frame=([\w-]+)/.exec(trimmed)?.[1]
    return { canvas: pathMatch[1], ...(frame ? { frame } : {}) }
  }
  if (!/^[\w-]+$/.test(trimmed)) throw new UsageError(`"${input}" is not a Diazo id or link`)
  return { canvas: trimmed, frame: trimmed }
}

export const HELP = `diazo - work with a Diazo canvas from a project folder ("doop" is the same command)

Usage
  diazo link <canvas>         Link this folder to a canvas (writes .diazo.json)
  diazo open [frame]          Open the linked canvas (or one frame) in the browser
  diazo find <query>          Search the linked canvas (--all: every canvas)
  diazo pull <frame>          Write a frame's HTML to a file (-o file)
  diazo push <file>           Replace the frame's HTML with the file, after a check
  diazo wait                  Block until a person leaves a comment for an agent
                              on the linked canvas, print it and exit
  diazo mcp install [client…] Add Diazo's MCP server to claude, codex and devin
  diazo config                Show the server URL and where the agent key comes from

Options
  --url <url>      Server URL (else DOOP_URL, .diazo.json, ~/.config/doop/config.json)
  -c, --canvas     Canvas id for find/open instead of .diazo.json
  -o, --output     File for pull
  -f, --frame      Frame id for push when the file is not in .diazo.json
  -n, --limit      Max search hits (1-500)
  --agent <name>   wait: only for what a person asked this agent to do; the name
                   is compared here and never sent
  -t, --timeout    wait: give up after this many seconds (default 1800, 0 = never)
  --interval       wait: seconds between two looks (default 3)
  --json           wait: print the review or comments as JSON
  -a, --all        find across every canvas you can open
  -y, --yes        Do not ask for confirmation
  --force          push over a frame changed since the pull
  --dry-run        mcp install: show the diffs, write nothing
  --match-case     Case-sensitive find

Exit codes
  0 done, 1 failed, 2 bad usage, 3 wait timed out

Auth
  An agent key (Settings -> Agent keys) from DOOP_AGENT_KEY or the "agentKey"
  field of ~/.config/doop/config.json (chmod 600). It is never printed.
`
