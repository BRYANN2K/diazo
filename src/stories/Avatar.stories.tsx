import type { Meta, StoryObj } from '@storybook/react-vite'
import { Avatar, AvatarStack, initials, type AvatarPerson } from '@/components/ui/avatar'

/**
 * Who is here, as one face on a 2px surface collar. A person is a disc with
 * their initials, yellow for you and pink for another; an agent is a cyan
 * square with corners of 4 and one letter, and wears a cyan ring, edged in
 * black, while it works. The colours are the same in both themes. The same face
 * sits in the canvas's presence pill (24px), on a canvas card (18px), in member
 * rows (32px) and on the dashboard's account button (30px).
 */
const meta = {
  title: 'Primitives/Avatar',
  component: Avatar,
  args: { name: 'Kevin Goedecke', who: 'you', size: 24, working: false },
  argTypes: {
    who: { control: 'radio', options: ['you', 'agent', 'others'] },
    size: { control: { type: 'range', min: 16, max: 48, step: 2 } },
    working: { control: 'boolean' },
    stacked: { table: { disable: true } },
  },
} satisfies Meta<typeof Avatar>
export default meta

type Story = StoryObj<typeof meta>

export const Playground: Story = {}

const PEOPLE: AvatarPerson[] = [
  { id: 'u1', name: 'Kevin Goedecke', who: 'you' },
  { id: 'u2', name: 'Mia Chen', who: 'others' },
  { id: 'u3', name: 'Sam Ortiz', who: 'others' },
  { id: 'u4', name: 'Jo Park', who: 'others' },
  { id: 'u5', name: 'Lee Wong', who: 'others' },
]

/** One rule for the letters: first and last initial, one letter of a lone name, a dot for none. */
export const People: Story = {
  render: () => (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        {PEOPLE.slice(0, 3).map((p) => (
          <Avatar key={p.id} name={p.name} who={p.who} />
        ))}
        <Avatar name="Madonna" who="others" />
        <Avatar name="" who="others" />
      </div>
      <div className="flex items-center gap-4 text-caption text-ink-faint">
        {['Kevin Goedecke', 'Mary Jane Watson', 'Madonna', ''].map((n) => (
          <span key={n || 'none'}>
            {JSON.stringify(n)} gives {initials(n)}
          </span>
        ))}
      </div>
    </div>
  ),
}

/* a stand-in for an uploaded photo: a gradient disc, so the story needs no asset */
const PHOTO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6b26b"/><stop offset="1" stop-color="#6b5bf6"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="26" r="11" fill="#fff" opacity=".9"/><path d="M12 60c2-14 10-20 20-20s18 6 20 20z" fill="#fff" opacity=".9"/></svg>',
  )

/** A photo from Settings → Your account fills the disc in place of the initials, at every size and in a stack. */
export const Photo: Story = {
  render: () => (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-5">
        {[18, 24, 28, 32].map((size) => (
          <Avatar key={size} name="Kevin Goedecke" image={PHOTO} who="you" size={size} />
        ))}
      </div>
      <AvatarStack people={PEOPLE.map((p, i) => (i === 1 ? { ...p, image: PHOTO } : p))} />
    </div>
  ),
}

/** Agents: one letter on a cyan square, the built-in one and the ones from outside alike; a
 *  ringed face is one that is working right now. */
export const Agents: Story = {
  render: () => (
    <div className="flex items-center gap-5">
      <Avatar name="Claude Code" who="agent" working />
      <Avatar name="Codex" who="agent" working />
      <Avatar name="Cursor" who="agent" />
      <Avatar name="Diazo" who="agent" />
      <Avatar name="Diazo" who="agent" working />
      <Avatar name="Diazo Reviewer" who="agent" />
    </div>
  ),
}

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-5">
      {[18, 24, 28, 32].map((size) => (
        <Avatar key={size} name="Kevin Goedecke" who="you" size={size} />
      ))}
      <span className="text-caption text-ink-faint">
        18 on a canvas card · 24 in the presence pill · 28–32 in menus and rows
      </span>
    </div>
  ),
}

/** The first three and a "+N" disc; the row's tooltip names everyone. */
export const Stack: Story = {
  render: () => (
    <div className="flex flex-col gap-5">
      <AvatarStack people={PEOPLE} />
      <AvatarStack people={PEOPLE} size={18} />
      <AvatarStack people={PEOPLE.slice(0, 2)} size={18} />
      <div className="flex">
        <Avatar name="Kevin Goedecke" who="you" stacked />
        <Avatar name="Mia Chen" who="others" stacked />
        <Avatar name="Claude Code" who="agent" working stacked />
      </div>
    </div>
  ),
}
