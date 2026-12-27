import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { isSameValue, type NumberSlider } from '../../shared/sliders'
import { NumberRow, type NumberRowProps } from '../components/tune/NumberRow'

const TIME: NumberSlider = {
  kind: 'number',
  name: 'Time',
  variable: '--time',
  text: '16',
  left: '16',
  by: 'Claude Code',
  setBy: null,
  min: 5,
  max: 21,
  step: 0.25,
  unit: 'time',
}

function Row({
  slider = TIME,
  start = slider.text,
  ...props
}: { slider?: NumberSlider; start?: string } & Partial<NumberRowProps>) {
  const [text, setText] = useState(start)
  const isLeft = isSameValue(slider, text, slider.left!)
  return (
    <div className="w-72">
      <NumberRow
        slider={slider}
        text={text}
        who={isLeft ? null : 'you'}
        says={isLeft ? 'As Claude Code left it' : 'Set by you'}
        tick={isLeft ? null : { text: slider.left!, says: 'Back to 16:00, as Claude Code left it' }}
        off={null}
        onShow={setText}
        onKeep={setText}
        onKeepSoon={setText}
        onLeave={() => {}}
        onGiveBack={() => setText(start)}
        {...props}
      />
    </div>
  )
}

const meta: Meta<typeof Row> = { title: 'Editor/Tune', component: Row }
export default meta
type Story = StoryObj<typeof Row>

export const AsTheAgentLeftIt: Story = {}
export const SetByYou: Story = { args: { start: '18.75' } }
export const SetBySomebodyElse: Story = { args: { start: '12', who: 'others', says: 'Set by Noé' } }
export const JustMovedByAnAgent: Story = {
  args: { who: 'agent', says: 'Claude Code has just moved it', tick: null },
}
const BREAKS = {
  under: { holds: 7, says: 'Under 7:00, “Boats leave” goes past the edge of the frame.' },
  past: { holds: 18, says: 'Past 18:00, the title is cut on a phone.' },
}
export const RedPastTheLastValueThatHolds: Story = { args: { breaks: BREAKS } }
export const InTheRed: Story = { args: { start: '19.5', breaks: BREAKS } }
export const Off: Story = { args: { off: 'This frame is locked' } }
