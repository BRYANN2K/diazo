import { describe, expect, it } from 'vitest'
import { openThreadCount, pageThreads, threadState } from '../src/lib/comments'
import { isComposingEnter } from '../src/lib/keys'
import { useStore } from '../src/lib/store'
import { COMMENT_WINDOW, keptComments } from '../shared/comments'
import type { Canvas, ElementComment } from '../shared/types'

/**
 * The Comments panel lists the threads on the page in view — pinned to its
 * frames or to the canvas itself: replies fold under their root, resolved
 * roots read as resolved, and the rail badge counts only the open ones.
 */

const frame = (id: string, pageId?: string) => ({
  id,
  canvasId: 'c',
  name: id,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  html: '',
  ...(pageId ? { pageId } : {}),
})
const canvas = {
  id: 'c',
  name: 'c',
  pages: [
    { id: 'p1', name: 'Page 1' },
    { id: 'p2', name: 'Page 2' },
  ],
  frames: [frame('legacy'), frame('hero', 'p1'), frame('pricing', 'p2')],
} as unknown as Canvas

function comment(id: string, frameId: string, at: number, extra: Partial<ElementComment> = {}): ElementComment {
  return { id, canvasId: 'c', frameId, elementId: 'h1h1h1', snippet: '', from: 'Ada', text: id, at, ...extra }
}

/* a comment pinned to a point on the canvas: a page and world coordinates, no frame */
function canvasComment(id: string, pageId: string, at: number, extra: Partial<ElementComment> = {}): ElementComment {
  return { id, canvasId: 'c', pageId, x: 10, y: 20, snippet: '', from: 'Ada', text: id, at, ...extra }
}

/* the store keeps comments newest first */
const comments: ElementComment[] = [
  comment('reply-late', 'hero', 50, { parentId: 'root-a' }),
  comment('root-c', 'pricing', 40),
  comment('root-b', 'legacy', 30, { resolvedAt: 35, resolvedBy: 'Bob' }),
  comment('reply-early', 'hero', 20, { parentId: 'root-a' }),
  comment('orphan', 'hero', 15, { parentId: 'gone' }),
  comment('root-a', 'hero', 10),
]

describe('pageThreads', () => {
  it('groups replies under their root, oldest first, and drops orphans', () => {
    const threads = pageThreads(comments, canvas, 'p1')
    const a = threads.find((t) => t.root.id === 'root-a')
    expect(a?.replies.map((r) => r.id)).toEqual(['reply-early', 'reply-late'])
    expect(a?.frame?.name).toBe('hero')
    expect(threads.some((t) => t.root.id === 'orphan')).toBe(false)
  })

  it('keeps to the page in view, counting frames without a pageId as the first page', () => {
    expect(pageThreads(comments, canvas, 'p1').map((t) => t.root.id)).toEqual(['root-a', 'root-b'])
    expect(pageThreads(comments, canvas, 'p2').map((t) => t.root.id)).toEqual(['root-c'])
    expect(pageThreads(comments, canvas, null).map((t) => t.root.id)).toEqual(['root-a', 'root-b'])
    expect(pageThreads(comments, null, 'p1')).toEqual([])
  })

  it('orders threads by their latest activity and reads resolution off the root', () => {
    const [first, second] = pageThreads(comments, canvas, 'p1')
    expect(first?.lastAt).toBe(50)
    expect(second?.lastAt).toBe(30)
    expect(threadState(first!)).toBe('open')
    expect(threadState(second!)).toBe('resolved')
  })
})

describe('isComposingEnter', () => {
  /* the panel's reply field sends on Enter, except the Enter that confirms
     an IME composition — that one is still choosing characters */
  it('lets a plain Enter send and holds a composition Enter back', () => {
    expect(isComposingEnter({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false } })).toBe(false)
    expect(isComposingEnter({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: true } })).toBe(true)
    /* Safari: composition already ended, only the keyCode gives it away */
    expect(isComposingEnter({ key: 'Enter', keyCode: 229, nativeEvent: { isComposing: false } })).toBe(true)
    expect(isComposingEnter({ key: 'a', keyCode: 229, nativeEvent: { isComposing: true } })).toBe(false)
  })
})

describe('openThreadCount', () => {
  it('counts only unresolved roots on the page', () => {
    expect(openThreadCount(comments, canvas, 'p1')).toBe(1)
    expect(openThreadCount(comments, canvas, 'p2')).toBe(1)
    expect(openThreadCount([], canvas, 'p1')).toBe(0)
  })
})

describe('comments pinned to the canvas', () => {
  const mixed: ElementComment[] = [
    canvasComment('pin-reply', 'p2', 70, { parentId: 'pin-b' }),
    canvasComment('pin-b', 'p2', 60),
    canvasComment('pin-a', 'p1', 45),
    ...comments,
  ]

  it('lists them on their page without a frame, replies folded under the root', () => {
    const p1 = pageThreads(mixed, canvas, 'p1')
    expect(p1.map((t) => t.root.id)).toEqual(['root-a', 'pin-a', 'root-b'])
    expect(p1.find((t) => t.root.id === 'pin-a')?.frame).toBeUndefined()
    const p2 = pageThreads(mixed, canvas, 'p2')
    expect(p2.map((t) => t.root.id)).toEqual(['pin-b', 'root-c'])
    expect(p2[0]?.replies.map((r) => r.id)).toEqual(['pin-reply'])
    expect(p2[0]?.lastAt).toBe(70)
  })

  it('counts them in the open badge', () => {
    expect(openThreadCount(mixed, canvas, 'p1')).toBe(2)
    expect(openThreadCount(mixed, canvas, 'p2')).toBe(2)
    expect(openThreadCount([canvasComment('done', 'p1', 1, { resolvedAt: 2 })], canvas, 'p1')).toBe(0)
  })
})

/* a hundred and twenty comments after the ones a test is about, all solved: an open one stays */
const LATER = Array.from({ length: 120 }, (_, i) => canvasComment(`later-${i}`, 'p1', 1000 + i, { resolvedAt: 9000 }))
const old = (extra: Partial<ElementComment> = {}) => [
  canvasComment('old', 'p2', 1, extra),
  canvasComment('old-first', 'p2', 2, { ...extra, parentId: 'old' }),
  canvasComment('old-second', 'p2', 3, { ...extra, parentId: 'old' }),
]
const OLD_IDS = ['old-second', 'old-first', 'old']

describe('what the browser keeps', () => {
  /** The store of a tab that saw these arrive, oldest first, by id, newest first. */
  function arrived(...arriving: ElementComment[]): string[] {
    useStore.setState({ comments: [] })
    for (const c of arriving) useStore.getState().upsertComment(c)
    return useStore.getState().comments.map((c) => c.id)
  }
  const newest = LATER.slice(-COMMENT_WINDOW)
    .map((c) => c.id)
    .reverse()

  it('keeps an open comment and its two answers, a hundred and twenty comments later', () => {
    expect(arrived(...old(), ...LATER)).toEqual([...newest, ...OLD_IDS])
    const { comments: kept } = useStore.getState()
    expect(openThreadCount(kept, canvas, 'p2')).toBe(1)
    expect(pageThreads(kept, canvas, 'p2')[0]?.replies.map((r) => r.id)).toEqual(['old-first', 'old-second'])
  })

  it('lets a solved one go whole', () => {
    expect(arrived(...old({ resolvedAt: 9 }), ...LATER)).toEqual(newest)
  })

  it('lets one go once it is solved, at the next comment', () => {
    arrived(...old(), ...LATER)
    for (const c of old({ resolvedAt: 9 })) useStore.getState().upsertComment(c)
    expect(useStore.getState().comments).toHaveLength(COMMENT_WINDOW + 3)
    useStore.getState().upsertComment(canvasComment('next', 'p1', 5000, { resolvedAt: 9000 }))
    expect(useStore.getState().comments.map((c) => c.id)).toEqual(['next', ...newest.slice(0, -1)])
  })

  it('keeps every comment of a review, done or not', () => {
    const mark = canvasComment('mark', 'p1', 1, { reviewId: 'r1', resolvedAt: 9 })
    expect(arrived(mark, ...LATER)).toEqual([...newest, 'mark'])
  })
})

describe('keptComments', () => {
  const ids = (list: ElementComment[], inReview: (c: ElementComment) => boolean = () => false) =>
    keptComments([...list].reverse(), inReview).map((c) => c.id)

  it('keeps the whole of a solved thread while one of its messages is among the newest', () => {
    const [root, first, second] = old({ resolvedAt: 9 })
    const late = { ...second!, at: 1050 }
    const list = [root!, first!, ...LATER.slice(0, 50), late, ...LATER.slice(50)]
    expect(ids(list).slice(-2)).toEqual(['old-first', 'old'])
    expect(ids(list)).toContain('old-second')
  })

  it('leaves the thread open when an answer alone is solved', () => {
    const [root, first, second] = old()
    expect(ids([root!, { ...first!, resolvedAt: 9 }, second!, ...LATER]).slice(-3)).toEqual(OLD_IDS)
  })

  it('drops an answer without its comment, and gives its place to another', () => {
    const orphan = canvasComment('orphan', 'p1', 9000, { parentId: 'gone' })
    const kept = ids([...LATER, orphan])
    expect(kept).toHaveLength(COMMENT_WINDOW)
    expect(kept).not.toContain('orphan')
    expect(ids([orphan])).toEqual([])
  })

  it('changes nothing for a hundred comments or fewer', () => {
    const list = [...old({ resolvedAt: 9 }), ...LATER.slice(0, 97)]
    expect(ids(list)).toEqual(list.map((c) => c.id).reverse())
  })
})
