import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { isSameValue, type NumberSlider, type OptionSlider, type PlainSlider } from '../../shared/sliders'
import { ChoiceRow } from '../components/tune/ChoiceRow'
import { ColourRow } from '../components/tune/ColourRow'
import { SliderQuestion } from '../components/tune/SliderQuestion'
import { NumberRow, type NumberRowProps } from '../components/tune/NumberRow'
import { SwitchRow } from '../components/tune/SwitchRow'
import { NoSliders, TuneAsks, type GroupAsks } from '../components/tune/TuneAsks'
import { WordRow } from '../components/tune/WordRow'
import { ControlScale } from '../components/ui/control-scale'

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
export const PulledBySomebodyElse: Story = {
  args: { start: '12', who: 'others', says: 'Inês is moving it', hand: 'Inês' },
}
export const OfSeveralFramesThatDiffer: Story = {
  args: { start: '18.75', mixed: { says: '6:15 to 18:45', from: '18.75' }, tick: null },
}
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

const LEFT = { by: 'Claude Code', setBy: null }
const PAINT: OptionSlider = {
  ...LEFT,
  kind: 'colour',
  name: 'Colour',
  variable: '--paint',
  text: '#1F5C43',
  left: '#1F5C43',
  options: ['#1F5C43', '#ffffff', '#000000', '#E8C46A'],
}
const SEASON: OptionSlider = {
  ...LEFT,
  kind: 'choice',
  name: 'Season',
  variable: '--season',
  text: 'summer',
  left: 'summer',
  options: ['Summer', 'Winter'],
}
const FOUR: OptionSlider = {
  ...SEASON,
  variable: '--four',
  text: 'late-summer',
  left: 'late-summer',
  options: ['Late summer', 'Golden autumn', 'First snow', 'Early spring'],
}
const BIRDS: PlainSlider = { ...LEFT, kind: 'switch', name: 'Birds', variable: '--birds', text: 'on', left: 'on' }
const SIGN: PlainSlider = {
  ...LEFT,
  kind: 'word',
  name: 'Sign',
  variable: '--sign',
  text: '"Brightside"',
  left: '"Brightside"',
}

function useRow(slider: OptionSlider | PlainSlider, off: string | null) {
  const [text, setText] = useState(slider.text)
  const isLeft = isSameValue(slider, text, slider.left!)
  return {
    text,
    who: isLeft ? null : ('you' as const),
    says: isLeft ? 'As Claude Code left it' : 'Set by you',
    tick: isLeft ? null : { text: slider.left!, says: 'Back to what Claude Code left' },
    off,
    onKeep: setText,
    onKeepSoon: setText,
    onLeave: () => {},
    onGiveBack: () => setText(slider.text),
  }
}

/** The four kinds that are no number, as wide as in the right column. */
function OtherRows({ off = null, width = 288 }: { off?: string | null; width?: number }) {
  return (
    <ControlScale scale="editor">
      <div style={{ width }}>
        <ColourRow slider={PAINT} {...useRow(PAINT, off)} />
        <ChoiceRow slider={SEASON} {...useRow(SEASON, off)} />
        <ChoiceRow slider={FOUR} {...useRow(FOUR, off)} />
        <SwitchRow slider={BIRDS} {...useRow(BIRDS, off)} />
        <WordRow slider={SIGN} {...useRow(SIGN, off)} />
      </div>
    </ControlScale>
  )
}
export const TheOtherKinds: StoryObj<typeof OtherRows> = { render: () => <OtherRows /> }
export const TheOtherKindsNarrow: StoryObj<typeof OtherRows> = { render: () => <OtherRows width={236} /> }
export const TheOtherKindsOff: StoryObj<typeof OtherRows> = { render: () => <OtherRows off="This frame is locked" /> }

const PLACE = { kind: 'frames', frameIds: ['lake'] } as const
const WAITS = { agent: 'Diazo' }
const REQUESTS: [string, GroupAsks['rows'][number]['state']][] = [
  ['birds', { is: 'making', ...WAITS }],
  ['the snow on the mountain', { is: 'next', ...WAITS }],
  [
    'the light',
    { is: 'asks', ...WAITS, runId: 'r', question: { text: 'Which light?', options: ['Morning', 'Evening'] } },
  ],
  ['the season', { is: 'plan', ...WAITS }],
  ['clouds', { is: 'over', ...WAITS, why: { kind: 'said', text: 'The sky is one picture: nothing in it can move.' } }],
]
const ofPlace: GroupAsks = {
  place: PLACE,
  rows: REQUESTS.map(([words, state], at) => ({
    ask: { id: `ask${at}`, place: PLACE, words, step: 'sent', at },
    state,
  })),
  field: null,
  some: null,
}
/** What one asked for, in each place it may stand. */
export const Requests: StoryObj = {
  render: () => (
    <ControlScale scale="editor">
      <div className="w-72">
        <TuneAsks asks={ofPlace} isEmpty={false} />
      </div>
    </ControlScale>
  ),
}
export const NoSliderYet: StoryObj = {
  render: () => (
    <ControlScale scale="editor">
      <div className="w-72">
        <NoSliders asks={{ ...ofPlace, rows: [] }} off={null} />
      </div>
    </ControlScale>
  ),
}

/** What an agent asks, for whoever is not signed in to the catalogue: "asks somebody else", and no answer. */
function Asked({ width = 288 }: { width?: number }) {
  const ask = { text: '16', why: 'Winter light looks better at 16:00.', by: 'Claude Code', at: 1_798_380_000_000 }
  const time = { ...TIME, text: '18.75', setBy: 'noe', ask }
  const season = { ...SEASON, setBy: 'noe', ask: { ...ask, text: 'winter', why: 'The mountain has snow now.' } }
  return (
    <ControlScale scale="editor">
      <div style={{ width }}>
        <NumberRow
          slider={time}
          text={time.text}
          who="others"
          says="Set by Noé"
          tick={{ text: '16', says: 'Back to 16:00, as Claude Code left it' }}
          wish={ask.text}
          off={null}
          onShow={() => {}}
          onKeep={() => {}}
          onKeepSoon={() => {}}
          onLeave={() => {}}
          onGiveBack={() => {}}
        />
        <SliderQuestion frameId="story" slider={time} ask={time.ask} isOff={false} />
        <ChoiceRow slider={season} {...useRow(season, null)} />
        <SliderQuestion frameId="story" slider={season} ask={season.ask} isOff={false} />
      </div>
    </ControlScale>
  )
}
export const AnAgentAsks: StoryObj<typeof Asked> = { render: () => <Asked /> }
export const AnAgentAsksNarrow: StoryObj<typeof Asked> = { render: () => <Asked width={236} /> }
