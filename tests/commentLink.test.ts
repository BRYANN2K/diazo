// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommentStanding } from '../shared/comments'
import type { Canvas, ElementComment } from '../shared/types'

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
const room = vi.hoisted(() => ({
  isGuest: false,
  asked: [] as string[],
  says: undefined as CommentStanding | undefined,
}))
vi.mock('../src/lib/ws', () => ({
  isGuestHere: () => room.isGuest,
  askCommentStanding: async (id: string) => {
    room.asked.push(id)
    return room.says
  },
}))
const kept = vi.hoisted(() => ({ ids: [] as string[] }))
vi.mock('../src/lib/keptComments', () => ({ isNotSent: (id: string) => kept.ids.includes(id) }))

const { commentLink } = await import('../src/lib/commentLink')
const { linkedComment, sayArrival } = await import('../src/lib/commentArrival')
const { useShownRow } = await import('../src/lib/commentRow')
const { useStore } = await import('../src/lib/store')

const origin = 'https://doop.test'

describe('commentLink', () => {
  it('opens a frame comment on its frame', () => {
    expect(commentLink({ id: 'k1', canvasId: 'c1', frameId: 'f1' }, origin)).toBe(
      'https://doop.test/c/c1?frame=f1&comment=k1',
    )
  })

  it('opens a canvas comment on its page', () => {
    expect(commentLink({ id: 'k1', canvasId: 'c1', pageId: 'p1' }, origin)).toBe(
      'https://doop.test/c/c1?page=p1&comment=k1',
    )
  })

  it('names the root for a reply, since only roots have pins', () => {
    expect(commentLink({ id: 'r1', parentId: 'k1', canvasId: 'c1', frameId: 'f1' }, origin)).toContain('comment=k1')
  })
})

/* On the page of the canvas, with a real server: tests/openAgainBrowser.test.ts. */
describe('a link that arrives', () => {
  const on = (id: string, more: Partial<ElementComment> = {}): ElementComment => ({
    ...{ id, canvasId: 'c1', frameId: 'f1', from: 'Ann', text: id, at: 1, snippet: '' },
    ...more,
  })
  const arrive = async (id: string) => {
    useStore.setState({ notice: null })
    await sayArrival(id, linkedComment(id))
    const { notice } = useStore.getState()
    return notice && [notice.text, notice.action?.label]
  }
  const GONE = ['This comment is not here any more.', undefined]

  beforeEach(() => {
    Object.assign(room, { isGuest: false, asked: [], says: undefined })
    kept.ids = []
    useShownRow.setState({ row: null })
    useStore.setState({
      canvas: {
        id: 'c1',
        pages: [
          { id: 'p1', name: 'One' },
          { id: 'p2', name: 'Two' },
        ],
        frames: [{ id: 'f1', pageId: 'p2', name: 'Hero' }],
      } as Canvas,
      activePageId: 'p1',
      comments: [
        on('open'),
        on('solved', { resolvedAt: 5, resolvedBy: 'Ann' }),
        on('its-answer', { parentId: 'solved', resolvedAt: 5 }),
        on('no-frame', { frameId: 'deleted', resolvedAt: 5 }),
        { ...on('no-page', { pageId: 'deleted', x: 1, y: 1, resolvedAt: 5 }), frameId: undefined },
      ],
    })
  })

  it('says nothing for an open comment', async () => {
    expect(await arrive('open')).toBeNull()
  })

  it('says that a comment is solved, and shows its line in the list, on its page', async () => {
    expect(await arrive('solved')).toEqual(['This comment is solved', 'Show it'])
    useStore.getState().notice!.action!.run()
    const s = useStore.getState()
    expect([s.activePageId, s.rightList?.of, useShownRow.getState().row?.id]).toEqual(['p2', 'comments', 'solved'])
    /* the next press puts the mark away */
    window.dispatchEvent(new Event('pointerdown'))
    expect(useShownRow.getState().row).toBeNull()
  })

  it('stands for the first comment of the thread when it names an answer', async () => {
    expect(await arrive('its-answer')).toEqual(['This comment is solved', 'Show it'])
  })

  it('says that a comment is not here any more: deleted, solved long ago, without its frame or its page', async () => {
    for (const id of ['never-there', 'no-frame', 'no-page']) expect(await arrive(id)).toEqual(GONE)
    expect(room.asked).toEqual([])
  })

  it('says nothing of a comment that this browser has and the server does not', async () => {
    kept.ids = ['mine']
    expect(await arrive('mine')).toBeNull()
  })

  it('asks the room for a guest, who has no list to show it in', async () => {
    room.isGuest = true
    useStore.setState({ comments: [] })
    room.says = 'solved'
    expect(await arrive('solved')).toEqual(['This comment is solved', undefined])
    room.says = 'gone'
    expect(await arrive('never-there')).toEqual(GONE)
    room.says = 'open'
    expect(await arrive('open')).toBeNull()
    room.says = undefined
    expect(await arrive('no-answer')).toBeNull()
    expect(room.asked).toEqual(['solved', 'never-there', 'open', 'no-answer'])
  })
})
