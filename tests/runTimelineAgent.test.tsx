// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { RunTimeline } from '../src/components/RunTimeline'
import type { Run } from '../shared/runs'

/* RunTimeline names the agent working a run when it is an outside one
   (connected over MCP): its own external run, or a card it claimed. */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function run(extra: Partial<Run>): Run {
  return {
    id: 'run_1',
    canvasId: 'c1',
    kind: 'task',
    agent: 'Diazo',
    owner: { name: 'Ann' },
    state: 'running',
    title: 'Design a pricing page',
    frameIds: [],
    attempt: 1,
    tokensIn: 0,
    tokensOut: 0,
    createdAt: 0,
    startedAt: 0,
    ...extra,
  }
}

function render(value: Run): string {
  act(() => root.render(<RunTimeline run={value} events={[]} now={1000} />))
  return container.querySelector('[role="status"]')?.textContent ?? ''
}

it('says which outside agent runs an external run or a claimed card', () => {
  expect(render(run({ kind: 'external', agent: 'Codex' }))).toContain('with Codex')
  expect(render(run({ agent: 'Claude Code' }))).toContain('with Claude Code')
})

it('says nothing more for the resident', () => {
  expect(render(run({ agent: 'Diazo' }))).not.toContain('with')
})
