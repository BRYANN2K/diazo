# Runs and run events

How a request to the built-in agent is recorded, from the moment it is queued to the moment it
settles, and how the browser follows it live. Read by contributors working on the resident agent,
the Ask chat, Runs or the cards above the bar.
Status: current (Ask v2: asks with a context, asks that draw, steps, questions, plans and review, the
runs list and who takes a card, and the screens of Runs), updated 2026-12-22

## The model

A **run** is one request to an agent: a task card, a chat ask, a review sweep, a duel side or an
automation step. A card or an ask has exactly one run; Retry reuses it with `attempt + 1`.

- Kinds: `chat`, `task`, `review`, `duel`, `automation`, `external` (an outside agent's own work).
- States: `queued`, `running`, `needs_input`, `needs_review`, `done`, `failed`, `stopped`.
- A run records who asked (`owner`), the agent, the frames it touched, the model as
  `provider` + `model` id, the effort it really ran at (`low`, `medium`, `high`, `max`, or none; see
  [effort.md](effort.md)), tokens in and out, the cost from the usage ledger, the error, and its timestamps.
- Links back: `taskId` (the card), `chatMessageId` (the ask), `agentRunId` (the `agent_runs`
  ledger row, which is still written as before), `threadId` (the chat thread, by its first line: an
  ask's own, or the one whose plan queued the card).
- `progress` (`index`, `total`, `label`): the step it is on, when the agent said its [steps](#steps).
- `outcome` (`kept`, `reverted`, `mixed`): how the [review](#review) of its frames ended.

One run holds a request until the person is satisfied: it can answer in words or
[draw](#an-ask-that-draws), ask and go on after the answer
([Questions and plans](#questions-and-plans)), then wait for a decision on each frame it changed
([Review](#review)).

`shared/runs.ts` holds the types, the allowed transitions (`RUN_TRANSITIONS`) and the pure
`transition()` function. `done` is final; `failed` and `stopped` only go back to `queued`
(a retry). `stopped` is its own state, never a `failed` with a reason. `running` goes back to
`queued` for a pipeline hand-off or when an ask starts to draw (same attempt), or as a new attempt: `newAttempt` when the
outside agent that claimed the card left, `resumed` when the process running it stopped (its
state event carries `resumed: true`, see [Resume](#resume)). `needs_input` goes back to `queued` with
the answer, its attempt unchanged. `needs_review` only goes to `done`.

## Events

Each run has an append-only list of events numbered by `seq` from 1, with no gaps:

| type              | payload                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `state`           | `from`, `to`, and who or why (`by`, `reason`)                                            |
| `steps`           | the steps the agent said, all of them, and the number of the one it is on                |
| `text`            | a delta of the model's answer, coalesced to about one per 100 ms                         |
| `step_start`      | the tool, a short human summary, the frame it targets                                    |
| `step_end`        | the same step, `ok` or the first line of its error                                       |
| `frame_touched`   | a frame the step created or changed                                                      |
| `plan`            | the summary and screens of a `propose_plan`, and the chat line it is                     |
| `question`        | `id`, `text`, `options`, `suggested`, `why`; without an `id`, a comment reply that waits |
| `answer`          | `text`, `by`, the `questionId` it settles, the `option` picked and the `context`, if any |
| `review_decision` | the frame, `keep` or `revert`, `by`, and `deleted` when it was deleted by hand           |
| `usage`           | tokens in and out for one model turn                                                     |
| `error`           | the reason, and whether a retry may help                                                 |

Text deltas never change what the model receives: the adapters (`server/agentModel.ts`,
`server/openaiAgent.ts`, `server/chatCompletionsAgent.ts`) stream when the caller passes
`onText`, and still return the same final message. A transport that cannot stream emits the
whole answer once at the end of the turn.

## Where it is written

- `server/runs.ts` is the registry: one in-memory entry per open or recent run, with writes to
  the `runs` and `run_events` tables chained per run so they land in order. Migration
  `0086_runs` adds both tables; `0087_run_queue` adds the lease columns (below); `0089_run_review`
  adds `run_frames` and `runs.outcome`; `0090_ask_context` adds `runs.thread_id`, `runs.progress`,
  `chat_messages.context` and `chat_messages.design`.
- `server/runFrames.ts` keeps the frames each run created or changed, with the version from before
  it and the decision. `server/runReview.ts` applies the decisions.
- `server/runAnswers.ts` writes what was asked and answered into the next turn's first message.
- `server/askContext.ts` checks what an ask points at and puts it in words; `server/askImages.ts`
  reads its images. `server/agentChat.ts` posts the agent's lines and reads a thread back.
- `server/designWork.ts` is what the design loop works on, a card or an ask, and where each one's
  question and closing words go. `server/runSteps.ts` holds the steps an agent says.
- `server/runQueue.ts` reads and writes the leases, `server/runner.ts` is the runner,
  `server/residentRunner.ts` plugs the resident into it, `server/runResume.ts` builds the note
  for a resumed attempt.
- `server/runLifecycle.ts` maps the existing card and chat changes in `server/actions.ts` onto
  run states (queued, claimed, handed off, done, failed, stopped, retried, answered).
- `server/runTrace.ts` follows one resident execution in `server/resident.ts`: streamed text,
  steps, frames, plans, questions, usage, cost and errors. One execution can serve several cards;
  each card's run gets the events, and usage is split between them.
- `server/externalRuns.ts` follows outside agents (below). `runs.onRunMoved` tells it of every
  move, so a Stop from any route reaches the agent.

## Reading and following a run

- The canvas room sends up to 50 runs in `init` (`runs`): the ones at work or waiting for an answer
  first, then at most 20 waiting for a review (`ROOM_REVIEWS_MAX`), then the newest settled ones. It
  then sends `run` (the row, on every change) and `run:event` (one event) as they happen. Guests do
  not receive them. A client that gets 20 reviews reads the others from the
  [runs list](#the-runs-list).
- `GET /api/canvases/:id/runs` lists a canvas's recent runs; `GET /api/runs/:runId?after=<seq>`
  reads a run and a page of its events after `seq` (`nextAfter` when there is more). Both need
  view access to the canvas, like the chat and the task list.
- What a run cost (`costUsd`, on the row and in `usage` events) is for editors, like
  `GET /api/canvases/:id/usage`. `server/runCost.ts` takes it out of every REST answer and room
  message for anyone else.
- `POST /api/runs/:runId/stop` and `POST /api/chat/:messageId/stop` stop a run. Both need edit
  access, like a card's Stop.
- The client (`src/lib/runs.ts`, `src/lib/runSync.ts`) merges events by `seq`. When it joins
  mid-run or sees a gap, it reads the missing events over REST, then keeps following the room,
  so nothing is shown twice or skipped. `RunTimeline` draws the steps, the streamed text and
  Stop in the Ask chat, with the question (`RunQuestion`) and the frames to keep or revert
  (`RunFrames`). Everywhere else a run is shown on [the screens below](#on-screen).

## What an ask carries

`POST /api/canvases/:id/chat` takes a `context` beside `text` (`shared/askContext.ts`):

```json
{
  "text": "Make it shorter",
  "context": {
    "frames": ["<frame id>"],
    "element": { "frameId": "<frame id>", "selector": "body > main > h1" },
    "pages": ["<page id>"],
    "attachments": ["<frame id>"]
  }
}
```

- At most 12 `frames`, 8 `pages` and 4 `attachments`, one `element`. An attachment is an image: the
  client uploads it and places it as a frame first, so it lands on the canvas as a reference.
- Every id must be on this canvas now. One that is not answers 400 with `error` and `missing`, the
  ids to drop; nothing is posted and no task is spent.
- The line keeps it by name (`context` on the chat message, over REST and in the room), so a chip
  still reads once its frame is gone. The element also gets a `label`, the name the Layers panel
  gives it. An element a script made is not in the saved HTML: it goes by the end of its path.
- The agent reads it as the canvas is when the work starts: name, size and page of each frame, the
  element with its HTML, and what was deleted since. The images go in its first message when the
  model sees images. A text-only model is told it cannot see them; a desktop CLI, which takes text
  only, looks at their frames with `screenshot_frame`.
- An answer (`POST /api/runs/:runId/answer`) and a reply in the thread take a `context` too.
- The run opens on the frames pointed at, and on their page.

## An ask that draws

An ask first gets a chat turn, which only reads the canvas. It ends in one of four ways
(`CHAT_SYSTEM` in `server/resident.ts`): words for a question; `start_design` for a clear change or
one or two frames; a plan for a flow, a redesign or real choices; a question when only the person
can decide.

- `start_design` takes a `brief` and the `frame_ids` it is about (those pointed at by default). It
  ends the turn and hands **the same run** to the design loop, the one that works on cards:
  `running`, `queued` ("Starts designing"), `running`, same `attempt`, same model and effort, and no
  second resident task.
- The brief is kept with the ask (`design` on the chat message). Whatever sends the run back to the
  queue later (Retry, an answer, a restart) goes on in the design loop, without another chat turn.
  An ask that had not reached `start_design` starts at the chat turn again.
- Only the ask of someone who may edit the canvas draws. The tool is offered to them alone; the
  right is read again when it is called and when the design starts. An ask refused at that point
  ends `failed`, with the reason in its thread.
- An ask is drawn alone, never batched with cards. Its question (`ask_question`), its closing words
  and the reason it failed are lines of the agent in its thread.
- New frames go on the page the person pointed at. The run then waits for its [review](#review).
- The next ask of a thread is told which frames the thread's runs created or changed, and what the
  person kept or reverted, so "make it darker" finds what "it" is.
- It works on every connection: a desktop CLI gets the same tools over its per-run MCP endpoint.

## Steps

The design loop may say its steps once, early, with `set_steps` (two to six short labels), then
`start_step` with the number of the one it starts. Both only report: they change nothing on the
canvas, and neither call is a timeline step (`step_start`) of its own.

- Each call that changes something is a `steps` event, and the run's row carries `progress`, so a
  list or a card can read "3 of 5" without the events. The room, REST and the runs list send it.
- In the timeline of a run's detail, each `steps` event is one line: "Step 3 of 5: Pricing table".
  While the run works, its row, its card and the head of its detail show the number from `progress`,
  and the head the label too. A card's place in its pipeline (`stage`) is another thing, and no screen
  gives it these words.
- A run that says no steps has no `progress`. Nothing is guessed from the work it does.
- Steps are kept through a question and a restart: the next turn is told what it said and where it
  was, and saying them again is refused. Retry, and a hand-off to another agent, clear them.
- Cards say steps the same way. When one execution serves several cards, each one's run gets them.

## Questions and plans

A run whose turn ends on a question or a plan waits in `needs_input` and holds no lease. The answer
carries on **the same run**: `needs_input`, `queued`, `running`, same `attempt`, no second run and no
second resident task.

- **An ask** asks with `ask_in_chat`, or proposes with `propose_plan`. The question is a line of its
  thread, and so is the answer.
- **An ask that draws** asks with `ask_question`; the question is a line of its thread too.
- **A card** asks with `ask_question`, offered to `task` cards. A card that changed nothing and ended
  on words waits with those words as its question, even when the model called no tool; one that
  changed nothing and said nothing ends `failed`. The question and the answer are on the run, not in
  the chat. The card keeps its agent while it waits, so nothing else takes it.
- Both tools take `options` (2 to 4 labels of 60 characters at most), `suggested` (one of them) and
  `why` (one line). A suggestion that is not an option is dropped. A text-only question works alone.
- `POST /api/runs/:runId/answer` (edit access) takes `{ "option": "…" }` or `{ "text": "…" }`. A run
  that no longer waits answers 409 with its `state` and `run`: of two answers at once, one wins. An
  option that was not offered answers 400.
- For an ask, a reply typed in the thread by an editor is an answer too. It settles the last thing
  the thread's agent asked; a mention of another agent stays an ask of its own.
- The next turn's first message says what was asked, the options, who answered and what. An outside
  agent that claims the card later reads the same lines in its brief.
- **A plan** waits the same way. Go design ends its run `done`, and each card it queues is a run of
  its own, with the `threadId` of the plan. Cancel ends it `stopped`. A change asked for in the thread carries on the same run.
- Stop works on a waiting run. A question survives a restart.
- `duel` and `automation` cards cannot ask: nobody follows them one by one.
- A card from Slack or Linear that asks says so there, with the question and a link to the canvas.
  Its session ends on that: the answer and the result are on the canvas.

## Review

A run that ends normally and changed at least one frame still on the canvas goes to `needs_review`
instead of `done`. It then waits for a person: nothing is ever kept by a timer or by default.

- **Which runs.** `task` and `chat` runs, and a board card an outside agent closes with
  `finish_card`. A pipeline waits after its last stage. `external`, `review`, `duel` and `automation`
  runs end `done` as before: they have loops of their own.
- **Which frames.** Those whose HTML or size the run wrote, and those it created. A move or a rename
  is arrangement, not a change to review. Neither is a frame that only followed a component or a
  token the run changed: the component's own main frame is the one to decide on.
- `GET /api/runs/:runId/frames` (view access) lists them: `change` (`created`, `changed`),
  `decision` (`pending`, `kept`, `reverted`), `beforeVersionId`, `afterVersionId`, `editedSince`,
  `exists`, `decidedBy`, `decidedAt`.
- `POST /api/runs/:runId/frames/:frameId/decision` (edit access) takes
  `{ "decision": "keep" | "revert", "force"?: true }`. `POST /api/runs/:runId/decision` takes the same
  for every frame still pending. Both answer the run, its frames and what was put back or removed.
- **Keep** records the decision and leaves the frame alone. It does not touch the frame's own status
  (`frames.approval`).
- **Revert** puts a changed frame's HTML and size back as they were before the run, and removes a
  frame the run created. The state it replaces is filed as a version first, so restoring that version
  undoes the revert, removed frames included. It is the code of the whole-run rollback
  (`server/runReplay.ts`).
- A frame edited since the run answers 409 with `conflicts`, unless `force`. Reverting all is all or
  nothing. A second decision on a frame answers 409 with the first one.
- **The end.** The last decision ends the run `done` with its `outcome`. Deleting a frame by hand
  decides on it as a revert.
- **A stopped or failed run** keeps its state and its frames. The same routes can still revert them,
  and the state does not change.
- **One execution, several cards.** The frames it changed get one decision, applied to every run it
  served.

## The runs list

`GET /api/canvases/:id/run-list` (view access) answers one page, newest first
(`server/runList.ts`, types in `shared/runList.ts`):

- `filter`: `needs_me` (`needs_input`, `needs_review`), `working` (`queued`, `running`) or
  `settled` (`done`, `failed`, `stopped`). `agent`, `kind` and `thread` (a chat thread, by the id of
  its first line) narrow it further. `limit` is 50 by default, 200 at most.
- `cursor`: the `nextCursor` of the page before. Pages are cut by (`created_at`, `id`), so a run
  that opens while someone pages neither repeats nor hides another.
- `counts`: how many runs each filter holds, for the agent, kind and thread asked for.
- `since` (a time in ms, the start of the person's day): adds `totals`, the canvas's runs opened
  since then and, for editors, their cost.
- `queuePosition` on a queued run: 1 for the next one. The Diazo Agent has one line for the whole
  server, oldest first, so the number counts runs on other canvases and says nothing else about
  them. A card left for outside agents has its place among this canvas's cards left for them. The
  room does not send positions: read the list again when a run moves.

Filters, counts and totals run in SQL. A run whose last change is not written yet is left out of
the queries and taken from memory, so it counts once, as it is now. On 1,000 runs a page takes
about 3 ms on an embedded database, 5 ms over HTTP. `tests/runList.test.ts` holds the server to all of
this, `tests/runListView.test.ts` the client that reads it.

## Who takes a card

A waiting card is for **anyone** by default: the Diazo Agent takes it at once unless an outside
agent claims it first. A card can be left for an **outside** agent instead, any of them or one by
name (`shared/cardRoute.ts`):

- `POST /api/canvases/:id/cards` takes `route`, and `PATCH /api/canvases/:id/cards/:cardId/route`
  changes it while the card waits: `{ "to": "any" }` or `{ "to": "outside", "agent": "Codex" }`.
  Editors only. 409 when an agent already took the card.
- The resident never takes an outside card, whether it was just queued, retried, handed back by an
  agent that left, or reloaded after a restart: everything that picks its cards goes through
  `waitsForResident` in `server/actions.ts`, and `claimNext` skips runs with a `route`.
- `list_queued_cards` shows the cards left for the caller's `agent_name` first and says who each
  is left for. `claim_card` refuses a card left for another name. Names are compared without case.
  A name is what an agent calls itself: it sorts work, it does not protect it.
- An outside card nobody takes stays in the queue. Nothing times it out.
- A route change and a claim are each one synchronous step, so of two that race one wins and the
  other is refused. A runner that leased the card's run meanwhile lets it go.
- An outside card spends no resident task. Giving it back to anyone spends one; leaving a waiting
  card outside gives its task back (`held_task`), as long as the resident has not started it.
- Repository, drift and duel cards cannot be left for an outside agent.

## Outside agents

An agent connected over MCP (Claude Code, Codex, Cursor…) is a run author like the resident. It
has at most one live run per canvas, which its `set_status` lines and frame edits feed:

- **Its own work.** A non-empty `set_status` with no live run opens an `external` run: `agent` is
  the name it gave, `owner` the token's user, `title` the status, and it starts `running`. Each
  status is a step (`step_start` with tool `set_status`, closed by the next status), and the
  first edit of each frame while the run is open is a `frame_touched` (the same path that feeds
  the task lines, `trackTaskFrame` and `autoTask` in `server/actions.ts`). `set_status("")` ends
  it `done`, so does its presence expiring.
- **A board card.** `list_queued_cards` (view access) lists the queued prompt cards, oldest first
  (those [left for it](#who-takes-a-card) before the others), with run id, title, who asked, attachments, scope, library references, page and pipeline.
  `claim_card` (edit access) takes one atomically: the card must still be queued and untaken. The
  card carries the agent's name, so the resident never starts it; the run moves to `running`
  under the agent with a state event `by` the agent ("Claimed by …"), and the result carries the
  same brief the resident's prompt gets (`server/cardBrief.ts`). A second claim, or a claim
  after the resident took it, fails naming the holder. An agent holds one card at a time, and a
  resident role's name cannot claim. `finish_card` (only the claimer, same name and same user)
  with `done` moves the card on the way the resident does (next stage, or complete), with the
  summary as a `text` event and an activity line; with `failed` it pauses the card for a Retry,
  with the summary as the reason. What the agent writes while it holds the card names the card's
  run, so its frames go through the same [review](#review). Another account's agent of the same name
  is not taken for the claimer.
- **Stop.** `POST /api/runs/:runId/stop` ends a claimed or external run `stopped` at once; the
  frames stay as they are. The agent reads "RUN STOPPED: run … was stopped by …: stop working on
  it" in its next tool result (the same channel as human feedback, `withFeedback` in
  `server/mcp.ts`), once. A `set_status` before it has read that opens no new run, and
  `finish_card` on a stopped run says it was stopped.
- **A claimer that leaves.** Its presence expires after 20 s without a status or 60 s with one,
  but the claim outlives it: writing a large page can keep an agent silent for minutes. When it
  has called no tool on the canvas for `CLAIM_IDLE_MS` (10 minutes) before `finish_card`, the
  card goes back to the queue: the run moves `running` to `queued` with
  `attempt` + 1 and the reason in its state event, and the resident or another agent can take
  it. The agent reads "CARD RELEASED" if it comes back.

A claim is saved on the run: `claimed_by` holds `mcp:<user id>`, and `lease_until` the moment
it goes back to the queue (`CLAIM_IDLE_MS` after the agent's last tool call, written at most
every 30 s). On boot `externalRuns.hydrateClaims` reads the claims back, so a claim survives a
restart and still goes back to the queue `CLAIM_IDLE_MS` after the agent's last call. A runner
never takes a run with `claimed_by` set. Repository and drift cards are not listed: they need
the resident's own runner.

## The queue

The resident's work goes through one runner per process (`agentRunner`). A run it executes is
**leased**: `lease_owner` names the runner (`runner:<role>:<host>:<pid>:<nonce>`, so a restart
is a new owner) and `lease_until` says until when.

- **Claim.** Every lease is a compare-and-set `UPDATE`: it takes a run only if it is free or its
  lease ran out. `claimNext` picks the oldest queued run (`created_at`, then `id`) with
  `FOR UPDATE SKIP LOCKED`, so two runners on one database never execute the same run. The
  resident leases the cards and asks a sweep is about to take (`adopt`) before it takes them;
  a run another runner holds is left to it.
- **Heartbeat.** Every 15 s the runner renews its leases for 60 s more (`DOOP_RUNNER_LEASE_MS`, a
  quarter of it between two renewals). A run whose renewal fails was resumed by another runner: this
  one lets it go.
- **Release.** When a held run leaves `running` (done, failed, stopped, waiting for a person,
  or down its pipeline), the runner frees its lease once the state is written.
- **Cap.** At most `DOOP_RUNNER_CONCURRENCY` executions at once (default 2): a canvas sweep is
  one, whatever number of cards it batches. More requests wait their turn, oldest first.
- **Clock.** A run held longer than `DOOP_RUN_TIMEOUT_MS` (default 20 minutes) ends `failed`
  with "Stopped after 20 minutes: a run may take at most that long. Retry when you are
  ready.", and its model turn is aborted.
- **Shutdown.** On `SIGTERM` the runner claims nothing new and lets running executions finish
  for `DOOP_RUNNER_GRACE_MS` (default 25 s). It then ends the leases still held, so the next
  runner resumes them at once instead of waiting for them to run out.

One log line marks each move: `[runner] claim`, `settle`, `release`, `resume`, `fail`,
`timeout`, `lost` and `skip`, with the run and canvas ids. `GET /healthz` reports
`runner: { mode, cap, executing, waiting, held, draining }`.

## Resume

A run still `running` whose lease ran out lost its runner: the process stopped or hung. The
runner's queue sweep (every 5 s, and once at boot) finds it:

- Below `DOOP_RUN_MAX_RESUMES` (default 2) resumes in a row, the run goes back to `queued` with
  `attempt + 1`, `resumed: true` and the reason "Picked up again: the process running it
  stopped before it finished." The card or ask is free again, and the next sweep takes it.
- Past the max, it ends `failed`: "The process running it stopped too many times before it
  finished. Retry when you are ready."

The new attempt's first prompt carries a note built from the previous attempt's events
(`previousAttemptNote`): that it was cut off, the frames it touched, its last steps (done,
failed or unfinished) and the end of its last answer, with the instruction to keep what is
done and not redo it. A first attempt gets no note.

This replaces "fail what was running on boot". `hydrateRuns()` fails only a running run that
cannot be resumed (an `external` or `review` run, or one with no card or ask) with "Interrupted
by a server restart"; the data loader in `server/db/persist.ts` leaves the cards and asks of a
resumable running run as they are, for the runner to resume. Chat asks follow the same rule as
cards. Queued work stays queued, and a `needs_input` run keeps waiting for its answer.

## Modes

`DOOP_AGENT_RUNNER` picks where the resident runs:

- `inline` (default): in the web process, as before, through the runner above.
- `separate`: a `server/worker.ts` process (`bun run worker`, needs `DATABASE_URL`) claims from
  the same queue, and the web process stops running resident work. The two talk over Postgres
  `LISTEN`/`NOTIFY` (`server/runBridge.ts`): `doop_run_events` carries a run id when its row or
  events land, and the web process reads them from its last `seq` and broadcasts them to the
  room in order; `doop_run_control` carries Stop (`POST /api/runs/:runId/stop` answers 202) and
  wake-ups.

**Separate mode is not ready to switch on.** The resident reads and writes the canvas, the
cards, the chat and the comments in the web process's memory, so the worker refuses resident
work and logs why. The bridge and the worker's claim loop are proven with a stand-in executor
across two processes (`tests/runBridge.test.ts`). The next step, in a later phase: the worker
runs the model loop and calls the shared registry tools on the web process through the per-run
MCP endpoint.

## On screen

Three places read the runs, and none of them asks the server once per event:

- **Runs** (`src/components/runs/RunsPanel.tsx`), the second tab of Ask, for editors. The rows, counts,
  places in line and older pages come from [the runs list](#the-runs-list); the room's `run` messages
  update a row at once. A burst of changes reads the first page again once, 1.5 s apart at least
  (`src/lib/runList.ts`). "Needs you" holds questions and plans first, the oldest on top, then the
  newest reviews; when the counts say there are more open runs than the ones held, they are read too.
- **A run's detail** (`RunDetail`), in the list's place. `src/lib/runStory.ts` reads the events page by
  page and follows the room; `src/lib/runLines.ts` turns them into a line each. `RunAttention` is the one
  place for the question, the plan and the frames to decide on. A model, tokens or effort the server
  does not give is left out. The cost shows here, to editors, and nowhere else.
- **The cards above the bar** (`src/components/editor/RunCardStack.tsx`, rules in `src/lib/runCards.ts`):
  one per open run, two shown and then "n more". A done or a stopped run keeps its card 8 seconds, a
  failed one until it is dismissed. The clock stands still while the pointer or the keyboard is on the
  stack, or the page is out of sight, and never for a stack that is not on screen. What ended before
  the page opened never comes back as a card. A Stop, a Cancel or a Retry that fails says why in a
  notice, in the detail's words.

## Not yet

- The Ask v2 screens for the single Ask field, a plan, and the review of each frame with its before and
  after. Until they come, no composer sends a `context`, the chat does not show the steps an agent
  says, and a run's detail sends a plan to the chat and lists the frames with today's `RunFrames`.
- An outside agent has no way to ask: it finishes its card, or fails it with the reason.
- `set_status` task lines and the auto task still work as before, beside the runs. No screen reads
  them any more: Runs and the cards show the `external` run.
- Separate mode (above) does not run the resident yet.
