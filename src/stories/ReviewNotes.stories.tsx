import type { Meta, StoryObj } from '@storybook/react-vite'
import { NoteCountList } from '@/components/FrameNoteCounts'
import { StatusShape } from '@/components/ui/status-shape'
import { TITLE_LEVEL } from '@/lib/titleFit'

const meta = { title: 'Editor/Review notes' } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

/** The marks of a review on the line over a frame. A small frame cuts its name, then
 *  loses the count to keep, then the count of ideas. The status stays. */
export const Counts: Story = {
  render: () => (
    <div className="flex flex-col gap-3 bg-ground p-6 text-meta text-ink-2">
      {(
        [
          [320, TITLE_LEVEL.words],
          [130, TITLE_LEVEL.noKeep],
          [96, TITLE_LEVEL.noIdea],
        ] as const
      ).map(([width, level]) => (
        <div key={width} className="flex items-center gap-2" style={{ width }}>
          <span className="min-w-0 flex-1 truncate">Landing page, hero</span>
          <NoteCountList counts={{ fix: 1, keep: 1, idea: 1 }} level={level} />
          <StatusShape kind="disc" color="var(--fix)" />
        </div>
      ))}
    </div>
  ),
}
