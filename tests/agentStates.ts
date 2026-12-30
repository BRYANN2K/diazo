import type { AgentRunners } from '../shared/agentRunner'
import type { UsageReport } from '../shared/agentRuns'
import type { DuelView } from '../shared/duel'
import type { AskedState, Run, RunAsked, RunEvent, RunEventBody, RunFrame, RunState } from '../shared/runs'
import type { ActivityItem, Canvas, ChatMessage, ChatPlan, ElementComment, Frame } from '../shared/types'
import type { useStore } from '../src/lib/store'
import { aFrame, aPlan, aRun, asked, eventsOf, moved, said, told } from './askRows'

/* Everything the tab Agent may hold, at its longest: what tests/narrowAgentBrowser.test.ts
   opens in the column at its two widths. A new state of the tab is one more row there,
   on rows from here. */

/* ---- what a person typed: it may end in "…" ---- */
export const PERSON = 'Wilhelmina Featherstonehaugh'
export const OUTSIDER = 'Northern Region Release Assistant'
export const FRAME = 'Landing page with the long hero and two calls to action'
export const OTHER_FRAME = 'Pricing table for the yearly plans of the northern region'
export const PAGE = 'Second round of the marketing pages'
export const ASK = 'Make the landing page warmer and keep one call to action'
export const THREADS = [
  'Which of the two heroes reads better on a phone in the sun',
  'Move the prices of the yearly plan above the fold',
  'Say what the northern region sells in one short sentence',
  'Compare the two footers and keep the lighter of them',
  'Write the empty state of the invoices list for a new team',
]
export const SKILL = 'marketing-page-for-the-northern-region'
export const SKILL_FOR = 'How this team writes and lays out a page that sells something'
export const CANVAS_NAME = 'Portal'
export const PROJECT = 'northern-marketing-site'
export const IMAGE = 'northern-region-hero-photograph.png'
/** An element goes by its own words. */
const ELEMENT = 'Pay yearly and save two months of the twelve'
const RULE = 'Buttons and calls to action'
const REFERENCE = 'The hero that everybody liked in the spring round'
/** No space to break it at. */
export const LONG_WORD = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunter'
const LAST_ANSWER = `Not before ${LONG_WORD}`
export const TYPED = [
  FRAME,
  OTHER_FRAME,
  PERSON,
  OUTSIDER,
  PAGE,
  ASK,
  ...THREADS,
  SKILL,
  SKILL_FOR,
  IMAGE,
  ELEMENT,
  RULE,
  REFERENCE,
  /* the last answer to a comment, on three lines in its list */
  LAST_ANSWER,
  /* what a person wrote in a comment, on one line in a run */
  `Closer to ${LONG_WORD}`,
]

/* ---- what the agent wrote: it is never cut ---- */
const PATH = 'src/components/marketing/northern-region/LandingHeroWithTwoCallsToAction.tsx'
export const TABLE = [
  '| Plan | Price a month | What it holds |',
  '| :--- | ---: | --- |',
  '| Monthly | 12 | One canvas and every export |',
  '| Yearly | 9 | Every canvas, every export and the review of a whole team |',
].join('\n')
export const CODE = [
  '```tsx',
  'export function LandingHero({ title, action }: { title: string; action: string }) {',
  '  return <Hero title={title} action={action} tone="warm" />',
  '}',
  '```',
].join('\n')
export const WORDS = [
  `The **landing page** is warmer. I read \`${PATH}\` and [the brief of the northern region](https://test.dev/briefs/northern-region/spring-round-of-the-marketing-pages).`,
  `- One call to action, “${ASK}”\n- https://test.dev/briefs/northern-region/spring-round-of-the-marketing-pages\n- ${LONG_WORD}`,
  LONG_WORD,
  TABLE,
  CODE,
].join('\n\n')
const FAILURE = `The page could not be drawn: ${PATH} answered with an error the third time it was read, and the model stopped there.`

const NOW = Date.now()
const MINUTE = 60_000

export const FRAMES: Frame[] = [
  aFrame('f1', { name: FRAME, updatedAt: 0 }),
  aFrame('f2', { name: OTHER_FRAME, x: 600, updatedAt: 0 }),
]

export function theCanvas(role: 'edit' | 'comment' | 'view'): Canvas {
  return {
    id: 'c',
    name: CANVAS_NAME,
    role,
    workspaceId: 'w',
    createdAt: 0,
    updatedAt: 0,
    pages: [
      { id: 'p', name: PAGE },
      { id: 'p2', name: 'Page 2' },
    ],
    frames: FRAMES,
    skills: [
      { name: SKILL, description: SKILL_FOR, markdown: 'Short.', updatedAt: NOW - 90 * MINUTE, updatedBy: PERSON },
    ],
    guidelines: [
      { name: 'buttons', title: RULE, markdown: 'One black button per view.', updatedAt: NOW, updatedBy: PERSON },
    ],
    references: [
      {
        id: 'r1',
        frameId: 'f1',
        title: REFERENCE,
        html: '<p>Hero</p>',
        width: 400,
        height: 100,
        pinnedBy: PERSON,
        pinnedAt: NOW - 90 * MINUTE,
      },
    ],
  } as Canvas
}

/* ---- runs ---- */

const runsById = new Map<string, { run: Run; events: RunEvent[]; frames: RunFrame[] }>()

function aStory(
  id: string,
  state: RunState,
  extra: Partial<Run> = {},
  bodies: RunEventBody[] = [],
  frames: RunFrame[] = [],
): { run: Run; events: RunEvent[] } {
  const start = NOW - 65 * MINUTE
  const run = aRun(state, {
    id,
    title: ASK,
    owner: { name: PERSON },
    createdAt: start,
    ...(state === 'queued' ? {} : { startedAt: start + 1000 }),
    ...(['done', 'failed', 'stopped', 'needs_review'].includes(state) ? { endedAt: start + 11 * MINUTE } : {}),
    model: 'claude-opus-4-8',
    effort: 'high',
    tokensIn: 1_234_567,
    tokensOut: 98_765,
    costUsd: 12.34,
    frameIds: frames.map((frame) => frame.frameId),
    ...extra,
  } as Partial<Run>)
  const events = eventsOf(
    [
      moved('queued', null),
      ...(state === 'queued' ? [] : [moved('running')]),
      ...bodies,
      ...(state === 'queued' || state === 'running' ? [] : [moved(state, 'running', PERSON)]),
    ].map((body, i) => ({ ...body, at: start + (i + 1) * 9000 })),
    id,
  )
  runsById.set(id, { run, events, frames })
  return { run, events }
}

const frameOf = (frameId: string, name: string, extra: Partial<RunFrame> = {}): RunFrame => ({
  frameId,
  name,
  exists: true,
  change: 'changed',
  decision: 'pending',
  editedSince: false,
  ...extra,
})

export const STEPS: RunEventBody[] = [
  {
    type: 'steps',
    payload: {
      steps: [
        'Read the brief and the two frames that it names',
        'Draw the hero with one call to action and no more',
        'Check the page at the width of a small phone',
      ],
      current: 2,
    },
  },
]
export const TOOLS: RunEventBody[] = [
  { type: 'step_start', payload: { stepId: 's1', tool: 'get_frame', summary: `Read ${FRAME}`, frameId: 'f1' } },
  { type: 'step_end', payload: { stepId: 's1', tool: 'get_frame', ok: true } },
  {
    type: 'step_start',
    payload: { stepId: 's2', tool: 'edit_frame_html', summary: `Tightened the title of ${PATH}`, frameId: 'f2' },
  },
  { type: 'step_end', payload: { stepId: 's2', tool: 'edit_frame_html', ok: false, detail: FAILURE } },
]
const QUESTION = {
  id: 'question',
  text: `Which of the two plans leads the page? ${LONG_WORD}`,
  why: 'Both are named in the brief, and only one of them can be the first that people see.',
  options: ['Monthly, with the price a month first', 'Yearly, with what one saves over the twelve months', 'Both'],
  suggested: 'Yearly, with what one saves over the twelve months',
}
const REVIEW: RunFrame[] = [
  frameOf('f1', FRAME, { change: 'created', editedSince: true }),
  frameOf('f2', OTHER_FRAME),
  frameOf('f3', 'Footer', { decision: 'kept', decidedBy: PERSON }),
  frameOf('f4', 'Header', { decision: 'reverted', decidedBy: PERSON }),
  frameOf('f5', FRAME, { exists: false }),
]
const FEW: RunEventBody[] = [{ type: 'text', payload: { delta: WORDS } }]

const chatRun = { kind: 'chat', chatMessageId: 'q1' } as const
/** The runs of the ask on show, one for each thing it may come to. */
export const ANSWERS = {
  working: aStory('a_working', 'running', chatRun, [
    ...TOOLS,
    ...STEPS,
    {
      type: 'step_start',
      payload: { stepId: 's3', tool: 'edit_frame_html', summary: 'Tightened the hero', frameId: 'f1' },
    },
  ]),
  writing: aStory('a_writing', 'running', chatRun, FEW),
  failed: aStory('a_failed', 'failed', { ...chatRun, error: FAILURE }, [...TOOLS, ...STEPS]),
  stopped: aStory('a_stopped', 'stopped', chatRun, [...TOOLS, ...STEPS]),
  asks: aStory('a_asks', 'needs_input', chatRun, [...STEPS, { type: 'question', payload: QUESTION }]),
  asksFreely: aStory('a_free', 'needs_input', chatRun, [
    { type: 'question', payload: { id: 'free', text: QUESTION.text, why: QUESTION.why } },
  ]),
  plans: aStory('a_plans', 'needs_input', chatRun, [
    { type: 'plan', payload: { summary: 'Two screens', screens: ['Landing', 'Pricing'], messageId: 'plan' } },
  ]),
  review: aStory('a_review', 'needs_review', chatRun, STEPS, REVIEW),
}

const card = (id: string, extra: Partial<Run> = {}) => ({ kind: 'task', taskId: `card_${id}`, ...extra }) as const
/** An outside agent does comments that a person asked it for: `<letter>1`, `<letter>2`… */
function anAsk(letter: string, stand: AskedState[]): Partial<Run> {
  const comments = stand.map((is, at) => ({ id: `${letter}${at + 1}`, label: `Closer to ${LONG_WORD}`, is }))
  const isOver = !stand.includes('next')
  return {
    kind: 'review',
    agent: OUTSIDER,
    title: `${stand.length} comments`,
    asked: { id: `ask_${letter}`, comments, ...(isOver ? { stopped: { by: PERSON, changed: false } } : {}) },
    progress: { index: 2, total: stand.length, label: comments[1]!.label },
  }
}

/** The same while it waits for that agent, for longer than one does without being told. */
const unmet = (letter: string, asked: Partial<RunAsked> = {}): Partial<Run> => {
  const ask = anAsk(letter, ['next', 'next', 'next'])
  return {
    ...ask,
    progress: undefined,
    route: { to: 'outside', agent: OUTSIDER },
    asked: { ...ask.asked!, ...asked },
  }
}

/** The cards of a launched plan, and every state of the list. */
export const CARDS = {
  queued: aStory('run_4f1c9a72e0b85d36', 'queued', card('queued', { route: { to: 'outside' } })),
  running: aStory('c_running', 'running', card('running'), [...TOOLS, ...STEPS, ...FEW]),
  asks: aStory('c_asks', 'needs_input', card('asks'), [{ type: 'question', payload: QUESTION }]),
  asksFreely: aStory('c_free', 'needs_input', card('free'), [
    { type: 'question', payload: { id: 'free', text: QUESTION.text } },
  ]),
  review: aStory(
    'c_review',
    'needs_review',
    card('review'),
    [],
    [frameOf('f1', FRAME, { change: 'created', editedSince: true })],
  ),
  reviews: aStory('c_reviews', 'needs_review', card('reviews'), [], REVIEW),
  done: aStory('c_done', 'done', card('done', { outcome: 'mixed' }), FEW, [
    frameOf('f2', OTHER_FRAME, { decision: 'kept' }),
  ]),
  failed: aStory('c_failed', 'failed', card('failed', { error: FAILURE }), TOOLS),
  stopped: aStory('c_stopped', 'stopped', card('stopped')),
  outside: aStory('c_outside', 'running', { kind: 'external', agent: OUTSIDER }, TOOLS),
  comments: aStory('c_comments', 'running', anAsk('w', ['done', 'on', 'next'])),
  notLooked: aStory('c_not_looked', 'queued', unmet('n')),
  disconnected: aStory('c_gone', 'queued', unmet('g', { disconnected: true, account: 'u' })),
  commentsStopped: aStory('c_stopped_ask', 'stopped', anAsk('s', ['done', 'on'])),
}
export const cardRuns = Object.values(CARDS).map(({ run }) => run)

/* ---- the conversation ---- */

const POINTED = {
  element: { frameId: 'f1', selector: 'body > h1', label: ELEMENT },
  frames: FRAMES.map(({ id, name }) => ({ id, name })),
  pages: [{ id: 'p', name: PAGE }],
  attachments: [{ id: 'gone', name: IMAGE }],
}
export const QUESTION_LINE = told('line', QUESTION.text, NOW)
export const askLine = (extra: Partial<ChatMessage> = {}) =>
  asked('q1', ASK, NOW - 66 * MINUTE, { fromUserId: 'u', from: 'Tester', claimedBy: 'Diazo', ...extra })
/** The log has the newest line first. */
export const TALK: ChatMessage[] = [
  said('r1', `${LONG_WORD}, says the brief`, NOW - 50 * MINUTE, { threadId: 'q1', from: PERSON, fromUserId: 'w' }),
  told('answer', WORDS, NOW - 60 * MINUTE),
  askLine({ context: POINTED, answeredAt: NOW - 60 * MINUTE }),
]
export const SOME_THREADS: ChatMessage[] = THREADS.map((text, at) =>
  asked(`t${at}`, text, NOW - (at + 2) * 60 * MINUTE, { answeredAt: NOW, claimedBy: 'Diazo' }),
)

export const PLAN: ChatPlan = aPlan({
  summary: `A warmer landing page and a pricing sheet that follows it, built on ${PATH}.`,
  screens: [
    {
      name: 'Landing page of the northern region, with the warm hero and one call to action',
      width: 1440,
      height: 12800,
      outline: `The hero first, then three features and the footer, as ${LONG_WORD} has it.`,
      reuse: [PATH, 'color-primary-call-to-action-warm', 'The footer of the spring round'],
      references: [
        {
          libraryId: 'l1',
          canvasId: 'lib',
          frameId: 'frame_4f1c9a72e0b85d36',
          label: 'Warm hero with one call to action',
          why: 'It is the hero of the spring round.',
        },
        {
          libraryId: 'l2',
          canvasId: 'lib',
          frameId: 'f_2',
          label: 'Footer',
          why: 'It is on every page.',
        },
      ],
    },
    { name: 'Pricing', width: 1280, height: 800, outline: 'Three tiers.' },
  ],
  openQuestions: [`Which brand font does ${LONG_WORD} have?`, 'Which plan is the first that people see on a phone?'],
})
export const planLine = (extra: Partial<ChatPlan> = {}): ChatMessage =>
  told('plan', PLAN.summary, NOW, { plan: { ...PLAN, ...extra } })
/** Launched: a screen for each card, the one with a single frame named as planned. */
export const LAUNCHED: ChatPlan = {
  ...PLAN,
  status: 'launched',
  launchedBy: PERSON,
  launchedAt: NOW,
  screens: cardRuns
    .filter((run) => run.taskId)
    .map((run) => ({
      name: run.id === 'c_review' ? FRAME : PLAN.screens[0]!.name,
      width: 1280,
      height: 800,
      outline: 'Three tiers.',
    })),
  taskIds: cardRuns.flatMap((run) => run.taskId ?? []),
}

/* ---- the other views ---- */

export const ACTIVITY: ActivityItem[] = [
  ['Diazo', 'agent', `edited ${FRAME}`],
  [PERSON, 'human', `moved ${LONG_WORD} to ${PAGE}`],
  [OUTSIDER, 'agent', `is reading ${PATH}`],
].map(([actorName, actorKind, message], at) => ({
  id: `a${at}`,
  actorName,
  actorKind,
  actorColor: '#000',
  message,
  at: NOW - 90 * MINUTE,
})) as ActivityItem[]

const aComment = (id: string, extra: Partial<ElementComment>): ElementComment => ({
  id,
  canvasId: 'c',
  frameId: 'f1',
  snippet: '',
  from: PERSON,
  text: 'The button is too close to the title',
  at: NOW - 90 * MINUTE,
  ...extra,
})
export const COMMENTS: ElementComment[] = [
  aComment('m1', { text: `The button is too close to ${LONG_WORD}` }),
  aComment('m4', { parentId: 'm1', text: LAST_ANSWER, from: 'Diazo' }),
  aComment('m2', { resolvedBy: PERSON, resolvedAt: NOW, text: `The title is too close to ${LONG_WORD}` }),
  aComment('m3', { parentId: 'm2', text: 'Done in the last round', from: 'Diazo' }),
]

/** Of the asks of `CARDS`: one an agent is on, one it was stopped on, and those of two that wait. */
export const ASKED_COMMENTS: ElementComment[] = [
  aComment('w2', {
    text: `Closer to ${LONG_WORD}`,
    ...{ reviewId: 'ask_w', forAgent: true, targetAgent: OUTSIDER, claimedBy: OUTSIDER, claimedAt: NOW },
  }),
  aComment('s2', { text: `Closer to ${LONG_WORD}` }),
  ...['n1', 'g1', 'g2', 'g3'].map((id) =>
    aComment(id, {
      text: `Closer to ${LONG_WORD}`,
      ...{ reviewId: `ask_${id[0]}`, forAgent: true, targetAgent: OUTSIDER },
    }),
  ),
]

export const MEMORY = {
  decisions: [
    {
      id: 'd1',
      text: 'Warmer',
      summary: `Prefer warm tones, and never ${LONG_WORD}`,
      source: 'feedback',
      from: PERSON,
      agentName: 'Diazo',
      at: NOW - 90 * MINUTE,
      distilledAt: NOW,
    },
  ],
  proposals: [
    {
      id: 'p1',
      guideName: 'buttons',
      guideTitle: RULE,
      rule: `- One call to action a page, and never ${LONG_WORD}`,
      rationale: 'Three decisions of the last round ask for the same thing.',
      basedOn: ['d1', 'd2', 'd3'],
      at: NOW,
      status: 'pending',
    },
  ],
} as const

const USAGE: UsageReport = {
  runs: (['done', 'stopped', 'failed'] as const).map((outcome, at) => ({
    id: `u${at}`,
    canvasId: 'c',
    kind: at ? 'design' : 'chat',
    agent: 'Diazo',
    label: 'ChatGPT (gpt-5.6-astra, very high effort)',
    provider: 'chatgpt',
    models: [],
    inputTokens: 1_234_567,
    outputTokens: 98_765,
    cacheReadTokens: 12_345_678,
    cacheWriteTokens: 0,
    costUsd: 12.34,
    costEstimated: true,
    outcome,
    startedAt: NOW - 95 * MINUTE,
    endedAt: NOW - 30 * MINUTE,
  })),
  byModel: ['claude-opus-4-8', 'gpt-5.6-astra'].map((model) => ({
    model,
    runs: 128,
    inputTokens: 1_234_567,
    outputTokens: 98_765,
    cacheReadTokens: 12_345_678,
    cacheWriteTokens: 0,
    costUsd: 123.45,
    unpriced: false,
    costEstimated: true,
  })) as UsageReport['byModel'],
  total: {
    runs: 256,
    inputTokens: 12_345_678,
    outputTokens: 987_654,
    durationMs: 65 * MINUTE,
    costUsd: 1234.56,
    unpricedRuns: 12,
    costEstimated: true,
  },
}

const RUNNERS: AgentRunners = {
  runners: [
    {
      provider: 'anthropic-key',
      name: 'Claude',
      model: 'claude-opus-4-8',
      effort: 'medium',
      models: [
        /* as long as a connection's own names get */
        {
          id: 'claude-opus-4-8',
          name: 'Gemini 3.1 Pro Preview',
          blurb: '',
          recommended: true,
          notches: ['low', 'medium', 'high'],
        },
        { id: 'claude-sonnet-5', name: 'Sonnet 5', blurb: '', recommended: true, notches: ['low', 'medium', 'high'] },
      ],
      efforts: [
        { id: 'low', name: 'Low', blurb: '' },
        { id: 'medium', name: 'Medium', blurb: '' },
        { id: 'high', name: 'High', blurb: '' },
      ],
    },
    { provider: 'claude-local', name: 'Claude Code', online: false, model: '', models: [], unlisted: 'away' },
  ],
  default: 'anthropic-key',
  favorites: [],
}

const DUEL: DuelView = {
  id: 'duel',
  canvasId: 'c',
  brief: ASK,
  createdBy: PERSON,
  createdAt: NOW,
  entries: [],
  /* one name takes two lines at 268px, the one beside it a single one */
  results: (
    [
      ['done', 'Claude · Opus 4.8'],
      ['running', 'GPT-5'],
      ['failed', 'OpenRouter · a-model-with-a-very-long-name'],
      ['queued', 'Kimi K3'],
    ] as const
  ).map(([status, label], at) => ({
    frameId: `f${at + 1}`,
    cardId: `duel_${at}`,
    runner: { provider: 'anthropic-key', model: 'claude-opus-4-8', effort: 'high' },
    label,
    status,
    exists: true,
    lintScore: 98,
    costUsd: 12.34,
    durationMs: 11 * MINUTE,
  })),
}

/** What the server would answer, by path. */
export function answerOf(path: string): unknown {
  const [, id, frames] = /^\/api\/runs\/([^/]+)(\/frames)?$/.exec(path) ?? []
  const story = id ? runsById.get(id) : undefined
  if (story) return frames ? { run: story.run, frames: story.frames } : { run: story.run, events: story.events }
  switch (path) {
    case '/api/canvases/c/run-list':
      return {
        runs: cardRuns,
        counts: { needs_me: 128, working: 12, settled: 1024 },
        totals: { runs: 256, costUsd: 123.45 },
      }
    case '/api/canvases/c/duels':
      return [DUEL]
    case '/api/canvases/c/usage':
      return USAGE
    case '/api/canvases/c/repo':
      return {
        link: { id: 'l', name: PROJECT, deviceId: 'd', createdAt: 0, lastUsedAt: 0 },
        online: false,
        deviceMismatch: false,
      }
    case '/api/agent-runners':
      return RUNNERS
    case '/api/agent-allowance':
      return { used: 5, limit: 5, connected: false, byoModel: false, onOwnAccount: false }
    case '/api/workspaces':
      return { workspaces: [{ id: 'w', name: OUTSIDER }] }
    default:
      return undefined
  }
}

type AppState = ReturnType<typeof useStore.getState>

/** The ask on show, what was said since and the run that answers it. */
export function anAnswer(story: { run: Run; events: RunEvent[] }, lines: ChatMessage[] = []): Partial<AppState> {
  const failedAt = story.run.state === 'failed' || story.run.state === 'stopped' ? NOW : undefined
  return {
    chat: [...lines, askLine(failedAt ? { failedAt, failureReason: FAILURE } : {})],
    runs: [story.run],
    runEvents: { [story.run.id]: story.events },
  }
}

/** The runs of the canvas as the room would have sent them. */
export const ROOM = {
  runs: cardRuns,
  runEvents: Object.fromEntries(Object.values(CARDS).map(({ run, events }) => [run.id, events])),
}
