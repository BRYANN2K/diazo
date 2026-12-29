/**
 * Time budgets that mean the same on every machine.
 *
 * A budget like "a 300 KB document in under 50 ms" was set on one machine.
 * A 2-vCPU CI runner sharing its cores with three other test files runs the
 * same code several times slower, and no single factor holds: the 300 KB
 * extraction took 19 ms on the reference machine and 152 ms (best of five)
 * on a runner.
 *
 * Two corrections, each for its own cause:
 *
 * - Time is the CPU time of this process (`process.cpuUsage`: the test's
 *   thread and the garbage collector's helpers), not wall time. A busy
 *   runner takes the core away for whole time slices; wall time counts them,
 *   CPU time does not. A short run is either preempted or not, so wall time
 *   on a loaded machine swung a run's ratio to its calibration from 1 to 12.
 * - What load still does to CPU time (a slower core, a shared cache) is
 *   scaled away: each run sits between two calibration runs, and is divided
 *   by how much slower they ran than on the reference machine.
 *
 * The median of those scaled runs is what a budget is checked against, in
 * the reference machine's milliseconds: a regression that doubles the work
 * doubles it. The calibration is plain JavaScript of the same kind as the
 * code these budgets guard (string scans, regular expressions, small
 * objects, map lookups) and none of that code, so a regression there cannot
 * hide in the scale.
 */

/** The calibration's median on the reference machine (Apple M4, Node 22,
 *  idle, where its CPU time and wall time agree), where the extraction
 *  takes 19 ms against its 50 ms budget: `npx tsx tests/timeBudget.ts`
 *  prints it. A faster machine is never held to a tighter budget. */
export const CALIBRATION_REFERENCE_MS = 10

const CALIBRATION_TEXT = Array.from(
  { length: 1500 },
  (_, i) => `<div class="c${i % 7}" data-i="${i}"><span>item ${i} ${'lorem ipsum '.repeat(i % 6)}</span></div>`,
).join('')

/** A fixed piece of parser-like work, half as long as the extraction it
 *  scales on the reference machine: long enough to share its load, short
 *  enough to leave a slow runner time for three runs. Returns a value so
 *  none of it is dead. */
export function calibrationWork(): number {
  let total = 0
  for (let round = 0; round < 12; round++) {
    const counts = new Map<string, number>()
    for (const piece of CALIBRATION_TEXT.split('<')) {
      const space = piece.indexOf(' ')
      const node = {
        name: space > 0 ? piece.slice(0, space) : piece,
        attrs: piece.match(/[\w-]+="[^"]*"/g) ?? [],
        text: piece.slice(piece.indexOf('>') + 1).trim(),
      }
      counts.set(node.name, (counts.get(node.name) ?? 0) + node.text.length)
      total += node.attrs.length
    }
    total += counts.size
  }
  return total
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN
}

/** CPU milliseconds `fn` took, this process's threads together. */
function cpuMs(fn: () => unknown): number {
  const before = process.cpuUsage()
  fn()
  return cpuSince(before)
}

function cpuSince(before: NodeJS.CpuUsage): number {
  const { user, system } = process.cpuUsage(before)
  return (user + system) / 1000
}

export interface ReferenceTiming {
  /** the median run, in the reference machine's milliseconds */
  ms: number
  /** each run's CPU time here */
  runsMs: number[]
  /** how much slower each run's calibration was than the reference */
  factors: number[]
}

export interface TimingRuns {
  minRuns: number
  maxRuns: number
  /** no new run starts once this much wall time has passed since the first */
  withinMs: number
}

/** Times `work` after one warm-up of each side, each run between two
 *  calibration runs, and returns the median in the reference machine's
 *  milliseconds. A slow runner makes fewer runs (never under `minRuns`)
 *  rather than outlasting the test's timeout: under load the first version,
 *  a fixed seven, took 2.7s and once 8.8s of a 5s test. */
export async function referenceTiming(
  work: () => unknown,
  { minRuns = 3, maxRuns = 9, withinMs = 2000 }: Partial<TimingRuns> = {},
): Promise<ReferenceTiming> {
  calibrationWork()
  await work()
  const runsMs: number[] = []
  const factors: number[] = []
  const scaled: number[] = []
  const start = performance.now()
  let calibration = cpuMs(calibrationWork)
  for (let run = 0; run < maxRuns && (run < minRuns || performance.now() - start < withinMs); run++) {
    const before = process.cpuUsage()
    await work()
    const ms = cpuSince(before)
    /* the calibrations either side of the run: a thread moved to a slower
       core part way through is seen by both */
    const after = cpuMs(calibrationWork)
    const factor = Math.max(1, (calibration + after) / 2 / CALIBRATION_REFERENCE_MS)
    calibration = after
    runsMs.push(ms)
    factors.push(factor)
    scaled.push(ms / factor)
  }
  return { ms: median(scaled), runsMs, factors }
}

/** What a failure says of a timing: where the time went, on this machine and on the reference. */
export const timingWords = ({ ms, runsMs, factors }: ReferenceTiming): string =>
  `${Math.round(ms)} ms on the reference machine: runs ${runsMs.map(Math.round).join(', ')} ms of CPU here, ${factors.map((f) => f.toFixed(1)).join(', ')}x slower`

/* `npx tsx tests/timeBudget.ts`: the calibration's median here, to set
   CALIBRATION_REFERENCE_MS on the reference machine */
if (import.meta.url === `file://${process.argv[1]}`) {
  calibrationWork()
  const times = Array.from({ length: 21 }, () => cpuMs(calibrationWork))
  console.log(`calibration median ${median(times).toFixed(2)} ms of CPU`)
}
