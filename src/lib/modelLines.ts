/**
 * Which models of a connection its list opens on. A provider keeps years of
 * models, and a CLI sells each at several speeds: a list opens on the newest of
 * each line ("GPT-6.3 Astra" for Astra) and folds the rest. A release takes the
 * front by itself, with no list to bring up to date by hand.
 */
import { knownModelName, type RunnerOption, type RunnerProvider } from '../../shared/agentRunner'

/** A list with more lines than this opens on the recommended ones alone. */
const FRONT_MAX = 8

interface ModelLine {
  /** the name without its numbers: "Claude Opus 5.6" is one of "opus" */
  line: string
  /** where it stands in its line; an alias ("Latest Opus") is always the newest */
  version: readonly number[]
  /** a dated build ("DeepSeek V4.1 Flash 1214"); none is the one to take */
  build: number
}

const NUMBER = /\d+(?:\.\d+)*(?![a-z\d.])/g

export function modelLine(name: string): ModelLine {
  const lower = name.toLowerCase()
  const [version, ...build] = lower.match(NUMBER) ?? []
  const latest = /\blatest\b/.test(lower)
  return {
    line: lower
      .replace(NUMBER, ' ')
      .replace(/\b(?:latest|claude|preview)\b/g, ' ')
      .replace(/[^a-z\d]+/g, ' ')
      .trim(),
    version: latest ? [Infinity] : (version?.split('.').map(Number) ?? []),
    build: build.length ? Number(build.join('')) : Infinity,
  }
}

function isNewer(a: ModelLine, b: ModelLine): boolean {
  for (let i = 0; i < Math.max(a.version.length, b.version.length); i++) {
    const step = (a.version[i] ?? 0) - (b.version[i] ?? 0)
    if (step) return step > 0
  }
  return a.build > b.build
}

/** The newest model of each line, the lines in the order they are first met. */
function newestOfLines(models: readonly RunnerOption[]): Map<string, RunnerOption> {
  const newest = new Map<string, { model: RunnerOption; at: ModelLine }>()
  for (const model of models) {
    const at = modelLine(model.name)
    const held = newest.get(at.line)
    if (!held || isNewer(at, held.at)) newest.set(at.line, { model, at })
  }
  return new Map([...newest].map(([line, { model }]) => [line, model]))
}

/** What a model is for, in two words, the way its blurb puts it: never "best",
 *  since a connection may list several makers' models side by side. */
export type ModelRole = 'hardest' | 'complex' | 'detail' | 'everyday' | 'quick'

/** The order a list reads in, from the hardest tasks to the quickest edits. */
const ROLE_ORDER: readonly ModelRole[] = ['hardest', 'complex', 'detail', 'everyday', 'quick']

/* by line and not by version, so a release says it from its first day */
const ROLES: Readonly<Record<string, ModelRole>> = {
  fable: 'hardest',
  opus: 'complex',
  sonnet: 'everyday',
  haiku: 'quick',
  'gpt astra': 'hardest',
  'gpt sol': 'detail',
  'gpt terra': 'everyday',
  'gpt luna': 'quick',
  'swe flash': 'quick',
  'gemini pro': 'hardest',
  'gemini flash': 'everyday',
  'deepseek pro': 'hardest',
  'deepseek flash': 'everyday',
}

export function modelRole(name: string): ModelRole | undefined {
  return ROLES[modelLine(name).line]
}

const rank = ({ name }: RunnerOption) => ROLE_ORDER.findIndex((role) => role === modelRole(name))

/** A connection's list as its menu shows it: what is up front, then what
 *  "More models" opens. The recommended entries say which lines matter, the
 *  newest of each leads; a list with none (a custom provider's own, a roster
 *  written by hand) is a choice already and folds nothing. The pick is always
 *  up front, one the list does not know included. */
export function splitModels(
  provider: RunnerProvider,
  models: readonly RunnerOption[],
  pickedId: string | undefined,
): { front: RunnerOption[]; more: RunnerOption[] } {
  const recommended = models.filter((model) => model.recommended)
  let front = [...models]
  if (recommended.length > 0) {
    const newest = newestOfLines([...recommended, ...models.filter((model) => !model.recommended)])
    const wanted = new Set(recommended.map((model) => modelLine(model.name).line))
    front = [...newest].filter(([line]) => newest.size <= FRONT_MAX || wanted.has(line)).map(([, model]) => model)
    /* the recommended entries come first, in no order of strength: where every
       line says its use, the list reads by it. A mixed one (a CLI's) keeps the
       order it was written in */
    if (front.every((model) => rank(model) >= 0)) front.sort((a, b) => rank(a) - rank(b))
  }
  if (pickedId && !front.some((model) => model.id === pickedId))
    front.unshift(
      models.find((model) => model.id === pickedId) ?? {
        id: pickedId,
        name: knownModelName(provider, pickedId),
        blurb: '',
      },
    )
  return { front, more: models.filter((model) => !front.includes(model)) }
}

/** The models a query names, every word of it in the name or the id, whatever
 *  joins them: "gpt 6.3" finds GPT-6.3 Astra. */
export function searchModels(models: readonly RunnerOption[], query: string): RunnerOption[] {
  const words = query
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean)
  return models.filter((model) => {
    const text = `${model.name} ${model.id}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}
