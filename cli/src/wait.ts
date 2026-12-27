import { DoopError } from './client.ts'
import { AGENT_NAME } from './frames.ts'
import { writeProjectFile } from './project.ts'
import { realClock, type Session } from './session.ts'

/**
 * `diazo wait`: block until a person names an agent role in a comment on the
 * linked canvas, drawn or left by a click (or a review is sent), print it, exit
 * 0. An agent runs it as a
 * background command and is woken by its exit: the wake-up MCP cannot give,
 * since MCP is pull-only. It polls what an MCP agent reads, and claims
 * nothing: get_review without its pictures, and get_comments.
 *
 * What counts as new is anything sent after the newest review or comment the
 * last wait reported, by the server's clock. The linked folder keeps that mark
 * in `.diazo.json` (`seenAt`), so a review sent while the agent was working is
 * the first thing the next wait reports; with no mark yet, a wait starts from
 * what is on the canvas now. A drawing is saved before its words: one seen
 * without a role is new again when its words name one.
 */

export const DEFAULT_TIMEOUT_S = 30 * 60
export const DEFAULT_INTERVAL_S = 3
/** a restart or a dropped connection is waited out; this many failed looks in a row is an outage */
const MAX_FAILED_POLLS = 5
/** exit code of a wait that saw nothing before its timeout */
export const EXIT_TIMEOUT = 3

interface ReviewHead {
  id: string
  status: string
  author: string
  sentAt?: string
}

interface BriefMark {
  n: number
  intent: string
  frame: string | null
  frameName?: string
  note: string
  commentId: string
  status: string
}

interface ReviewRead {
  review: ReviewHead | null
  marks?: BriefMark[]
  frames?: Array<{ id: string; name: string; status: string; statusCategory: string }>
  /** with no open review: the newest sent ones */
  reviews?: Array<ReviewHead & { marks: number; open: number }>
}

interface AgentComment {
  id: string
  frameId?: string
  parentId?: string
  from: string
  text: string
  at: number
  forAgent?: boolean
  review_id?: string
  resolvedAt?: number
  claimedBy?: string
  failedAt?: number
}

type Found =
  | { type: 'review'; at: number; summary: string; review: ReviewRead }
  | { type: 'comments'; at: number; summary: string; comments: AgentComment[] }

const sentAt = (review: ReviewHead | null | undefined) => (review?.sentAt ? Date.parse(review.sentAt) || 0 : 0)

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** One line: the review id, who sent it, its marks by intent and the frames they are on. */
export function reviewSummary(read: ReviewRead): string {
  const review = read.review!
  const marks = read.marks ?? []
  const counts = ['fix', 'keep', 'idea']
    .map((intent) => [intent, marks.filter((m) => m.intent === intent).length] as const)
    .filter(([, n]) => n > 0)
    .map(([intent, n]) => `${n} ${intent}`)
  const frames = [...new Set(marks.flatMap((m) => (m.frameName ? [`“${m.frameName}”`] : [])))]
  return [
    `review ${review.id} from ${review.author}: ${plural(marks.length, 'mark')}`,
    counts.length ? ` (${counts.join(', ')})` : '',
    frames.length ? ` on ${frames.join(', ')}` : '',
  ].join('')
}

function commentLine(comment: AgentComment): string {
  const text = comment.text.replace(/\s+/g, ' ').trim()
  const short = text.length > 120 ? `${text.slice(0, 119)}…` : text
  return `comment ${comment.id} from ${comment.from}${comment.frameId ? ` on frame ${comment.frameId}` : ''}: ${short}`
}

export async function wait(session: Session): Promise<number> {
  const { io } = session.ctx
  const clock = session.ctx.clock ?? realClock
  const { flags } = session.invocation
  const canvas = session.canvas()
  const timeoutS = flags.timeout ?? DEFAULT_TIMEOUT_S
  const intervalMs = (flags.interval ?? DEFAULT_INTERVAL_S) * 1000
  /* the mark lives in the folder linked to this canvas, not in one --canvas points elsewhere */
  const project = session.project?.data.canvas === canvas ? session.project : null

  const readReview = () => session.call<ReviewRead>('get_review', { canvas_id: canvas, include_images: false })
  const readComments = () =>
    session.call<AgentComment[]>('get_comments', { canvas_id: canvas, include_resolved: false })

  /** The newest review sent, whether it still has open marks or not. */
  const newestReview = (read: ReviewRead): ReviewHead | null =>
    read.review ?? read.reviews?.slice().sort((a, b) => sentAt(b) - sentAt(a))[0] ?? null
  /* stopped before anybody took it: an old request that came back when the
     server started (UNTAKEN_REASON in shared/comments.ts), which starts nobody */
  const cameBack = (c: AgentComment) => !!c.failedAt && !c.claimedBy
  const forAgents = (comments: AgentComment[]) =>
    comments.filter((c) => c.forAgent && !c.review_id && !c.resolvedAt && c.from !== AGENT_NAME && !cameBack(c))

  /* what asked nobody at the last look: a role named in it later is news, however old it is */
  const plain = new Set<string>()
  const remember = (comments: AgentComment[]) => {
    for (const c of comments) if (!c.forAgent) plain.add(c.id)
  }

  let since = project?.data.seenAt ?? -1
  if (since < 0) {
    const [read, comments] = await Promise.all([readReview(), readComments()])
    remember(comments)
    since = Math.max(0, sentAt(newestReview(read)), ...forAgents(comments).map((c) => c.at))
  }

  async function look(): Promise<Found | null> {
    const read = await readReview()
    const head = newestReview(read)
    if (head && sentAt(head) > since) {
      /* an older review still open came first: read the new one by its id */
      const full =
        read.review?.id === head.id
          ? read
          : await session.call<ReviewRead>('get_review', {
              canvas_id: canvas,
              review_id: head.id,
              include_images: false,
            })
      return { type: 'review', at: sentAt(head), summary: reviewSummary(full), review: full }
    }
    const comments = await readComments()
    const fresh = forAgents(comments).filter((c) => c.at > since || plain.has(c.id))
    remember(comments)
    if (!fresh.length) return null
    return {
      type: 'comments',
      at: Math.max(...fresh.map((c) => c.at)),
      summary: fresh.map(commentLine).join('\n'),
      comments: fresh,
    }
  }

  const deadline = timeoutS > 0 ? clock.now() + timeoutS * 1000 : Number.POSITIVE_INFINITY
  let failures = 0
  for (;;) {
    let found: Found | null = null
    try {
      found = await look()
      failures = 0
    } catch (error) {
      /* a wrong key or a missing canvas will not fix itself; a restart will */
      if (!(error instanceof DoopError) || !error.transient) throw error
      failures += 1
      if (failures >= MAX_FAILED_POLLS) throw error
    }
    if (found) {
      if (project) {
        project.data.seenAt = Math.max(found.at, project.data.seenAt ?? 0)
        writeProjectFile(project.file, project.data)
      }
      if (flags.json) {
        const { at: _at, ...payload } = found
        io.out(JSON.stringify(payload, null, 2))
      } else io.out(found.summary)
      return 0
    }
    if (clock.now() + intervalMs > deadline) {
      io.err(
        `diazo: no review or comment for an agent on canvas ${canvas} within ${timeoutS}s; run \`diazo wait\` again to keep waiting`,
      )
      return EXIT_TIMEOUT
    }
    await clock.sleep(intervalMs)
  }
}
