import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { MenuRule, ModelMenu, modelName } from '@/components/ModelMenu'
import { Button } from '@/components/ui/button'
import { StepSlider } from '@/components/ui/step-slider'
import type { AgentRunner, RunnerPick } from '../../shared/agentRunner'
import type { FavoriteView } from '../../shared/modelPreferences'

/**
 * The composer's model menu: what the person starred, every connection they
 * have (each opens its models beside the menu, in its place on a phone), then
 * whatever the chip adds under them. `ModelPicker` is the chip that mounts it.
 */
const meta = { title: 'Agent/Model menu' } satisfies Meta
export default meta

type Story = StoryObj<typeof meta>

const RUNNERS: AgentRunner[] = [
  {
    provider: 'anthropic-key',
    name: 'Anthropic',
    model: 'claude-sonnet-5-5',
    models: [
      { id: 'claude-opus-5-5', name: 'Opus 5.5', blurb: 'The most capable', recommended: true },
      { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', blurb: 'Fast and sharp', recommended: true },
      { id: 'claude-haiku-5', name: 'Haiku 5', blurb: 'The quickest' },
    ],
  },
  {
    provider: 'claude-local',
    name: 'Claude Plan',
    online: false,
    model: 'default',
    models: [{ id: 'default', name: 'Claude Code default', blurb: 'What the desktop app runs' }],
  },
]
const STARRED: FavoriteView[] = [
  {
    provider: 'anthropic-key',
    model: 'claude-sonnet-5-5',
    name: 'Sonnet 5.5',
    connection: 'Anthropic',
    available: true,
  },
  { provider: 'openai-key', model: 'gpt-5.6', name: 'GPT-5.6', connection: 'OpenAI', available: false },
]
const NOTCHES = [
  { id: 'low', name: 'Low', hint: 'Quick edits, few steps.' },
  { id: 'medium', name: 'Medium', hint: 'The balance most work wants.' },
  { id: 'high', name: 'High', hint: 'Thinks longer before it draws.' },
]

function Demo({ runners, starred }: { runners: AgentRunner[]; starred: FavoriteView[] }) {
  const [pick, setPick] = useState<RunnerPick>({ provider: 'anthropic-key', model: 'claude-sonnet-5-5' })
  const [favorites, setFavorites] = useState(starred)
  const [effort, setEffort] = useState('medium')
  const runner = runners.find((held) => held.provider === pick.provider)
  const same = (a: FavoriteView) => (b: FavoriteView) => a.provider === b.provider && a.model === b.model
  return (
    <div className="flex h-[520px] items-end">
      <ModelMenu
        runners={runners}
        failed={false}
        onRetry={() => {}}
        value={runner && pick}
        onModel={(chosen, model) => setPick({ provider: chosen.provider, model })}
        favorites={{
          list: favorites,
          toggle: (one) =>
            setFavorites((held) => (held.some(same(one)) ? held.filter((b) => !same(one)(b)) : [...held, one])),
        }}
        trigger={<Button>{runner && pick.model ? modelName(runner, pick.model) : 'Diazo Agent'}</Button>}
        footer={() => (
          <>
            <MenuRule />
            <div data-row="" className="px-2.5 pb-1">
              <StepSlider
                variant="rail"
                label="Effort"
                steps={NOTCHES}
                value={effort}
                onValueChange={setEffort}
                ends={['Faster', 'Smarter']}
              />
            </div>
          </>
        )}
      />
    </div>
  )
}

/** Two favourites, one of a connection that is gone; a desktop connection that is offline. */
export const Menu: Story = { render: () => <Demo runners={RUNNERS} starred={STARRED} /> }

/** Nothing starred and nothing connected: a line each on what to do about it. */
export const Empty: Story = { render: () => <Demo runners={[]} starred={[]} /> }
