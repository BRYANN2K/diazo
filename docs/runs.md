# Runs and run events

How a request to the built-in agent is recorded, from the moment it is queued to the moment it
settles, and how the browser follows it live. Read by contributors working on the resident agent,
the Ask chat or the task cards.
Status: current (phase 2 of the agent runtime), updated 2026-12-21

## The model

A **run** is one request to an agent: a task card, a chat ask, a review sweep, a duel side or an
automation step. A card or an ask has exactly one run; Retry reuses it with `attempt + 1`.

- Kinds: `chat`, `task`, `review`, `duel`, `automation`, `external` (MCP agents, phase 3).
- States: `queued`, `running`, `needs_input`, `needs_review`, `done`, `failed`, `stopped`.
- A run records who asked (`owner`), the agent, the frames it touched, the model as
  `provider` + `model` id, the effort (`low`, `medium`, `high`, `max`; `xhigh` maps to `max`),
  tokens in and out, the cost from the usage ledger, the error, and its timestamps.
- Links back: `taskId` (the card), `chatMessageId` (the ask), `agentRunId` (the `agent_runs`
  ledger row, which is still written as before).

`shared/runs.ts` holds the types, the allowed transitions (`RUN_TRANSITIONS`) and the pure
`transition()` function. `done` is final; `failed` and `stopped` only go back to `queued`
(a retry). `stopped` is its own state, never a `failed` with a reason.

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

## Restart

On boot, `hydrateRuns()` loads the recent runs, and a run still `running` ends `failed` with
"Interrupted by a server restart" after an `error` event. When `actions.ts` then fails the
cards and asks that were mid-flight, their open runs fail the same way
(`runLifecycle.interrupted`). Queued work stays queued, and a `needs_input` run keeps waiting
for its answer.

## Not yet

- `needs_review` is a valid state but nothing sets it yet.
- Runs of outside agents over MCP (`kind: external`) come with phase 3; `set_status` and the
  auto task keep working as before.
