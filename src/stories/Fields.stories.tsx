import type { Meta, StoryObj } from '@storybook/react-vite'
import { useRef, useState } from 'react'
import { NameTags, NamedTextarea } from '@/components/NameTags'
import type { TaggedPiece } from '@/lib/nameTags'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Radio } from '@/components/ui/radio'
import { Field } from '@/components/ui/field'
import { Checkbox, CheckboxCard } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import { NumberField, ColorField } from '@/components/ui/property-field'
import { RotationIcon } from '@/components/ui/icons'
import { SearchField } from '@/components/ui/search-field'

const meta = { title: 'Primitives/Fields' } satisfies Meta
export default meta

type Story = StoryObj<typeof meta>

export const Inputs: Story = {
  render: () => (
    <div className="flex max-w-[420px] flex-col gap-5">
      <Field label="Canvas name" hint="Shown in the tab and on the home tiles." htmlFor="f1">
        <Input id="f1" placeholder="Untitled canvas" />
      </Field>
      <Field label="Website URL" htmlFor="f2">
        <Input id="f2" inputSize="lg" placeholder="https://example.com" />
      </Field>
      <Field label="Plain label" htmlFor="f3">
        <Input id="f3" inputSize="sm" placeholder="Small field" />
      </Field>
      <Field label="Brief" htmlFor="f4">
        <Textarea id="f4" rows={3} placeholder="What should the agent design?" />
      </Field>
    </div>
  ),
}

/** `error` says why a value is refused: 2px of danger round the field, the reason 6px under it. A screen reader reads
 *  both. */
export const Wrong: Story = {
  name: 'A wrong field',
  render: function Wrong() {
    const [port, setPort] = useState('99999')
    const wrong = !/^\d+$/.test(port) || Number(port) > 65535
    return (
      <div className="flex max-w-[420px] flex-col gap-5">
        <Field label="Port" htmlFor="w1" error={wrong ? 'A number from 0 to 65535.' : undefined}>
          <Input id="w1" value={port} onChange={(e) => setPort(e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="w2" error="Two lines at most.">
          <Textarea id="w2" rows={3} defaultValue={'One\nTwo\nThree'} />
        </Field>
      </div>
    )
  },
}

/** `variant="well"`: the same field, by its older name. */
export const Wells: Story = {
  render: () => (
    <div className="flex max-w-[420px] flex-col gap-5">
      <Input variant="well" placeholder="Invite by email (doop account)" aria-label="Invite by email" />
      <Input variant="well" inputSize="lg" placeholder="https://example.com/pricing" aria-label="Website URL" />
      <Textarea
        variant="well"
        rows={2}
        placeholder="What is this design? One or two lines helps people find it."
        aria-label="Description"
      />
    </div>
  ),
}

/** `variant="code"`: the HTML editor, ink on the ground colour. */
export const CodeEditor: Story = {
  name: 'Textarea (code)',
  render: () => (
    <Textarea
      variant="code"
      className="h-[160px] max-w-[420px]"
      aria-label="Frame HTML"
      spellCheck={false}
      defaultValue={'<!doctype html>\n<html>\n  <body>\n    <h1>Pricing</h1>\n  </body>\n</html>'}
    />
  ),
}

/** The field of a list. Variants under Primitives/Controls. */
export const Search: Story = {
  name: 'Search field',
  render: () => <SearchField className="w-[220px]" placeholder="Search canvases" aria-label="Search canvases" />,
}

function CheckboxDemo() {
  const [on, setOn] = useState(true)
  return (
    <div className="flex max-w-[420px] flex-col gap-4">
      <label className="flex items-center gap-2.5 text-body">
        <Checkbox checked={on} onChange={(e) => setOn(e.target.checked)} /> Extract the design system too
      </label>
      <CheckboxCard
        checked={!on}
        onChange={(checked) => setOn(!checked)}
        title="Pricing page"
        description="3 frames · edited 2d ago"
      />
      {/* no label around it: the square takes the click by itself */}
      <Checkbox aria-label="On its own" checked={on} onChange={(e) => setOn(e.target.checked)} />
      <Checkbox aria-label="Not available" checked disabled readOnly />
      <div className="w-[260px]">
        <CheckboxCard
          checked={on}
          onChange={setOn}
          title="Import every page of the website, including the ones behind a sign-in"
          description="https://www.example.com/a/path/that/never/ends/and-cannot-break/index.html"
        />
      </div>
    </div>
  )
}

export const Checkboxes: Story = { render: () => <CheckboxDemo /> }

export const Radios: Story = {
  name: 'Radio',
  render: function Radios() {
    const [mode, setMode] = useState('fixed')
    return (
      <div className="flex flex-col gap-3">
        {['fixed', 'hug', 'fill'].map((one) => (
          <label key={one} className="flex items-center gap-2.5 text-body">
            <Radio name="mode" checked={mode === one} onChange={() => setMode(one)} /> {one}
          </label>
        ))}
        <label className="flex items-center gap-2.5 text-body text-ink-2">
          <Radio name="off" checked readOnly disabled /> not available
        </label>
      </div>
    )
  },
}

export const ProgressBar: Story = {
  name: 'Progress',
  render: () => (
    <div className="flex max-w-[240px] flex-col gap-3">
      <Progress value={3} max={10} aria-label="Free tasks left" />
      <span className="text-caption text-ink-faint">3 of 10 free tasks left.</span>
    </div>
  ),
}

export const InspectorFields: Story = {
  render: function InspectorFields() {
    const [x, setX] = useState(24)
    const [rotation, setRotation] = useState(0)
    const [opacity, setOpacity] = useState(100)
    const [radius, setRadius] = useState(0)
    const [color, setColor] = useState<string | null>('#0177d3')
    return (
      <div className="flex w-[220px] flex-col gap-2">
        <NumberField label="X position" prefix="X" value={x} unit="" onCommit={setX} />
        <NumberField
          label="Rotation"
          prefix={<RotationIcon size="rail" />}
          value={rotation}
          unit="°"
          onCommit={setRotation}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <NumberField
            label="Opacity"
            prefix="◐"
            value={opacity}
            max={100}
            slider={[0, 100]}
            unit="%"
            onCommit={setOpacity}
          />
          <NumberField
            label="Corner radius"
            prefix="◜"
            value={radius}
            slider={[0, 100]}
            unit="px"
            onCommit={setRadius}
          />
        </div>
        <NumberField label="Disabled position" prefix="Y" value={0} unit="" disabled onCommit={() => {}} />
        <ColorField label="Fill color" value={color} onCommit={setColor} />
      </div>
    )
  },
}

const NAMED: TaggedPiece[] = [
  { text: '@Maya', who: 'you' },
  { text: ' or ' },
  { text: '@Noé', who: 'others' },
  { text: ', ask ' },
  { text: '@Claude Code', who: 'agent' },
  { text: ' and @Nobody' },
]

/** The names in a comment: in the words one reads, and behind a field, where no letter moves. */
export const Names: Story = {
  render: function Names() {
    const field = useRef<HTMLTextAreaElement>(null)
    return (
      <div className="flex max-w-[300px] flex-col gap-4 text-body text-ink">
        <p className="m-0">
          <NameTags pieces={NAMED} />
        </p>
        <NamedTextarea
          fieldRef={field}
          pieces={NAMED}
          readOnly
          rows={2}
          className="block"
          aria-label="A comment"
          value={NAMED.map(({ text }) => text).join('')}
        />
      </div>
    )
  },
}
