# Runs and run events

How a request to the built-in agent is recorded, from the moment it is queued to the moment it
settles, and how the browser follows it live. Read by contributors working on the resident agent,
the Ask chat or the task cards.
Status: current (phase 3b of the agent runtime: outside agents), updated 2026-12-21

## The model

A **run** is one request to an agent: a task card, a chat ask, a review sweep, a duel side or an
automation step. A card or an ask has exactly one run; Retry reuses it with `attempt + 1`.

- Kinds: `chat`, `task`, `review`, `duel`, `automation`, `external` (an outside agent's own work).
- States: `queued`, `running`, `needs_input`, `needs_review`, `done`, `failed`, `stopped`.
- A run records who asked (`owner`), the agent, the frames it touched, the model as
  `provider` + `model` id, the effort (`low`, `medium`, `high`, `max`; `xhigh` maps to `max`),
  tokens in and out, the cost from the usage ledger, the error, and its timestamps.
- Links back: `taskId` (the card), `chatMessageId` (the ask), `agentRunId` (the `agent_runs`
  ledger row, which is still written as before).

`shared/runs.ts` holds the types, the allowed transitions (`RUN_TRANSITIONS`) and the pure
`transition()` function. `done` is final; `failed` and `stopped` only go back to `queued`
(a retry). `stopped` is its own state, never a `failed` with a reason. `running` goes back to
`queued` for a pipeline hand-off (same attempt), or as a new attempt (`newAttempt`) when the
outside agent that claimed the card left.

## Events

Each run has an append-only list of events numbered by `seq` from 1, with no gaps:

| type            | payload                                                           |
| --------------- | ----------------------------------------------------------------- |
| `state`         | `from`, `to`, and who or why (`by`, `reason`)                     |
| `text`          | a delta of the model's answer, coalesced to about one per 100 ms  |
| `step_start`    | the tool, a short human summary, the frame it targets             |
| `step_end`      | the same step, `ok` or the first line of its error                |
| `frame_touched` | a frame the step created or changed                               |
| `plan`          | the steps of a `propose_plan`                                     |
| `question`      | a question to the person (`ask_in_chat`, a comment reply waiting) |
| `answer`        | the reply that settles a `needs_input` run                        |
| `usage`         | tokens in and out for one model turn                              |
| `error`         | the reason, and whether a retry may help                          |

Text deltas never change what the model receives: the adapters (`server/agentModel.ts`,
`server/openaiAgent.ts`, `server/chatCompletionsAgent.ts`) stream when the caller passes
`onText`, and still return the same final message. A transport that cannot stream emits the
whole answer once at the end of the turn.

## Where it is written

- `server/runs.ts` is the registry: one in-memory entry per open or recent run, with writes to
  the `runs` and `run_events` tables chained per run so they land in order. Migration
  `0086_runs` adds both tables.
- `server/runLifecycle.ts` maps the existing card and chat changes in `server/actions.ts` onto
  run states (queued, claimed, handed off, done, failed, stopped, retried, answered).
- `server/runTrace.ts` follows one resident execution in `server/resident.ts`: streamed text,
  steps, frames, plans, questions, usage, cost and errors. One execution can serve several cards;
  each card's run gets the events, and usage is split between them.
- `server/externalRuns.ts` follows outside agents (below). `runs.onRunMoved` tells it of every
  move, so a Stop from any route reaches the agent.

## Reading and following a run

- The canvas room sends the recent runs in `init` (`runs`), then `run` (the row, on every
  change) and `run:event` (one event) as they happen. Guests do not receive them.
- `GET /api/canvases/:id/runs` lists a canvas's recent runs; `GET /api/runs/:runId?after=<seq>`
  reads a run and a page of its events after `seq` (`nextAfter` when there is more). Both need
  view access to the canvas, like the chat and the task list.
- `POST /api/runs/:runId/stop` and `POST /api/chat/:messageId/stop` stop a run. Both need edit
  access, like a card's Stop.
- The client (`src/lib/runs.ts`, `src/lib/runSync.ts`) merges events by `seq`. When it joins
  mid-run or sees a gap, it reads the missing events over REST, then keeps following the room,
  so nothing is shown twice or skipped. `RunTimeline` draws the steps, the streamed text and
  Stop in the Ask chat and in a task card's expanded row.

## Outside agents

An agent connected over MCP (Claude Code, Codex, Cursor…) is a run author like the resident. It
has at most one live run per canvas, which its `set_status` lines and frame edits feed:

- **Its own work.** A non-empty `set_status` with no live run opens an `external` run: `agent` is
  the name it gave, `owner` the token's user, `title` the status, and it starts `running`. Each
  status is a step (`step_start` with tool `set_status`, closed by the next status), and the
  first edit of each frame while the run is open is a `frame_touched` (the same path that feeds
  the task lines, `trackTaskFrame` and `autoTask` in `server/actions.ts`). `set_status("")` ends
  it `done`, so does its presence expiring.
- **A board card.** `list_queued_cards` (view access) lists the queued prompt cards, oldest first,
  with run id, title, who asked, attachments, scope, library references, page and pipeline.
  `claim_card` (edit access) takes one atomically: the card must still be queued and untaken. The
  card carries the agent's name, so the resident never starts it; the run moves to `running`
  under the agent with a state event `by` the agent ("Claimed by …"), and the result carries the
  same brief the resident's prompt gets (`server/cardBrief.ts`). A second claim, or a claim
  after the resident took it, fails naming the holder. An agent holds one card at a time, and a
  resident role's name cannot claim. `finish_card` (only the claimer, same name and same user)
  with `done` moves the card on the way the resident does (next stage, or complete), with the
  summary as a `text` event and an activity line; with `failed` it pauses the card for a Retry,
  with the summary as the reason.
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

The live entries and notes are in memory: after a restart, running runs fail as below, and the
claimed cards with them. Repository and drift cards are not listed: they need the resident's
own runner.

## Restart

On boot, `hydrateRuns()` loads the recent runs, and a run still `running` ends `failed` with
"Interrupted by a server restart" after an `error` event. When `actions.ts` then fails the
cards and asks that were mid-flight, their open runs fail the same way
(`runLifecycle.interrupted`). Queued work stays queued, and a `needs_input` run keeps waiting
for its answer.

## Not yet

- `needs_review` is a valid state but nothing sets it yet.
- `set_status` task lines and the auto task still work as before, beside the runs. No panel
  lists `external` runs yet (the Runs tab is phase 5); `RunTimeline` names the outside agent
  ("with Claude Code") wherever a run is shown.
- A connected resident takes a new card at once, so outside agents mostly claim what it cannot
  run (no model for that person) until routing and leases arrive (phase 4).
