import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button } from '@/components/ui/button'
import { AddFileIcon, PlusIcon, SearchIcon } from '@/components/ui/icons'

const meta = {
  title: 'Primitives/Button',
  component: Button,
  args: { children: 'New canvas', variant: 'default', size: 'md' },
  argTypes: {
    variant: {
      control: 'select',
      options: [
        'default',
        'primary',
        'ghost',
        'clear',
        'glass',
        'agent',
        'danger',
        'bare',
        'bare-danger',
        'link',
        'danger-solid',
        'solid',
      ],
    },
    size: { control: 'select', options: ['pill', 'sm', 'md', 'lg', 'bar', 'icon', 'icon-sm', 'inline', 'auto'] },
    block: { control: 'boolean' },
    disabled: { control: 'boolean' },
  },
} satisfies Meta<typeof Button>
export default meta

type Story = StoryObj<typeof meta>

export const Playground: Story = {}

/** One ink primary per screen; the filled button is the workhorse, ghost sits in toolbars, agent is an action an agent will run. */
export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="primary">
        <PlusIcon width={15} height={15} strokeWidth={1.75} /> New canvas
      </Button>
      <Button>
        <AddFileIcon width={15} height={15} /> Import
      </Button>
      <Button variant="ghost">Manage</Button>
      <Button variant="agent">Ask Diazo</Button>
      <Button variant="danger">Disconnect</Button>
      <Button variant="bare">Cancel</Button>
      <Button variant="link">Codex &amp; other clients</Button>
      <Button variant="danger-solid">Retry</Button>
      <Button variant="solid" size="sm">
        Copy
      </Button>
    </div>
  ),
}

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="pill">pill</Button>
      <Button size="sm">Small</Button>
      <Button size="md">Medium</Button>
      <Button size="lg">Large</Button>
      <Button size="bar">Bar</Button>
      <Button size="icon" aria-label="Search">
        <SearchIcon />
      </Button>
      <Button size="icon-sm" aria-label="Search">
        <SearchIcon width={14} height={14} />
      </Button>
      <Button variant="bare" size="inline">
        inline
      </Button>
    </div>
  ),
}

/** `size="inline"`: a text action with no box, at the caption step. `bare` for selection bars,
 *  `link` for a pointer in a card or a callout. */
export const InlineActions: Story = {
  name: 'Inline text actions',
  render: () => (
    <div className="flex max-w-[420px] flex-col gap-5">
      <div className="flex items-center justify-between rounded-control bg-paper px-3 py-2">
        <span className="text-label text-ink-soft">3 of 12 selected</span>
        <span className="flex gap-3">
          <Button variant="bare" size="inline">
            Select page
          </Button>
          <Button variant="bare" size="inline">
            Clear
          </Button>
        </span>
      </div>
      <Button variant="link" size="inline" className="self-start text-accent-ink">
        Codex &amp; other clients
      </Button>
    </div>
  ),
}

/** `size="auto"`: a button that holds more than a label grows with its lines instead of
 *  spilling out of a fixed height, and wraps and shrinks inside a narrow container. */
export const MultiLine: Story = {
  name: 'Multi-line (auto)',
  render: () => (
    <div className="flex max-w-[280px] flex-col gap-3">
      <Button size="auto">A short label</Button>
      <Button size="auto" className="flex-col gap-0.5">
        <span className="font-medium text-ink">Saved to Memory</span>
        <span className="font-normal text-label text-ink-soft">
          Primary actions use the ink button; brand blue stays for selection and focus only.
        </span>
      </Button>
    </div>
  ),
}

/** A page's header: `clear` beside the one primary, both `lg` (36px). */
export const HeaderActions: Story = {
  name: 'Header actions (a page)',
  render: () => (
    <div className="flex items-center gap-2">
      <Button variant="clear" size="lg">
        Import
      </Button>
      <Button variant="primary" size="lg" className="gap-2">
        <PlusIcon size={16} /> New canvas
      </Button>
    </div>
  ),
}

/** `glass`: a button over a picture, a frame or running text. */
export const OverAPicture: Story = {
  name: 'Over a picture (glass)',
  render: () => (
    <div className="grid h-[160px] w-[320px] place-items-center rounded-cover [background:linear-gradient(120deg,var(--signal),var(--life))]">
      <Button variant="glass">Jump to the latest</Button>
    </div>
  ),
}
