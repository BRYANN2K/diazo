import type { Meta, StoryObj } from '@storybook/react-vite'
import { AsciiJellyfish } from '@/components/abyss/AsciiJellyfish'
import { cn } from '@/lib/utils'

/**
 * The tokens every component is built from (docs/design/interface.md),
 * read live from the stylesheet so a token change shows up here before
 * anyone touches a component. Light is the default theme; the toolbar flips it.
 */
const meta = { title: 'Foundations' } satisfies Meta
export default meta

type Story = StoryObj<typeof meta>

type Swatch = { token: string; cls: string; role: string }

const ROLES: Swatch[] = [
  { token: '--ground', cls: 'bg-ground', role: 'the canvas around the frames, a block of code' },
  { token: '--paper', cls: 'bg-paper', role: 'a page, a column, the bar, a menu, a dialog' },
  { token: '--surface', cls: 'bg-surface', role: 'the same as paper' },
  { token: '--fill', cls: 'bg-fill', role: 'at rest: a compact field, a key cap' },
  { token: '--fill-2', cls: 'bg-fill-2', role: 'what is on or chosen, a button that is off' },
  { token: '--fill-3', cls: 'bg-fill-3', role: 'under the pointer, on what already has fill 2' },
  { token: '--line', cls: 'bg-line', role: 'a 1px rule, the edge of a column or a menu' },
  { token: '--edge', cls: 'bg-edge', role: 'the 1px ring of a field and of an outlined button' },
  { token: '--ink', cls: 'bg-ink', role: 'text, glyphs, focus, the main button of a view' },
  { token: '--ink-2', cls: 'bg-ink-2', role: 'soft ink: a second line, a label, a placeholder' },
  { token: '--on-ink', cls: 'bg-on-ink', role: 'words and marks on ink and on danger' },
]

const SIGNALS: Swatch[] = [
  { token: '--you', cls: 'bg-you', role: 'you, and what waits for your answer' },
  { token: '--life', cls: 'bg-life', role: 'any agent: its cursor, its name, what it draws' },
  { token: '--others', cls: 'bg-others', role: 'another person' },
  { token: '--on-mark', cls: 'bg-on-mark', role: 'words and thin edges on the three, in both themes' },
  { token: '--fix', cls: 'bg-fix', role: 'Review Ink: fix this' },
  { token: '--keep', cls: 'bg-keep', role: 'Review Ink: keep this' },
  { token: '--idea', cls: 'bg-idea', role: 'Review Ink: an idea' },
  { token: '--danger', cls: 'bg-danger', role: 'a failure, or what will be deleted, always with words' },
  { token: '--overlay', cls: 'bg-overlay', role: 'the points of a path and the links of a prototype, for now' },
  { token: '--trace', cls: 'bg-trace', role: 'what is drawn over the frames: black, or white on a dark page' },
  { token: '--tag', cls: 'bg-tag', role: 'a tag and the size of what is picked, black in both themes' },
]

function Swatches({ list }: { list: Swatch[] }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {list.map((c) => (
        <div key={c.token} className="flex items-center gap-3 rounded-card bg-surface p-2.5 shadow-ring">
          <span className={cn('size-9 flex-none rounded-control shadow-ring', c.cls)} />
          <span className="min-w-0">
            <span className="block text-micro text-ink">{c.token}</span>
            <span className="block text-caption text-ink-3">{c.role}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

/** The roles in the theme the toolbar is set to. */
export const Colours: Story = {
  render: () => (
    <div className="flex max-w-[760px] flex-col gap-6">
      <Swatches list={ROLES} />
      <Swatches list={SIGNALS} />
    </div>
  ),
}

function PaletteColumn({ name, note }: { name: string; note: string }) {
  return (
    <div className="flex flex-col gap-4 rounded-sheet bg-paper p-5 text-ink shadow-ring">
      <p className="text-heading font-medium">
        {name} <span className="text-ink-3">{note}</span>
      </p>
      <Swatches list={ROLES} />
      <Swatches list={SIGNALS} />
    </div>
  )
}

/** The two themes side by side. */
export const Palette: Story = {
  name: 'Palette, light and dark',
  globals: { theme: 'light' },
  render: () => (
    <div className="grid max-w-[1200px] grid-cols-1 gap-4 lg:grid-cols-2">
      <PaletteColumn name="Light" note="the default" />
      <div className="dark rounded-sheet">
        <PaletteColumn name="Dark" note="chosen, or from the computer" />
      </div>
    </div>
  ),
}

const FACES = [
  {
    token: '--font-ui / --font-display',
    cls: 'font-sans',
    family: 'Geist',
    weights: '400 · 500',
    role: 'Everything one reads or clicks: also the name of a frame, a size, a time, an ID, a commit, the key of a command in a menu.',
    sample: 'Make the hero calmer and keep one call to action.',
  },
  {
    token: '--font-label',
    cls: 'font-label',
    family: 'Share Tech Mono',
    weights: '400',
    role: 'A tag, which is a name, a few words or a distance on yellow, cyan, pink or black. And code, with secret keys. A letter it does not have, like the ř, is drawn in Geist.',
    sample: 'Antonín Dvořák · dpk_7Q2m · claude update',
  },
  {
    token: '--font-title',
    cls: 'font-title font-medium uppercase tracking-[-0.03em]',
    family: 'Chivo Mono',
    weights: '500',
    role: 'The title of a page of the house, and the front door, in capitals. The pages take it in lots 5 and 6.',
    sample: 'Agent keys',
  },
] as const

/** The three faces, self-hosted from src/assets/fonts (OFL). */
export const Typefaces: Story = {
  render: () => (
    <div className="flex max-w-[760px] flex-col gap-5">
      {FACES.map((f) => (
        <div key={f.token} className="flex flex-col gap-2 border-b border-line-soft pb-5">
          <span className={cn(f.cls, 'text-title text-ink')}>{f.sample}</span>
          <span className={cn(f.cls, 'text-body text-ink-2')}>
            The quick brown fox jumps over the lazy dog · 0123456789 · ⌘⌥⇧
          </span>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-caption text-ink-3">
            <span>{f.token}</span>
            <span className="text-ink-2">{f.family}</span>
            <span>{f.weights}</span>
          </div>
          <p className="max-w-[60ch] text-caption text-ink-3">{f.role}</p>
        </div>
      ))}
      <div className="flex flex-wrap gap-3 font-label text-caption">
        <span className="bg-you px-1.25 text-on-mark">Landing Hero</span>
        <span className="bg-life px-1.25 text-on-mark">Diazo, 3 of 5</span>
        <span className="bg-others px-1.25 text-on-mark">Inès</span>
        <span className="bg-on-mark px-1.25 text-white">24</span>
      </div>
      <p className="text-caption text-ink-3">Figures have one width everywhere.</p>
    </div>
  ),
}

const SIZES = [
  {
    name: 'Page title',
    spec: '32 / 36',
    cls: 'text-title font-medium',
    sample: 'Three-step signup',
    steps: 'text-title, text-display',
  },
  {
    name: 'Dialog title',
    spec: '16 / 24',
    cls: 'text-heading font-medium',
    sample: 'Share Marketing site',
    steps: 'text-heading, text-lead',
  },
  {
    name: 'Everything',
    spec: '13 / 18',
    cls: 'text-body',
    sample: 'Make the hero calmer and keep one call to action.',
    steps: 'text-body, text-label, text-copy',
  },
  {
    name: 'Second line',
    spec: '12 / 17',
    cls: 'text-meta',
    sample: 'Claude Code · step 3 of 5 · 0:42',
    steps: 'text-meta, text-caption, text-micro',
  },
] as const

/** Four sizes, in the two themes. The role steps the screens use resolve onto them. */
export const TypeScale: Story = {
  name: 'Type scale',
  render: () => (
    <div className="flex max-w-[860px] flex-col">
      {SIZES.map((s) => (
        <div key={s.name} className="flex items-baseline gap-6 border-b border-line-soft py-4">
          <span className="w-[140px] flex-none text-micro text-ink-3">
            {s.name}
            <br />
            {s.spec}
          </span>
          <span className={cn(s.cls, 'min-w-0 flex-1 truncate text-ink')}>{s.sample}</span>
          <span className="hidden w-[200px] flex-none text-micro text-ink-3 sm:block">{s.steps}</span>
        </div>
      ))}
      <p className="pt-4 text-caption text-ink-3">
        500 is for a button, a tab, a name and a title. 400 is for the rest. Nothing is bolder.
      </p>
    </div>
  ),
}

const RADII = [
  ['--radius-tick', '4', 'rounded-tick', 'a tick, a count'],
  ['--radius-tag', '6', 'rounded-tag', 'a badge, a small well'],
  ['--radius-row', '6', 'rounded-row', 'a row, a menu line; a button or a field up to 30px'],
  ['--radius-control', '8', 'rounded-control', 'a taller button or field, a tool, a notice, segments'],
  ['--radius-field', '8', 'rounded-field', 'a callout, a box of a few lines'],
  ['--radius-menu', '10', 'rounded-menu', 'a menu, a popover'],
  ['--radius-bar', '12', 'rounded-bar', 'the bar, the islands'],
  ['--radius-panel', '12', 'rounded-panel', 'a floating side panel'],
  ['--radius-sheet', '16', 'rounded-sheet', 'a dialog'],
  ['--radius-card', '16', 'rounded-card', 'a card in a page'],
  ['--radius-cover', '14', 'rounded-cover', 'a canvas’s picture'],
  ['--radius-hero', '26', 'rounded-hero', 'Home’s composer'],
] as const

const SPACE = [4, 8, 12, 16, 24, 32, 48] as const

const SHADOWS = [
  ['shadow-ring', 'a picture or a preview that needs an edge'],
  ['shadow-panel', 'a side panel: a line, no shadow'],
  ['shadow-bar', 'the bar, an island, a card above the bar'],
  ['shadow-pop', 'a menu, a tip, a notice'],
  ['shadow-modal', 'a dialog'],
] as const

export const ShapeAndDepth: Story = {
  name: 'Radius, space, depth',
  render: () => (
    <div className="flex max-w-[860px] flex-col gap-10">
      <div className="flex flex-wrap gap-6">
        {RADII.map(([token, px, cls, role]) => (
          <div key={token} className="flex w-[140px] flex-col items-center gap-2 text-center">
            <span className={cn('size-16 bg-surface shadow-ring', cls)} />
            <span className="text-micro text-ink">
              {token} · {px}
            </span>
            <span className="text-micro text-ink-2">{cls}</span>
            <span className="text-caption text-ink-3">{role}</span>
          </div>
        ))}
      </div>
      <div className="flex items-end gap-4">
        {SPACE.map((px) => (
          <div key={px} className="flex flex-col items-center gap-2">
            <span className="rounded-tag bg-life-wash" style={{ width: px, height: px }} />
            <span className="text-micro text-ink-3">{px}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-6">
        {SHADOWS.map(([cls, role]) => (
          <div key={cls} className="flex flex-col items-center gap-2">
            <span className={cn('h-16 w-28 rounded-card bg-surface', cls)} />
            <span className="text-micro text-ink">{cls}</span>
            <span className="text-caption text-ink-3">{role}</span>
          </div>
        ))}
      </div>
    </div>
  ),
}

/** What the chrome is painted with: opaque, whatever is behind it. The names are Abyss's. */
export const Glass: Story = {
  name: 'Surfaces of the chrome',
  render: () => (
    <div className="relative h-[420px] max-w-[860px] overflow-hidden rounded-sheet bg-ground">
      <AsciiJellyfish count={4} className="absolute inset-0" />
      <div className="absolute top-10 left-10 flex w-[300px] flex-col gap-2 rounded-card p-5 glass">
        <p className="text-heading font-medium text-ink">glass</p>
        <p className="text-body text-ink-2">The bar, the top islands, the cards above the bar.</p>
        <p className="text-micro text-ink-3">opaque · 1px line · 0 4 14 at 6%</p>
      </div>
      <div className="absolute right-10 bottom-10 flex w-[300px] flex-col gap-2 rounded-sheet p-5 glass-strong">
        <p className="text-heading font-medium text-ink">glass-strong</p>
        <p className="text-body text-ink-2">Menus and tips, and dialogs with shadow-modal.</p>
        <p className="text-micro text-ink-3">opaque · 1px line · 0 12 32 at 12%</p>
      </div>
    </div>
  ),
}

const DURATIONS = [
  ['--dur-instant', '80ms', 'hover in, an active row'],
  ['--dur-fast', '140ms', 'hover out'],
  ['--dur-press', '160ms', 'a press: scale(.97)'],
  ['--dur-base', '200ms', 'enters, a tab glide'],
  ['--dur-slow', '280ms', 'panels, a shared expand'],
  ['--dur-slower', '420ms', 'a number roll'],
] as const

const CURVES = [
  ['ease-abyss', 'cubic-bezier(.23,1,.32,1): slow and organic, every chrome move'],
  ['ease-out', 'enter (the same curve)'],
  ['ease-in-out', 'move between two states'],
  ['ease-exit', 'leave, at 70% of the enter time'],
  ['ease-spring-soft', 'dialogs, toasts (400ms)'],
  ['ease-spring-snap', 'the sheet under a segment, the thumb of a switch (320ms)'],
] as const

/** Hover a row to replay its curve; press the button. Under reduced motion every move becomes a short fade. */
export const Motion: Story = {
  render: () => (
    <div className="flex max-w-[860px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        {DURATIONS.map(([token, ms, role]) => (
          <div key={token} className="flex items-baseline gap-4 border-b border-line-soft pb-2">
            <span className="w-[140px] flex-none text-micro text-ink">{token}</span>
            <span className="w-[60px] flex-none text-micro text-ink-2">{ms}</span>
            <span className="text-caption text-ink-3">{role}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        {CURVES.map(([curve, role]) => (
          <div key={curve} className="group flex items-center gap-4 rounded-row px-2 py-1.5 hover:bg-fill-2">
            <span className="w-[140px] flex-none text-micro text-ink">{curve}</span>
            <span className="relative h-2 flex-1 bg-fill">
              <span
                className={cn(
                  'absolute top-0 left-0 size-2 rounded-full bg-signal transition-[left] duration-slower group-hover:left-[calc(100%-8px)]',
                  curve,
                )}
              />
            </span>
            <span className="w-[260px] flex-none text-caption text-ink-3">{role}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-4">
        <button type="button" className="press h-9 rounded-control bg-action px-4 text-body font-medium text-on-action">
          Press me
        </button>
      </div>
    </div>
  ),
}
