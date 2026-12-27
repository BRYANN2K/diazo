import type { Page } from 'puppeteer-core'
import { COLOR_OF_INTENT } from '../shared/reviewInk'
import type { Run, RunState } from '../shared/runs'
import type { ElementComment } from '../shared/types'
import type { UpdateStatus } from '../shared/updateCheck'
import { nextFrames } from './browser'
import type { Box } from './rightHeadRig'

/* What stands above the bar of the editor, all of it at once. */

export const BAR = '[data-editor-bar]'
export const LINE = '[data-tool-line]'
/** the line that asks, when it stands there */
export const ASKS = '[data-ask-beside]'
export const COMMENT_LINE = '[data-comment-line]'
export const CHIP = '[data-review-chip]'
export const MORE = '[data-runs-more]'
/* the box one sees: the air over a card is inside its own element */
export const CARDS = '[data-runs-more], [data-run-card] > *'
export const NOTICE = '[data-slot="toast"]'
export const VERSION = 'section[aria-labelledby="server-update-title"]'

const LATEST = 'b'.repeat(40)
const NEW_VERSION = {
  ...{ state: 'behind', install: 'docker', repo: 'example/diazo', branch: 'main', source: 'image' },
  ...{ running: 'a'.repeat(40), latest: LATEST, behindBy: 1, aheadBy: 0, compareUrl: 'https://example.com/compare' },
  commits: [{ sha: LATEST, title: 'fix: one thing', url: 'https://example.com/commit' }],
  checkedAt: '2026-12-01T10:00:00.000Z',
} satisfies UpdateStatus
/** The answers of a server with a newer version to offer. */
export const newVersion = (path: string) => (path === '/api/update-status' ? NEW_VERSION : undefined)

const run = (at: number, state: RunState): Run => ({
  ...{ id: `r${at}`, canvasId: 'c', kind: 'task', agent: 'Diazo', owner: { name: 'Tester' }, state },
  ...{ title: `Draw the page number ${at}`, taskId: `card${at}`, frameIds: [], attempt: 1 },
  ...{ tokensIn: 0, tokensOut: 0, createdAt: at, startedAt: at },
})
/** So many runs that wait for a look: two cards at most, then "n more". They are there while
 *  Agent, which a canvas opens on, is not in view. */
export const runs = (count: number) => ({
  rightTab: 'settings',
  runs: Array.from({ length: count }, (_, at) => run(at + 1, 'needs_review')),
})

/** A mark the reader left on the page, not sent yet. */
export const draftReview = {
  reviews: [
    {
      ...{ id: 'review', canvasId: 'c', pageId: 'c:page1', status: 'draft', authorName: 'Tester' },
      ...{ authorUserId: 'u', createdAt: 0 },
    },
  ],
  comments: [
    {
      ...{ id: 'mark', canvasId: 'c', pageId: 'c:page1', x: 0, y: -300, from: 'Tester', fromUserId: 'u', text: '' },
      ...{ at: 1, snippet: '', reviewId: 'review', intent: 'fix' },
      ink: {
        color: COLOR_OF_INTENT.fix,
        strokes: [
          {
            kind: 'arrow',
            points: [
              { x: 0, y: -300 },
              { x: 90, y: -260 },
            ],
          },
        ],
        bbox: { x: 0, y: -300, width: 90, height: 40 },
      },
    } as unknown as ElementComment,
  ],
}

/** The boxes on the screen of what `selector` finds, from the bar up. */
export const boxesOf = (page: Page, selector: string): Promise<Box[]> =>
  page.$$eval(selector, (all) =>
    all
      .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect()
        return { left, top, right, bottom }
      })
      .sort((a, b) => b.bottom - a.bottom),
  )

/** The one box round all that `selector` finds, or null. */
export async function groupOf(page: Page, selector: string): Promise<Box | null> {
  const boxes = await boxesOf(page, selector)
  if (!boxes.length) return null
  return {
    left: Math.min(...boxes.map((box) => box.left)),
    top: Math.min(...boxes.map((box) => box.top)),
    right: Math.max(...boxes.map((box) => box.right)),
    bottom: Math.max(...boxes.map((box) => box.bottom)),
  }
}

/** Everything has entered and has its place: each card and the line that asks come in by
 *  themselves, so every entrance is waited for. What loops never ends, and is let be. */
export async function still(page: Page): Promise<void> {
  await nextFrames(page)
  await page.evaluate(async () => {
    const entrances = document.getAnimations().filter(({ effect }) => {
      const { target } = effect as KeyframeEffect
      const inStack = target?.closest('[data-bar-dock], [data-ask-beside], [data-slot="toast-stack"], [aria-live]')
      return inStack && Number.isFinite(effect!.getComputedTiming().endTime)
    })
    await Promise.allSettled(entrances.map((one) => one.finished))
  })
  await nextFrames(page)
}
