import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  changesRequestedStatus,
  DEFAULT_FRAME_STATUSES,
  findFrameStatus,
  frameStatusOf,
  isReopened,
  parseFrameStatuses,
  readyForReviewStatus,
  statusRecord,
  statusView,
  type FrameStatus,
} from '../shared/frameStatuses.ts'
import type { FrameApproval } from '../shared/types.ts'

vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveActivity: () => {},
  saveFrameVersion: () => {},
  saveComponent: () => {},
}))

const { store } = await import('../server/store.ts')
const actions = await import('../server/actions.ts')
const { forgetFrameStatuses, rememberFrameStatuses } = await import('../server/frameStatusLists.ts')

const PERSON = { id: 'u-bryan', name: 'Bryan' }
const by = { user: PERSON, at: 100, frameUpdatedAt: 50 }
const legacy = (status: FrameApproval['status']): FrameApproval => ({
  status,
  approvedBy: 'Reviewer',
  approvedByUserId: 'u-reviewer',
  approvedAt: 10,
  approvedFrameUpdatedAt: 9,
})
const named = (name: string) => DEFAULT_FRAME_STATUSES.find((s) => s.name === name)!

afterEach(() => forgetFrameStatuses())

describe('frame statuses', () => {
  it('defaults to five statuses, each with a fixed category', () => {
    expect(DEFAULT_FRAME_STATUSES.map((s) => [s.id, s.name, s.category])).toEqual([
      ['draft', 'Draft', 'draft'],
      ['changes', 'Changes requested', 'draft'],
      ['review', 'Ready for review', 'review'],
      ['approved', 'Approved', 'approved'],
      ['done', 'Implemented', 'done'],
    ])
  })

  it('reads approval records from before statuses with their old meaning', () => {
    expect(frameStatusOf(null, DEFAULT_FRAME_STATUSES).name).toBe('Draft')
    expect(frameStatusOf(legacy('needs_review'), DEFAULT_FRAME_STATUSES).name).toBe('Ready for review')
    expect(frameStatusOf(legacy('ready_for_dev'), DEFAULT_FRAME_STATUSES).name).toBe('Approved')
    /* an old needs_review was a sign-off an edit undid: the editor still says so */
    expect(isReopened(legacy('needs_review'))).toBe(true)
    expect(statusView(legacy('ready_for_dev'), DEFAULT_FRAME_STATUSES)).toEqual({
      status: 'Approved',
      statusCategory: 'approved',
      approvalStatus: 'ready_for_dev',
    })
  })

  it('records a status with who set it, keeping the legacy reading for older agents', () => {
    expect(statusRecord(named('Draft'), DEFAULT_FRAME_STATUSES, by)).toBeNull()
    expect(statusRecord(named('Changes requested'), DEFAULT_FRAME_STATUSES, by)).toEqual({
      status: 'draft',
      statusId: 'changes',
      category: 'draft',
      approvedBy: 'Bryan',
      approvedByUserId: 'u-bryan',
      approvedAt: 100,
      approvedFrameUpdatedAt: 50,
    })
    const approved = statusRecord(named('Approved'), DEFAULT_FRAME_STATUSES, { ...by, agentName: 'Claude' })
    expect(approved).toMatchObject({ status: 'ready_for_dev', category: 'approved', approvedVia: 'Claude' })
    expect(frameStatusOf(approved, DEFAULT_FRAME_STATUSES).name).toBe('Approved')
  })

  it('finds a status by id, name, category or legacy value', () => {
    expect(findFrameStatus(DEFAULT_FRAME_STATUSES, 'changes requested')?.id).toBe('changes')
    expect(findFrameStatus(DEFAULT_FRAME_STATUSES, 'review')?.name).toBe('Ready for review')
    expect(findFrameStatus(DEFAULT_FRAME_STATUSES, 'ready_for_dev')?.name).toBe('Approved')
    expect(findFrameStatus(DEFAULT_FRAME_STATUSES, 'done')?.name).toBe('Implemented')
    expect(findFrameStatus(DEFAULT_FRAME_STATUSES, '__proto__')).toBeUndefined()
  })

  it('validates a workspace list: every category kept, unique names, grouped by category', () => {
    const list = [
      { id: 'live', name: 'Live', color: '#0177D3', category: 'done' },
      { id: 'wip', name: 'WIP', color: '#999999', category: 'draft' },
      { id: 'fixes', name: 'Needs fixes', color: '#e5322d', category: 'draft' },
      { id: 'look', name: 'Look at me', color: '#d97706', category: 'review' },
      { id: 'ok', name: 'OK to build', color: '#16a34a', category: 'approved' },
    ]
    const parsed = parseFrameStatuses(list) as FrameStatus[]
    expect(parsed.map((s) => s.id)).toEqual(['wip', 'fixes', 'look', 'ok', 'live'])
    expect(parsed[4]?.color).toBe('#0177d3')
    /* a list without a `changes` status sends reviewed frames to its last draft status */
    expect(changesRequestedStatus(parsed).id).toBe('fixes')
    expect(readyForReviewStatus(parsed).id).toBe('look')
    expect(parseFrameStatuses(list.slice(0, 4))).toBe('keep at least one approved status')
    expect(parseFrameStatuses([...list, { ...list[0]!, id: 'other' }])).toBe('two statuses are called “Live”')
  })
})

describe('frame statuses on a canvas', () => {
  const owner = actions.resolveActor({ name: 'Bryan', kind: 'user' })

  function frameOn(workspaceId?: string) {
    const canvas = store.createCanvas('Statuses', PERSON.id, workspaceId)
    const frame = actions.createFrame(
      canvas.id,
      { name: 'Home', html: '<h1>Home</h1>', width: 400, height: 300 },
      owner,
    )!
    return { canvas, frame }
  }

  it('reads a workspace’s own statuses, and the defaults elsewhere', () => {
    const own: FrameStatus[] = [
      { id: 'todo', name: 'To do', color: '#999999', category: 'draft' },
      { id: 'qa', name: 'QA', color: '#d97706', category: 'review' },
      { id: 'go', name: 'Go', color: '#16a34a', category: 'approved' },
      { id: 'shipped', name: 'Shipped', color: '#0177d3', category: 'done' },
    ]
    rememberFrameStatuses('ws-1', own)
    const { frame } = frameOn('ws-1')
    expect(actions.frameStatusesFor(frame.canvasId).map((s) => s.name)).toEqual(['To do', 'QA', 'Go', 'Shipped'])
    actions.setFrameStatus(frame.id, own[1]!, { user: PERSON })
    expect(actions.frameStatusView(store.getFrame(frame.id)!)).toMatchObject({ status: 'QA', statusCategory: 'review' })
    expect(actions.frameStatusesFor(frameOn().canvas.id)).toEqual(DEFAULT_FRAME_STATUSES)
  })

  it('moves a signed-off frame to Ready for review when its design changes, and only then', () => {
    const { frame } = frameOn()
    actions.setFrameApproval(frame.id, true, PERSON)
    expect(actions.frameStatusView(store.getFrame(frame.id)!).status).toBe('Approved')
    actions.updateFrame(frame.id, { name: 'Home (final)' }, owner)
    expect(actions.frameStatusView(store.getFrame(frame.id)!).status).toBe('Approved')
    actions.updateFrame(frame.id, { html: '<h1>Home, changed</h1>' }, owner)
    const after = store.getFrame(frame.id)!
    expect(actions.frameStatusView(after)).toMatchObject({ status: 'Ready for review', approvalStatus: 'needs_review' })
    expect(after.approval).toMatchObject({ reopened: true, approvedBy: 'Bryan' })
  })

  it('leaves a draft status alone when the design changes', () => {
    const { frame } = frameOn()
    actions.setFrameStatus(frame.id, named('Changes requested'), { user: PERSON })
    actions.updateFrame(frame.id, { html: '<h1>Fixed</h1>' }, owner)
    expect(actions.frameStatusView(store.getFrame(frame.id)!).status).toBe('Changes requested')
  })
})
