import type { Meta, StoryObj } from '@storybook/react-vite'
import { AsciiJellyfish } from '@/components/abyss/AsciiJellyfish'
import { JellyGlyph } from '@/components/abyss/JellyGlyph'

/**
 * The agent's living signature (docs/design/abyss.md, Jellyfish). A hero field
 * for Sign in and Home, a mini jelly as the working glyph. 30 fps at most,
 * paused when the tab is hidden or the canvas is off screen, one still frame
 * under reduced motion; the palette follows the theme.
 */
const meta = {
  title: 'Marks/Jellyfish',
  component: AsciiJellyfish,
  args: { variant: 'hero', count: 5, density: 1, seed: 7, still: false },
  argTypes: {
    variant: { control: 'inline-radio', options: ['hero', 'mini'] },
    count: { control: { type: 'range', min: 1, max: 10, step: 1 } },
    density: { control: { type: 'range', min: 0.5, max: 2, step: 0.25 } },
    palette: { control: 'inline-radio', options: [undefined, 'dark', 'light'] },
  },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof AsciiJellyfish>
export default meta

type Story = StoryObj<typeof meta>

/** The hero field: jellies rising slowly through the glyph grid. */
export const Hero: Story = {
  render: (args) => (
    <div className="relative h-[560px] bg-ground">
      <AsciiJellyfish {...args} className="absolute inset-0" />
    </div>
  ),
}

/** Home keeps its composer's column clear: `avoid` bands are fractions of the width. */
export const HeroAroundAComposer: Story = {
  name: 'Hero, composer column kept clear',
  args: { count: 6, avoid: [[0.28, 0.72]] },
  render: (args) => (
    <div className="relative flex h-[560px] items-center justify-center bg-ground">
      <AsciiJellyfish {...args} className="absolute inset-0" />
      <div className="relative w-[520px] rounded-sheet p-5 glass">
        <p className="text-lead text-ink-3">Pricing page with a yearly toggle</p>
      </div>
    </div>
  ),
}

/** What reduced motion gets: the same scene, held. */
export const Still: Story = {
  args: { still: true },
  render: Hero.render,
}

/** One jelly of dots, pulsing in place. */
export const Mini: Story = {
  args: { variant: 'mini' },
  parameters: { layout: 'padded' },
  render: (args) => (
    <div className="flex items-end gap-6">
      {[24, 48, 96, 160].map((px) => (
        <div key={px} className="flex flex-col items-center gap-2">
          <div className="rounded-card bg-well" style={{ width: px, height: px }}>
            <AsciiJellyfish {...args} />
          </div>
          <span className="font-mono text-micro text-ink-3">{px}</span>
        </div>
      ))}
    </div>
  ),
}

/** The working glyph: shown only while an agent works. */
export const WorkingGlyph: Story = {
  name: 'Working glyph',
  parameters: { layout: 'padded' },
  render: () => (
    <div className="flex flex-col gap-8">
      <div className="flex items-end gap-6">
        {([18, 20, 24, 32, 44] as const).map((size) => (
          <div key={size} className="flex flex-col items-center gap-2">
            <JellyGlyph size={size} />
            <span className="font-mono text-micro text-ink-3">{size}</span>
          </div>
        ))}
      </div>
      <div className="flex w-[440px] items-center gap-3 rounded-card p-2.5 glass">
        <JellyGlyph size={32} label="Diazo is working" className="bg-fill shadow-none" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-body font-medium text-ink">Drafting Pricing — Toggle</span>
          <span className="font-mono text-micro text-ink-3">Diazo · step 3 of 5 · 0:42</span>
        </span>
      </div>
    </div>
  ),
}
