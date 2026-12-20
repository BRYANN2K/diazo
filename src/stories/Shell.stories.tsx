import type { Meta, StoryObj } from '@storybook/react-vite'
import type { CanvasMeta, WorkspaceSummary } from '../../shared/types'
import { useState } from 'react'
import { AppRail, railLayout } from '@/components/AppRail'
import { WorkspaceSwitcher, type Space } from '@/components/WorkspaceSwitcher'
import { CanvasSearchModal } from '@/components/CanvasSearchModal'
import { UpdateCardView } from '@/components/UpdateCard'
import { ServerUpdateCardView } from '@/components/ServerUpdateCard'
import type { UpdateStatus } from '../../shared/updateCheck'
import {
  DashContent,
  DashHeader,
  DashLayout,
  DashMain,
  DashNavItem,
  DashSectionLabel,
  DashTitle,
} from '@/components/ui/dash'
import { CreditCardIcon, GearIcon, UsersIcon } from '@/components/ui/icons'
import { cn } from '@/lib/utils'

const railIcon = { width: 14, height: 14, 'aria-hidden': true } as const

/** The signed-in shell: the rail every dashboard page mounts, with sample data. */
const meta = { title: 'Shell' } satisfies Meta
export default meta

type Story = StoryObj<typeof meta>

const now = Date.now()
const canvases: CanvasMeta[] = [
  {
    id: 'c1',
    name: 'Diazo UI redesign',
    ownerId: 'u1',
    createdAt: now - 864e5 * 9,
    updatedAt: now - 6e4,
    frameCount: 22,
    agents: [{ name: 'Claude Code', lastAt: now - 3e4 }],
    people: [{ id: 'u1', name: 'Kevin Goedecke' }],
  },
  {
    id: 'c2',
    name: 'doop.design website',
    ownerId: 'u1',
    createdAt: now - 864e5 * 4,
    updatedAt: now - 12e4,
    frameCount: 9,
    agents: [{ name: 'Codex', lastAt: now - 12 * 6e4 }],
    people: [{ id: 'u1', name: 'Kevin Goedecke' }],
  },
  {
    id: 'c3',
    name: 'Cordline — Support',
    ownerId: 'u2',
    shared: true,
    createdAt: now - 864e5 * 2,
    updatedAt: now - 864e5 * 2,
    frameCount: 1,
    agents: [{ name: 'Cursor', lastAt: now - 2 * 36e5 }],
    people: [
      { id: 'u2', name: 'Mia Chen' },
      { id: 'u1', name: 'Kevin Goedecke' },
    ],
  },
]
const workspaces: WorkspaceSummary[] = [
  { id: 'w1', name: 'Diazo UI', role: 'owner', active: true, plan: 'team', memberCount: 3 } as WorkspaceSummary,
]

export const Rail: Story = {
  render: () => (
    <div className="h-[720px] overflow-hidden rounded-panel shadow-ring">
      <DashLayout className={cn(railLayout, 'h-full')}>
        <AppRail active="all" canvases={canvases} workspaces={workspaces} onScope={() => {}} />
        <DashMain className="[background:var(--paper)]">
          <DashHeader variant="bare" />
          <DashContent className="pt-2 md:pt-3">
            <DashTitle>A page in the shell</DashTitle>
          </DashContent>
        </DashMain>
      </DashLayout>
    </div>
  ),
}

/** A page's own group goes in as children: glyphs in the rail, labelled rows in the phone menu. */
export const RailWithGroup: Story = {
  name: 'Rail with a page group',
  render: () => (
    <div className="h-[820px] overflow-hidden rounded-panel shadow-ring">
      <DashLayout className={cn(railLayout, 'h-full')}>
        <AppRail active="ws:w1" canvases={canvases} workspaces={workspaces} onScope={() => {}}>
          <DashSectionLabel density="rail">Diazo UI</DashSectionLabel>
          <nav className="flex flex-col gap-0.5">
            <DashNavItem density="rail" icon={<UsersIcon {...railIcon} />} active>
              People
            </DashNavItem>
            <DashNavItem density="rail" icon={<CreditCardIcon {...railIcon} />}>
              Plan &amp; billing
            </DashNavItem>
            <DashNavItem density="rail" icon={<GearIcon {...railIcon} />}>
              General
            </DashNavItem>
          </nav>
        </AppRail>
        <DashMain className="[background:var(--paper)]">
          <DashHeader variant="bare" />
          <DashContent className="pt-2 md:pt-3">
            <DashTitle>Diazo UI</DashTitle>
          </DashContent>
        </DashMain>
      </DashLayout>
    </div>
  ),
}

/** On the Workspace page the workspace's panes join the rail as a group of glyphs. */
export const RailOnWorkspace: Story = {
  name: 'Rail on a workspace page',
  render: () => (
    <div className="h-[720px] overflow-hidden rounded-panel shadow-ring">
      <DashLayout className={cn(railLayout, 'h-full')}>
        <AppRail
          active="ws:w1"
          workspaces={workspaces}
          canvases={canvases}
          workspacePane="members"
          onWorkspacePane={() => {}}
        />
        <DashMain className="[background:var(--paper)]">
          <DashHeader variant="bare" />
          <DashContent className="pt-2 md:pt-3">
            <DashTitle>Diazo UI</DashTitle>
          </DashContent>
        </DashMain>
      </DashLayout>
    </div>
  ),
}

/** Home's workspace switcher: what Home lists, the workspace's panes, a new workspace. */
export const Switcher: Story = {
  name: 'Workspace switcher',
  render: () => {
    function Demo() {
      const [space, setSpace] = useState<Space>('ws:w1')
      return (
        <div className="h-[420px] bg-ground p-6">
          <WorkspaceSwitcher space={space} workspaces={workspaces} onSpace={setSpace} onCreateWorkspace={() => {}} />
        </div>
      )
    }
    return <Demo />
  },
}

export const SearchPalette: Story = {
  name: 'Search palette',
  render: () => <CanvasSearchModal canvases={canvases} onOpen={() => {}} onClose={() => {}} />,
}

/** The desktop app's offer once a new version has downloaded. */
export const UpdateAvailable: Story = {
  name: 'Update available',
  render: () => (
    <div className="flex gap-6 p-6">
      <UpdateCardView version="0.11.0" onRestart={() => {}} onLater={() => {}} />
      <UpdateCardView version="0.11.0" restarting onRestart={() => {}} onLater={() => {}} />
    </div>
  ),
}

const serverUpdate: UpdateStatus = {
  state: 'behind',
  install: 'local',
  repo: 'BRYANN2K/diazo',
  branch: 'main',
  running: '1'.repeat(40),
  latest: '2'.repeat(40),
  source: 'image',
  behindBy: 7,
  aheadBy: 0,
  commits: [
    'feat(duel): let each contestant carry its own reasoning effort',
    'fix(agent-runners): serve the provider live catalog',
    'test(library): time the extract budget as the best of five runs',
  ].map((title, i) => ({ sha: String(i).padStart(40, 'a'), title, url: '#' })),
  compareUrl: '#',
  checkedAt: null,
}

/** The server's offer to admins when the fork has a newer image (server/updateCheck.ts). */
export const ServerUpdateAvailable: Story = {
  name: 'Server update available',
  render: () => (
    <div className="flex flex-wrap gap-6 p-6">
      <ServerUpdateCardView status={serverUpdate} onDismiss={() => {}} />
      <ServerUpdateCardView status={{ ...serverUpdate, install: 'kubernetes' }} onDismiss={() => {}} />
    </div>
  ),
}
