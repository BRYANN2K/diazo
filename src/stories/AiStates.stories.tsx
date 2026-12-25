import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { DraftSketch, RunLabel } from '@/components/FrameRunLabel'
import { HeldLine, HolderSquares } from '@/components/HolderMarks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { NumberRoll } from '@/components/ui/number-roll'
import { RowMark } from '@/components/ui/row-mark'
import { StatusShape } from '@/components/ui/status-shape'
import { SizeTag } from '@/components/ui/size-tag'
import { Tag } from '@/components/ui/tag'
import { ThinkingStatus } from '@/components/ui/thinking-status'

/**
 * Cyan is an agent at work: its square, the ring round a frame being written.
 * The words beside it are ink. Every AI state has a reduced-motion fallback.
 */
const meta = { title: 'Primitives/AI states' } satisfies Meta
export default meta

type Story = StoryObj<typeof meta>

export const Thinking: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <ThinkingStatus steps={['Reading the Pricing frame…', 'Checking the type tokens…', 'Writing the Team card…']} />
      <ThinkingStatus steps={[]} done="Thought for 12s · 3 frames changed" />
    </div>
  ),
}

function RollDemo() {
  const [cents, setCents] = useState(48)
  return (
    <div className="flex items-center gap-4">
      <NumberRoll value={`$0.${String(cents).padStart(2, '0')}7`} />
      <NumberRoll size="lg" value={`${(12480 + cents * 31).toLocaleString('en-US')}`} />
      <Button size="sm" onClick={() => setCents((n) => (n + 1) % 100)}>
        Spend
      </Button>
    </div>
  )
}

export const Numbers: Story = { name: 'Number roll', render: () => <RollDemo /> }

/** Who is there, where only a mark fits. Its black edge is what shows it on white. */
export const RowMarks: Story = {
  name: 'Row marks',
  render: () => (
    <div className="flex items-center gap-5 text-body text-ink">
      <span className="flex items-center gap-2">
        <RowMark who="you" /> Waits for you
      </span>
      <span className="flex items-center gap-2">
        <RowMark who="agent" /> Diazo Agent
      </span>
      <span className="flex items-center gap-2">
        <RowMark who="others" /> Mia Chen
      </span>
    </div>
  ),
}

/** A name, a few words or a distance, on the colour of who it is about. */
export const NameTags: Story = {
  name: 'Name tags',
  render: () => (
    <div className="flex items-center gap-3">
      <Tag tone="you">Landing Hero</Tag>
      <Tag tone="agent">Diazo</Tag>
      <Tag tone="others">Mia Chen</Tag>
      <Tag>Image</Tag>
      <Tag tone="trace">120</Tag>
      <SizeTag>1440 × 900</SizeTag>
    </div>
  ),
}

export const Tags: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Badge>Default</Badge>
      <Badge tone="signal">You</Badge>
      <Badge tone="agent">Writing</Badge>
      <Badge tone="ok">Connected</Badge>
      <Badge tone="caution">A11y 4 · 375</Badge>
      <Badge tone="danger">Run failed</Badge>
      <Chip>Pricing page</Chip>
      <Chip tone="agent">Opus 5.6 · high</Chip>
      <Chip on>Heroes</Chip>
    </div>
  ),
}

/** Where a frame stands: its shape says it, not its colour. A status that a
 *  workspace made has the shape of its category, in the colour it was given. */
export const Statuses: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-6 text-body text-ink">
      {(
        [
          ['ring', 'var(--ink-3)', 'Draft'],
          ['disc', 'var(--fix)', 'Changes requested'],
          ['half', 'var(--ink)', 'Ready for review'],
          ['tick', 'var(--ink)', 'Approved'],
          ['square', 'var(--ink)', 'Implemented'],
          ['half', 'var(--idea)', 'Legal check, made by a workspace'],
        ] as const
      ).map(([kind, color, name]) => (
        <span key={name} className="flex items-center gap-2">
          <StatusShape kind={kind} color={color} /> {name}
        </span>
      ))}
    </div>
  ),
}

/** On the canvas: the empty frame an agent is about to fill, the next one it
 *  made (still: one sketch at most moves on a page), and one it draws again. */
export const FrameBeingDrawn: Story = {
  name: 'Frame being drawn',
  render: () => (
    <div className="flex flex-wrap gap-12 bg-ground p-10">
      {(['Pricing', 'Checkout', 'Landing'] as const).map((name, i) => (
        <div key={name} className="flex flex-col gap-1.5">
          <div className="flex justify-between gap-2 text-meta text-ink-2">
            {name}
            <RunLabel
              note={
                i === 1
                  ? { kind: 'created', agent: 'Diazo' }
                  : { kind: 'drafting', agent: 'Diazo', step: { index: 3, total: 5 } }
              }
              folded={false}
            />
          </div>
          <div className="relative h-[225px] w-[360px] bg-surface">
            {i < 2 && <DraftSketch width={360} height={225} moving={i === 0} />}
            {i !== 1 && (
              <>
                <HeldLine />
                <HolderSquares who="agent" />
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  ),
}
