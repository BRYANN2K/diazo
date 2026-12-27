// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nextRunAt, type Automation, type Schedule } from '../shared/automations'

/* The hour of a schedule and the one of its next run, for somebody in New York.
   In a real page with a zone of its own: automationClockBrowser.test.ts. */

process.env.TZ = 'America/New_York'

const mocks = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('../src/App', () => ({ navigate: vi.fn() }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/components/AppRail', () => ({ AppRail: () => null, railLayout: '' }))
vi.mock('../src/lib/api', async (original) => {
  const actual = await original<typeof import('../src/lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      listAutomations: () => Promise.resolve(mocks.list),
      getAutomation: () => Promise.resolve(mocks.list[0]),
      listCanvases: () => Promise.resolve([]),
      integrations: () => Promise.resolve({}),
      listRuns: () =>
        Promise.resolve([{ id: 'r', status: 'ok', startedAt: OVER, endedAt: OVER + 1000, summary: 'Done' }]),
    },
  }
})

const { setLocale } = await import('../src/lib/i18n')
const { Automations } = await import('../src/pages/Automations')
const { AutomationEditor } = await import('../src/pages/AutomationEditor')
const { formatRunTime, otherZone } = await import('../src/components/AutomateShell')
const { TooltipProvider } = await import('../src/components/ui/tooltip')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Saturday 27 March 2027, noon in New York. Europe changes its hour that night, New York did on the 14th. */
const SPRING = Date.UTC(2027, 2, 27, 16)
const OVER = Date.UTC(2027, 2, 26, 13)

function automation(schedule: Partial<Schedule>, change: Partial<Automation> = {}): Automation {
  const whole: Schedule = { kind: 'weekly', weekday: 1, hour: 9, minute: 0, tz: 'Europe/Berlin', ...schedule }
  return {
    id: 'a1',
    name: 'Friday review',
    enabled: true,
    trigger: { type: 'schedule' },
    schedule: whole,
    steps: [{ id: 's1', type: 'agent', title: 'Review', prompt: 'Look', roles: ['doop'], canvasId: 'c1' }],
    nextRunAt: nextRunAt(whole, SPRING),
    lastRun: null,
    createdAt: 0,
    updatedAt: 0,
    ...change,
  }
}

let root: Root
let container: HTMLDivElement
/* the hour and its "AM" are kept together by a narrow space */
const text = () => container.textContent!.replace(/\u202f/g, ' ')
const show = (list: Automation[], page: ReactNode) => {
  mocks.list = list
  return act(async () => root.render(<TooltipProvider>{page}</TooltipProvider>))
}

beforeEach(() => {
  setLocale('en')
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

it('the list says both hours on the clock of the schedule, and names its zone', async () => {
  await show([automation({})], <Automations />)
  expect(text()).toContain('Every Monday 9:00 AM (Central European Time)')
  expect(text()).toContain('Mon, Mar 29 · 9:00 AM')
})

it('the day is the one of the schedule: 23:00 on Monday there is Tuesday here', async () => {
  await show([automation({ hour: 23, tz: 'America/Los_Angeles' })], <Automations />)
  expect(text()).toContain('Every Monday 11:00 PM (Pacific Time)')
  expect(text()).toContain('Mon, Mar 29 · 11:00 PM')
  expect(text()).not.toContain('Tue')
})

it('a change of hour in spring moves neither', () => {
  const daily: Schedule = { kind: 'daily', weekday: 0, hour: 9, minute: 0, tz: 'Europe/Berlin' }
  const hours = [0, 1, 2].map((days) =>
    formatRunTime(nextRunAt(daily, SPRING - 86_400_000 + days * 86_400_000), daily.tz),
  )
  expect(hours.map((h) => h.replace(/\u202f/g, ' '))).toEqual([
    'Sat, Mar 27 · 9:00 AM',
    'Sun, Mar 28 · 9:00 AM',
    'Mon, Mar 29 · 9:00 AM',
  ])
})

it.each(['America/New_York', 'America/Toronto', 'US/Eastern'])('names nothing for a schedule in %s', async (tz) => {
  await show([automation({ tz })], <Automations />)
  expect(text()).toContain(' · every Monday 9:00 AM')
  expect(text()).toContain('Mon, Mar 29 · 9:00 AM')
  expect(text()).not.toContain('Time)')
})

it('names no zone where no hour shows: an automation that waits for an approval', async () => {
  await show([automation({}, { trigger: { type: 'approval', canvasId: 'c1' }, nextRunAt: null })], <Automations />)
  expect(text()).not.toContain('Central European Time')
})

it('the editor names it beside the schedule and beside the next run; a run that is over stays on our clock', async () => {
  await show([automation({})], <AutomationEditor automationId="a1" />)
  expect(text().split('Central European Time')).toHaveLength(3)
  expect(text()).toContain('Next runMon, Mar 29 · 9:00 AMCentral European Time')
  /* 13:00 UTC, 14:00 in Berlin */
  expect(text()).toContain('Fri, Mar 26 · 9:00 AM')
})

it('writes the zone in Portuguese', async () => {
  setLocale('pt-BR')
  await show([automation({})], <Automations />)
  expect(text()).toContain('(Horário da Europa Central)')
  expect(otherZone('Asia/Tokyo')).toBe('Horário Padrão do Japão')
})

it('a zone that this browser does not know falls back to our clock, unnamed', () => {
  expect(otherZone('Mars/Olympus')).toBeUndefined()
  expect(formatRunTime(OVER, 'Mars/Olympus')).toBe(formatRunTime(OVER))
})
