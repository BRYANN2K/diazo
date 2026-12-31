/**
 * Whether an agent did anything on a canvas between two comments it solved.
 *
 * A comment solved with nothing done since the one before has the same "before" as that
 * one (server/runFrames.ts). A frame's history does not tell a move, a rename or a guide
 * that changed, so every tool call of an agent is counted here, unless the tool only reads
 * or only speaks. Order is a counter and not a clock: two calls in one millisecond keep
 * theirs. It is in memory alone. After a restart nothing is known, and an unknown answer
 * is "something was done".
 */

/** An agent as its calls name it. Without a name it may be any agent of that account. */
export interface Doer {
  name?: string | undefined
  account?: string | undefined
}

interface Act {
  /** calls that have not answered yet */
  running: number
  step: number
}

interface CanvasSteps {
  acts: Map<string, Act>
  solved: Map<string, { commentId: string; step: number }>
  /** frame id -> when its HTML or its size last changed, by anybody */
  designed: Map<string, number>
  /** when its tokens last changed, which every frame may draw with */
  restyled: number
}

/** Tools that are not marked as reading, and leave the canvas as it is: words, a status, a
 *  check, and the reading of comments, which may also take them. */
const LEAVES_THE_CANVAS = new Set([
  'set_status',
  'get_review',
  'get_feedback',
  'reply_to_comment',
  'resolve_comment',
  'report_issue',
  'share_feedback',
  'lint_frame',
  'check_frame',
  /* Diazo's own, which carry no annotation */
  'inspect_frame',
  'get_frame_html',
  'screenshot_frame',
  'screenshot_component',
  'repo_list',
  'repo_read',
  'repo_search',
  'ask_question',
])

export const mayChangeCanvas = (tool: string, isReadOnly: boolean | undefined): boolean =>
  !isReadOnly && !LEAVES_THE_CANVAS.has(tool)

let step = 0
const canvases = new Map<string, CanvasSteps>()
/* calls that do not say which canvas they change */
const anywhere = new Map<string, Act>()

function stepsOf(canvasId: string): CanvasSteps {
  const known = canvases.get(canvasId)
  if (known) return known
  const steps: CanvasSteps = { acts: new Map(), solved: new Map(), designed: new Map(), restyled: 0 }
  canvases.set(canvasId, steps)
  return steps
}

const keyOf = ({ name, account }: Doer): string => JSON.stringify([account ?? null, name?.trim().toLowerCase() ?? null])

/** Run a tool call that may change this canvas, or any canvas when it does not say which.
 *  It counts from its start to its end: another call may solve a comment meanwhile. */
export async function acting<T>(canvasId: string | undefined, doer: Doer, run: () => Promise<T>): Promise<T> {
  const acts = canvasId ? stepsOf(canvasId).acts : anywhere
  const key = keyOf(doer)
  const act = acts.get(key) ?? { running: 0, step: 0 }
  acts.set(key, act)
  act.running += 1
  try {
    return await run()
  } finally {
    act.running -= 1
    act.step = ++step
  }
}

export function noteDesigned(canvasId: string, frameId: string) {
  stepsOf(canvasId).designed.set(frameId, ++step)
}

export function noteRestyled(canvasId: string) {
  stepsOf(canvasId).restyled = ++step
}

/** The agent solves this comment now. Returns the one it solved just before when it did
 *  nothing in between, and whether a frame has kept its design since. */
export function solving(canvasId: string, commentId: string, agent: { name: string; account?: string | undefined }) {
  const steps = stepsOf(canvasId)
  const { acts, solved, designed } = steps
  const key = keyOf(agent)
  const previous = solved.get(key)
  solved.set(key, { commentId, step: ++step })
  if (!previous || previous.commentId === commentId) return undefined
  const keys = [key, keyOf({ account: agent.account })]
  const didSomething = [acts, anywhere].some((made) =>
    keys.some((one) => {
      const act = made.get(one)
      return act !== undefined && (act.running > 0 || act.step > previous.step)
    }),
  )
  if (didSomething) return undefined
  return {
    commentId: previous.commentId,
    isUntouched: (frameId: string) => Math.max(designed.get(frameId) ?? 0, steps.restyled) <= previous.step,
  }
}

export function forgetCanvas(canvasId: string) {
  canvases.delete(canvasId)
}

/** Tests: as after a start of the server. */
export function _resetAgentSteps() {
  step = 0
  canvases.clear()
  anywhere.clear()
}
