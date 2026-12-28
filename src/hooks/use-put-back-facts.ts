import { useEffect, useState } from 'react'
import type { PutBackFacts } from '../../shared/putBack'
import { api } from '../lib/api'
import { useStore } from '../lib/store'

export interface PutBackFactsNow {
  /** undefined: not answered yet. Null: there is nothing to look at or to put back */
  facts: PutBackFacts | null | undefined
  /** the frames as they were before the comment, once every one of them is here */
  pages: Readonly<Record<string, string | null>> | undefined
}

/** What can change the answer: the frames, the comments, and who is at work. */
function useCanvasMoves(): string {
  const frames = useStore((s) => s.canvas?.frames.map((f) => `${f.id}:${f.updatedAt}`).join() ?? '')
  const comments = useStore((s) =>
    s.comments.map((c) => `${c.id}:${c.resolvedAt ?? ''}:${c.claimedBy ?? ''}:${c.failedAt ?? ''}`).join(),
  )
  const atWork = useStore((s) =>
    [...s.runs.filter((r) => r.state === 'running').map((r) => r.id), ...Object.keys(s.streams)].join(),
  )
  return `${frames}|${comments}|${atWork}`
}

/** Ask the server what "Put it back" would do for this comment, and bring the pages from before
 *  it: when the menu opens, and again when the canvas moves under it. */
export function usePutBackFacts(commentId: string): PutBackFactsNow {
  const canvasId = useStore((s) => s.canvas?.id)
  const moves = useCanvasMoves()
  const [answer, setAnswer] = useState<{ of: string; facts: PutBackFacts | null } | null>(null)
  const [pages, setPages] = useState<{ of: string; byFrame: Record<string, string | null> } | null>(null)

  useEffect(() => {
    if (!canvasId) return
    let live = true
    api
      .putBackFacts(canvasId, [commentId])
      .then(({ facts }) => live && setAnswer({ of: commentId, facts }))
      /* nobody knows: the lines stay off, and the next change asks again */
      .catch((err: unknown) => console.error('[put-back] could not ask', err))
    return () => {
      live = false
    }
  }, [canvasId, commentId, moves])

  const facts = answer?.of === commentId ? answer.facts : undefined
  /* by what they are, so that a new answer with the same versions brings nothing again */
  const wanted = facts ? JSON.stringify(facts.before) : ''

  useEffect(() => {
    if (!wanted) return
    let live = true
    const before = JSON.parse(wanted) as PutBackFacts['before']
    Promise.all(
      before.map(async ({ frameId, versionId }): Promise<[string, string | null]> => {
        return [frameId, versionId ? (await api.frameVersion(frameId, versionId)).html : null]
      }),
    )
      .then((entries) => live && setPages({ of: wanted, byFrame: Object.fromEntries(entries) }))
      .catch((err: unknown) => console.error('[put-back] could not read the page before', err))
    return () => {
      live = false
    }
  }, [wanted])

  return { facts, pages: pages && pages.of === wanted ? pages.byFrame : undefined }
}
