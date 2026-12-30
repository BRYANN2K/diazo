# Runs and run events

How a request to the built-in agent is recorded, from the moment it is queued to the moment it
settles, and how the browser follows it live. Read by contributors working on the resident agent,
the Ask panel or the cards above the bar.
Status: current (the Ask panel; separate mode runs the agent), updated 2026-12-22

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
| `sliders`         | a frame, the sliders the run `added` to it, by variable, and those nobody can pull       |
| `plan`            | the summary and screens of a `propose_plan`, and the chat line it is                     |
| `question`        | `id`, `text`, `options`, `suggested`, `why`; without an `id`, a question about a comment |
| `answer`          | `text`, `by`, the `questionId` it settles, the `option` picked and the `context`, if any |
| `review_decision` | the frame, `keep` or `revert`, `by`, and `deleted` when it was deleted by hand           |
| `usage`           | tokens in and out for one model turn                                                     |
| `error`           | the reason, and whether a retry may help                                                 |

`sliders` is told at the write, before the room has the frame, against the last finished version of it. So whoever
asked for one knows whose it is, whatever its name, also after a reload. A value that moves is not one, nor a slider
that a person adds, nor one that a person set and that the server [kept](sliders.md#an-agent-asks), whatever the agent
made of it. `isFull` says that they were skipped because the frame has all it can.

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
  it and the decision. `server/runReview.ts` applies the decisions. The same table keeps the page
  before each comment ([below](#the-page-before-each-comment)).
- `server/runAnswers.ts` writes what was asked and answered into the next turn's first message.
- `server/askContext.ts` checks what an ask points at and puts it in words; `server/askImages.ts`
  reads its images. `server/agentChat.ts` posts the agent's lines and reads a thread back.
- `server/designWork.ts` is what the design loop works on, a card or an ask, and where each one's
  question and closing words go. `server/runSteps.ts` holds the steps an agent says.
- `server/runQueue.ts` reads and writes the leases, `server/runner.ts` is the runner,
  `server/residentRunner.ts` plugs the resident into it, `server/runResume.ts` builds the note
  for a resumed attempt.
- `server/agentLoop.ts` is the model loop, and `LoopHost` what it needs from the canvas side;
  `server/resident.ts` implements it, one session per execution. For a worker ([Modes](#modes)),
  `server/jobHost.ts` serves a session over HTTP and `server/runMcp.ts` its tools over MCP;
  `server/jobClient.ts` and `server/agentWorker.ts` are the worker's side, `server/jobContract.ts`
  what they say to each other. Migration `0091_agent_jobs` adds the `agent_jobs` table.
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
- `init` also carries `pendingFrames`: each frame a run left that nobody has decided on, `created` or
  `changed`, for the runs the server holds in memory. `run:frame` then tells one frame at a time: a
  run changed it, or somebody decided (`change: null`). `streams` names the frames an agent is
  streaming a design into, so a client that joins or reconnects sees them too.
- `GET /api/canvases/:id/runs` lists a canvas's recent runs; `GET /api/runs/:runId?after=<seq>`
  reads a run and a page of its events after `seq` (`nextAfter` when there is more). Both need
  view access to the canvas, like the chat and the task list.
- `GET /api/canvases/:id/outside-agents` gives the few runs that say which outside agents have worked on a canvas, when,
  for whom and on which frames: the newest of each agent and person, and the newest on each frame. For editors only.
- What a run cost (`costUsd`, on the row and in `usage` events) is for editors, like
  `GET /api/canvases/:id/usage`. `server/runCost.ts` takes it out of every REST answer and room
  message for anyone else.
- `POST /api/runs/:runId/stop` and `POST /api/chat/:messageId/stop` stop a run. Both need edit
  access, like a card's Stop.
- The client (`src/lib/runs.ts`, `src/lib/runSync.ts`) merges events by `seq`. When it joins
  mid-run or sees a gap, it reads the missing events over REST, then keeps following the room,
  so nothing is shown twice or skipped.
- Ask shows a run as a turn of its [thread](#the-thread), and every run of the canvas in
  [Runs](#runs-in-ask). `RunQuestion` and `RunFrames` draw the question and the frames to keep or
  revert, in both places.

### The thread

Ask shows one conversation at a time (`src/components/ask/`), in the tab Agent of the right column, what people said on the right and the
agent on the left. `src/lib/askThreads.ts` cuts the canvas's chat log into threads, then a thread into
what each ask led to: its lines, and its run told once. Asks that waited while the agent worked are
taken on together and share one answer.

Beside the agent's name stands where the run is:

| State          | It says                                       | Below it                                                                     |
| -------------- | --------------------------------------------- | ---------------------------------------------------------------------------- |
| `queued`       | `queued`                                      | nothing yet                                                                  |
| `running`      | `working · 0:14`                              | the steps, then the words as they stream                                     |
| `needs_input`  | `needs your answer`, or `needs your approval` | the question with its answers to pick from, or the plan                      |
| `needs_review` | `ready for review · 0:42`                     | the closing words, then Keep and Revert for each frame, and for all from two |
| `done`         | `done · 0:42`, and how the review ended       | the closing words                                                            |
| `failed`       | `failed · 0:08`                               | the reason, and what it left to revert                                       |
| `stopped`      | `stopped by Alex · 0:08`                      | the steps it went through, and what it left to revert                        |

- **One quiet action** ends that line: Stop until the work is over, Retry once it failed or was
  stopped. Each takes the other's place, so a double click counts for one (`isFirstClick` in
  `src/lib/agentUi.ts`). A plan has its own buttons instead.
- **What did not go through** is said beside the button that was pressed, on an answer as on a plan
  (`useAskAction` in `src/hooks/use-ask-action.ts`). The words are the ones of the run cards
  (`actionProblem` in `src/lib/runActions.ts`): the server's reason, or the connection when no answer
  came. They leave with the next press. A Stop or a Retry of several asks sends again only what is left.
- **The time** is the agent's own. What it spent waiting on a person is left out (`timeSpent` in
  `src/lib/askRun.ts`).
- **The steps** are the ones the agent [said](#steps), after the last two tool calls it made before
  saying them. An agent that says none shows its last six calls. The step under way names the frame in
  hand, a finished one the time it took. They stay out for whoever saw them happen; in a turn that was
  over before, a chevron unfolds them.
- **One field** sits under the thread. It answers a question that is open, asks for a change to a plan
  that waits, and replies otherwise.
- **A launched plan** follows its screens: the state of each card, its Stop or Retry, then Keep and
  Revert once it is drawn.
- **The panel opens** on the last conversation with work in it or a line from the last hour. Without
  one it starts a new one, with the recent ones listed under it. On a computer, "Past conversations" lists them all.
- **Its end** stays in view while it grows, until the reader scrolls up. A button then leads back down,
  and says when something new was said.
- **Someone who cannot edit** reads the same thread without its buttons. Who may comment writes to the
  room with the field.
- **A long conversation** goes on past the log. A canvas keeps the last 200 lines of its chat, 100
  after a restart. The agent reads the last 60 of the conversation among them, and its question or its
  plan is settled there, even once the first line is gone (`chatThread` in `server/actions.ts`).

### Runs in Ask

Runs (`src/components/ask/AskRuns.tsx`) is a view of the tab Agent, in the right column: every run of the canvas, whoever
asked for it and whichever agent works it. The word Runs over a conversation opens it, with
a yellow square when a run waits for an answer, or an ink dot when one only waits to be looked at. Somebody who cannot edit
has the same line over Conversation, in the "…" of the left column. On a phone the "…" of the bar opens it.

- **The list** (`src/components/runs/RunsList.tsx`) reads [the runs list](#the-runs-list) page by page,
  and the room's `run` messages move a row at once. A burst of changes reads the first page again
  once, 1.5 s apart at least (`src/lib/runList.ts`). "Needs you" holds the questions and plans first,
  the oldest on top, then the newest reviews. "Working" holds the running ones, then the queue with
  the next in line first. The rest goes by day. When the counts say there are more open runs than the
  ones held, those are read too.
- **A run's page** (`RunDetail`) opens in the list's place; the list stays behind it with its filter
  and its scroll. `src/lib/runStory.ts` reads the events page by page and follows the room, and
  `src/lib/runLines.ts` turns them into one line each. A model, tokens or an effort nobody gave is
  left out. The cost is here, for editors, and nowhere else in Ask but on a duel.
- What can be done with a run is at its foot (`RunActions`): answer, keep or revert, stop, cancel,
  retry, and [who takes](#who-takes-a-card) a card that waits. A plan is decided on in its
  conversation.
- Once its work is over, a run's time is the one between its start and its end, in the list and on its
  page: the list has no events to take the waits out of it.

The tab itself has a square, whoever asked: yellow when a run waits for an answer, else cyan while one
works (`agentsStand` in `src/lib/runs.ts`). Somebody who cannot edit has no tab, so no square either.

### The cards above the bar

While the tab Agent is not in view, a run has a card above the bar, whoever asked for it and whichever agent works it
(`src/components/editor/RunCardStack.tsx`). Which runs have one, in what order and for how long is in
`src/lib/runCards.ts`.

| State          | The card says                                                        | Its action               | It goes                      |
| -------------- | -------------------------------------------------------------------- | ------------------------ | ---------------------------- |
| `queued`       | `Diazo · next in line`, or whom it waits for                         | Cancel                   | when an agent takes it       |
| `running`      | `Diazo · step 3 of 5 · 0:42`, `working` when the agent said no steps | Stop                     | when it ends                 |
| `needs_input`  | `Diazo · asked 1m ago`, `Diazo · proposed a plan · 1m ago`           | Answer; Review on a plan | once answered                |
| `needs_review` | `Claude Code · 2m ago`                                               | Review                   | once decided on, or put away |
| `done`         | `Diazo · kept · 1:12`                                                | none                     | after 8 s                    |
| `failed`       | `Codex · lost its session · 3:02`                                    | Retry                    | once retried, or put away    |
| `stopped`      | `Claude Code · stopped by Alex · 0:20`                               | Open                     | after 8 s                    |

- **Two at most**, then "n more", which opens Runs. First what waits on a person: the questions and
  plans, the oldest on top, the newest reviews, the last failure. Then what has just ended, what
  works and the queue. Older failures close the stack, so that they hide no work.
- **The eight seconds** hold while the pointer or the keyboard is on the cards, and while nobody looks
  at the page. Nothing trades places under a pointer about to press.
- **No card for the past.** What had ended before the page opened stays in Runs. A review that was put
  away has a card again once its run moves.
- **Pressing a card** flies to the last frame its run touched, or opens the run when it touched none.
- **The words** name the agent, then where it stands, then the time. On a computer the
  name gives way first, then the time, which goes whole, and never where it stands. On a phone the time
  goes first. An outside agent on work of its own puts what it is on (`set_status`) in the title. The
  title of an ask is written for the reader, "Claude Code on your comments" or "on Maya’s comments", and under it the comment
  the agent is on, then how far: "A softer title, 2 of 3". The stored title, "3 comments", is for a page opened before.
- **While the properties are open** the stack is one line: the first run and how many more.
- **Someone who cannot edit** reads the same cards without what they may not do.
- **On a phone** an ask on comments has one black line in place of its card, with "See them", which opens the Comments list:
  the first of them in the order of the cards ([DESIGN.md](DESIGN.md#mark-on-a-phone)). The other runs keep their cards.

### On a frame

The line over a frame says what an open run is doing with it (`src/lib/frameRuns.ts`,
`RunLabel`). The first line that applies wins, and the newest run before an older one:

| Label                   | While                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Diazo, 3 of 5`         | a design streams into it, or it is the last frame a running run started on. The number is the run's `progress`; a run that says no steps has none |
| `waits for your answer` | a run about it is in `needs_input`                                                                                                                |
| `new, by Diazo`         | a run created it and nobody has decided on it                                                                                                     |
| `changed by Diazo`      | a run changed it and nobody has decided on it                                                                                                     |

The first is a cyan tag at the end of the line, in place of the status. The second is on yellow, the two
others in soft ink, and the status stays after them. A run that is done, failed or stopped puts no label.
Someone who cannot edit reads "waits for an answer". On a small frame each label becomes a square of 10px,
cyan or yellow, with its words under the pointer.

A frame being drawn also has a thin line and four cyan squares (`HolderMarks.tsx`), the same at every
zoom, and its agent stands beside it, a cyan arrow with its name (`Cursors.tsx`). An agent has no
pointer: the client places it from the frame it draws. All of it goes when the drawing ends. The
other labels are words only.

An empty frame about to be filled shows the sketch of a page with two small jellyfish
(`DraftSketch`) until its first design arrives. That is a frame an agent draws now, or one that a run
created and has not finished with. An empty frame a person made keeps its own look until an agent
starts on it. An agent that works without a run says nothing between creating a frame and streaming
into it, so the sketch waits for the stream.

An agent that has taken a card and touched no frame yet gets a placeholder where the server would
put its first frame, right of the last one (`GhostFrames`). It says that the agent has not started: a
dashed line without squares, plain grey blocks that hold still, and over it the agent's name on cyan, then
"Works here next". When there is no room the words leave first, and the name is cut last. It goes when the
agent touches a real frame, and when the run stops or fails before that.

One sketch at most moves at a time, the first on screen. The others hold still, and all of them do
under reduced motion.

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
- In Ask's field each of them is a chip (`src/lib/askField.ts`, `src/lib/askExtras.ts`, `src/lib/askContext.ts`). What is
  selected on the canvas attaches itself and can be taken off before sending. `@` lists the frames of
  the page, then the pages. Images come from the paperclip, a paste or a drop. A send that fails
  leaves the words and the chips in the field.
- The line keeps it by name (`context` on the chat message, over REST and in the room), so a chip
  still reads once its frame is gone. The element also gets a `label`, the name the Layers panel
  gives it. An element a script made is not in the saved HTML: it goes by the end of its path.
- The agent reads it as the canvas is when the work starts: name, size and page of each frame, the
  element with its HTML, and what was deleted since. The images go in its first message when the
  model sees images. A text-only model is told it cannot see them; a desktop CLI, which takes text
  only, looks at their frames with `screenshot_frame`.
- The line beside what is picked (`src/lib/askBeside.ts`) sends the same `context`: one element, the frames, or the
  open page when nothing is picked. It names an element by its id, `[data-doop-id="..."]`. An id that is no longer in
  the saved HTML answers 400, with that selector in `missing`: the element was deleted. What one names there with `@` goes
  first in `frames` and `pages`, within the same limits, and one place is always left for the thing itself. Its pictures
  are `attachments`, uploaded when one sends. Each remembers its frame, so a second try never adds another.
- `id`, 16 to 32 letters, figures, `-` or `_`, is optional: the id the line will have. Sent again with the same one,
  because the answer was lost, a request is still one line, one run and one task, and the answer is the line made the
  first time. An id that another person or another canvas used answers 409.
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
canvas and are not in the timeline.

- Each call that changes something is a `steps` event, and the run's row carries `progress`, so a
  list or a card can read "3 of 5" without the events. The room, REST and the runs list send it.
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
- **No check decides.** The agent reads what the anti-slop lint says with each of its changes, and
  the server's own loop asks it once, before it ends, to look at its frames and to fix the errors
  (a desktop CLI ends by itself). Whatever is left then, the run still goes to its review.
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

### The page before each comment

When an agent does a comment, the server keeps each frame as it was just before the first write for
that comment: a version in the history of the frame, which the page can be [put back](#putting-a-comment-back)
to.

- **Which comment.** The one the agent is on: `commentInHand` in `server/actions.ts`. It holds for an
  outside agent and for Diazo, in both modes.
- **Which writes.** Those that change the HTML or the size of a frame. The first one always starts a
  version, also inside the two minutes that make one version otherwise. So what a person changed after
  the agent took the comment is in it. A frame that only followed a component has none: putting back
  the main brings it back too.
- **A drawing in pieces** is never a "before". A comment that begins inside one has the page from
  before that drawing.
- **Where.** A row of `run_frames` with the id of the comment as `run_id` and `kept` as its decision,
  then `reverted` once the comment is put back. The version and its row are written together, before
  the agent has its answer. No run has these rows, so no review lists them.
- **How to read it.** `pageBefore(commentId)` in `server/db/persist.ts`: one entry for each frame, with
  `created` or a `versionId`. An entry with neither is lost: the version left the fifty that a frame
  keeps, or the frame was deleted. A comment that a person solved has none.
- **The same one twice.** A comment that an agent solves with nothing done since the one it solved
  before has the same "before". A move, a name, a guide or any other tool call that may change
  the canvas counts as something done, and the comment then has none. `server/agentSteps.ts` counts
  them, in memory: after a restart nothing is known, so there is none.
- **Done twice.** The first "before" stays. A new one takes its place only after `reverted`.

### Putting a comment back

`server/putBack.ts` puts the frames of a comment back as they were before it, and opens the comment
again. All of it moves, or nothing does. It takes the right to edit.

- `GET /api/canvases/:id/put-back?comment=<id>` answers `facts`, or `null` when there is nothing to put
  back: no agent did the comment, its "before" is lost or put back already, or one of its frames is
  deleted. `facts.before` names the version of each frame, none for a frame the agent made: it is what
  "Look at before" shows. The browser reads each version by the route of the frame's history.
- `POST /api/canvases/:id/put-back` takes `{ commentIds, told }`. Several ids are the comments of one
  ask: all that it did goes back, also what it wrote for one that it did not finish.
- **What goes with it.** Comments solved with the same "before" (`along`). Comments that an agent solved
  on these frames since (`since`), with their own frames. Each frame goes to the earliest "before" of
  them all. A comment that a person solved stays solved.
- **What is told first.** `changedBy` names who wrote what a frame holds since its "before", and is not
  the work of an agent for one of these comments. A person who edited while the agent was at it is one.
  A move, a rename, a lock, an approval and a stamp are no change. After a restart of the server, a
  move may count as one: the last writer is then read from the frame. `goingComments` counts the
  comments on a frame that goes away.
- **The server compares.** `told` is a hash of what was answered and of the design of each frame. When
  it is not what is true at the write, the answer is 409 with the new `facts`, and nothing moved.
- **At work.** While an agent is on a comment of one of these frames, or a card that it is running has
  one, the answer is 409 with `busy`.
- **What it writes.** The comments open again as with "Open again": no agent is asked, and nothing is
  sent. Then each frame goes back as a restore from its history does, so the status moves as after any
  edit, the ids of the things with an open comment are written again, and what was there is a version.
  A frame that was made is removed with its history kept, so ⌘Z brings it back with its comments. The
  rows of the "befores" become `reverted`.
- **⌘Z** of who pressed puts the agent's work back on the page. The comments stay open.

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
about 3 ms on an embedded database, 5 ms over HTTP.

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
- **A comment.** `get_review` reads the open comments (view access) and, with `claim` or `claim_all`, takes those of its
  answer (comment access). One function chooses them (`server/commentChoice.ts`), and choosing, taking and reading are one
  synchronous step, so of two agents one gets a comment and the other is told who has it. The taking writes
  `claimedBy` alone, never `forAgent`: Diazo does not start, `diazo wait` does not wake, and no webhook or email leaves for it. A request that waited for
  Diazo gives its task back. The comments it takes are [one run](#an-ask-is-one-run). `agentWork`
  (`shared/agentWork.ts`) says which of them the agent is on, for the pin, the list, the thread and the ink: the first
  one still open, in the order of `claimedAt`. Memory and the thread ask `wasAsked` (`shared/comments.ts`). An
  agent of the same name for another account is another agent, also after a restart. A resident role's name cannot take
  one.
- **Comments a person asks it for.** `POST /api/canvases/:id/asks` with `{ agent, commentIds }` (edit access) asks one
  agent, by name, to do open comments. `askAgent` (`server/commentAsks.ts`) is the one way in, and `whoHas`
  (`shared/asks.ts`) says who has a comment.
  - An ask is a row of `reviews` whose id starts with `ask_`, and its comments carry that id and the name
    (`target_agent`). Both are written in one transaction before the answer, which says what was asked and why the rest was
    not free: solved, gone, with an agent, waiting for one, or still being written. Asks of one canvas are served one after
    the other, so a comment goes to one agent.
  - The frames of its comments go to Changes requested, and `review.sent` leaves. Retry asks the same agent again,
    moves nothing and sends nothing.
  - Asked of Diazo, it is one task of the person who asks, whoever wrote the comments, and a run of its own on those
    comments alone. It waits through a restart (`hasQueuedWork`). The task goes back when the last of its comments is solved
    or deleted, or loses its frame, before Diazo began; while one still waits it stays spent. A task held this way is in
    memory: after a restart it does not go back.
  - Asked of an outside agent, it costs nothing. The agent reads "ASKED OF YOU" in the result of the next tool it calls on
    the canvas with its `agent_name`, whatever the tool (`server/askNotes.ts`), once, and once more after a restart while
    nobody has begun. `diazo wait` wakes too ([cli.md](cli.md)).
  - Nobody else takes it. `get_review` lists it apart, and `resolve_comment` and `reply_to_comment` refuse, with the name of
    the one that was asked. Capitals in a name do not count. A person can still answer, solve or delete it.
  - An agent that never comes keeps it, until somebody solves it, names another one in an answer, or
    [gives it to Diazo](#an-agent-that-does-not-come).
- **A comment that names it.** A person who can edit asks an agent by its name, `@Claude Code`, in a comment or in an
  answer (`shared/personMentions.ts`, then `askByName` in `server/commentAsks.ts`). It is the same ask, for one comment, with
  an id that starts with `ask_name.`.
  - Only an agent that the canvas knows can be named: it is here, or it has worked here (`server/outsideAgents.ts`). With
    several names the first one has the comment. In the words of an agent, the name of an outside agent is only a word.
  - It asks when the words are finished. No frame changes status, and `review.sent` does not leave: `comment.created` or
    `comment.replied` says it. An ask by name is in `reviews`, so `diazo wait` wakes for an old comment too.
  - The words of a new comment that name a role of Diazo ask it with no row in `reviews`, as before.
  - A name in an answer, Diazo's too, asks for the comment that it answers, with the whole thread: once done, the comment is
    solved. The answer keeps the name (`target_agent`) and never waits by itself. The ask, and the task for Diazo, are those of
    whoever wrote the answer. An answer from before that still waits by itself starts Diazo when the server starts.
  - Another name later moves the comment, also from an agent at work on it. A run of Diazo that had it neither answers nor
    solves it (`stillHas` in `server/actions.ts`), what it drew stays, and its task stays spent. An outside agent reads "NOT
    YOURS ANY MORE" in the result of its next tool, once; after a restart it hears it only when it tries to answer or solve.
    The author of a comment cannot move it by changing its own words while an agent has it: they are locked.
  - Taking the name out of the words takes the request back while nobody has begun.
- **One thing in hand.** An agent, by its name and its account, has one card or one ask at a time on a canvas. Until it
  ends, `claim_card` is refused and `get_review` takes nothing, and the answer says what to end first. The result that ends
  it says what else waits.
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

### An ask is one run

The comments that a person asks one agent to do are one `review` run from the moment of the ask. `Run.asked` has the id of the
ask and each comment, with its words and where it stands: `done`, `on`, `next` or `failed` (`shared/runs.ts`). It is kept
inside `progress`, so it needs no column. A run from before has no `asked`, and reads as it did.

- **Whose.** It is the run of the person who asked. It waits (`queued`), then the agent is on it (`running`), then it is
  `done` when its last comment is solved. An outside agent's run keeps nothing for a [review](#review): what it drew stays.
- **Asked twice.** The same person who asks the same agent for the same comments gets the same run. Other comments are another
  run. Two people are two runs, and the agent does the oldest first.
- **One agent.** While an agent holds the run, all that is left of the ask is its own, also what it did not take yet. An agent of
  the same name that works for another account gets none of it, and reads why. It can take them once the first has
  been silent for ten minutes. An agent that closed all it took, and left some, reads "STILL ASKED OF YOU" once.
- **Told in its own window.** The agent takes comments that no person asked for: the server writes the ask
  (`reviewId` and `targetAgent` on the comments, a row in `reviews`), for the account that runs the agent, and the run starts at
  once. The row has no `sentAt` and `reviews` leaves it out, so the agent's own `diazo wait` sleeps on. No email and no webhook
  leaves.
- **What it says and writes.** `set_status` is a step of that run and opens no other. The frames it writes are in
  its `frame_touched`, as for a card. Nobody is asked to review them, while it goes on or after.
- **"2 of 3".** The comments that are solved, and the one it is on. A comment that is deleted, or given to another agent, leaves
  the run, and the total goes down. A comment that comes back is in it again. `asked.left` has the ids that went out.
- **What it did.** `resolve_comment` takes `done`, one sentence, cut at 500 letters (`shared/solved.ts`). The server writes
  it as the agent's answer, then solves: both or none, since a solved thread takes no answer. It is one `comment.replied`
  and one `comment.resolved`, and what the agent has just answered is not written twice. An agent that sends no `done` is
  answered as before, and its last answer says what it did.
- **A comment that nobody had.** An agent that solves it takes it first (`takeToSolve`), so it has an ask, an agent and an
  account. With another thing in hand it takes it beside, in an ask of its own with no run. It goes to Memory as one taken
  with `claim` does.
- **The end, on the page.** The person who asked reads one notice (`src/lib/askNotice.ts`): the solves of the run, the
  comments of `asked.comments` and `asked.left` still open, and the time from `claimedAt` to `resolvedAt` when one is
  alone. The server sends nothing more for it. The black pins are in [DESIGN.md](DESIGN.md#pins-and-threads); a done ask is in
  `init` while one of its pins may still wait (`reviewsForRoom`).
- **One it cannot finish** has its reason and its Retry, as before. The run goes on with the others.
- **One it did not do.** The agent that has a comment ends it with `resolve_comment` and `not_done`, the reason
  (`leaveNotDone` in `server/actions.ts`). It is for a change that is not possible here, and never for a question.
  - The reason is an answer of the agent in the thread, 1,000 letters at most. It leaves as any answer: one `comment.replied`,
    one line of the digest. Without words the server refuses, and nothing changes.
  - The comment stays open and leaves the ask, so the total goes down. "Ask an agent" counts it again, and `diazo wait` does not
    wake. What the agent wrote on the page stays, and so does [the page before it](#the-page-before-each-comment).
  - With the last one the run is `done`. When none was solved it keeps that comment, as `failed`, to say what it was about.
  - Said twice, it counts once. After a Stop or a Solve it is refused. Another agent reads who has the comment, also one of the
    same name on another account.
  - Its row has `failed_at`, `claimed_by` and `target_agent`, and no `failure_reason`: that is what tells it from a run that
    ended by itself (`isNotDone`, `shared/comments.ts`).
- **Stop** (`stopAsk`) works on a run that waits too, and on an ask of Diazo. What is solved stays solved. The others are
  open, and nobody is asked for them any more. `asked.stopped` says who, and whether the agent had written on a frame. The
  agent reads it once, in the result of its next tool. If that is `resolve_comment`, the comment stays open and the answer says
  who stopped the work (`stoppedOn`).
- **Ten minutes without a call** on the canvas, reads included: the comments wait for the agent again, and so does the run
  (`attempt` + 1). The ask has a new `sentAt`, so `diazo wait` wakes, once. No second webhook leaves. The agent reads "COMMENTS
  RELEASED" if it comes back, and can take them again.
- **A restart** changes nothing: the comments stay with the agent, and the ten minutes count from its last call that was saved.
- **An agent that does not come** has its [own rules](#an-agent-that-does-not-come).
- **An ask that waited before this** has its run at the next start. Comments that an outside agent had taken before it have
  none, and stop at that start with their Retry.

`commentsOfRun` says the comments of a run, and `endInRun` ends one of them without solving it (`server/actions.ts`).
In a thread and in the Comments list, Stop is beside who is on it. Then "Claude Code stopped", who stopped it and after how
long, "Nothing changed." when the agent wrote nothing, and "Ask again". In a thread and in a row that asks for this comment
alone; at the foot of the run, for all that is left.

### A question about a comment

The agent that has a comment asks about it with `reply_to_comment` and `choices` (`askQuestion` in `server/actions.ts`,
`shared/questions.ts`). It is for two readings that the thread does not settle. Diazo and an outside agent ask the same way.

- **The question** is an answer of the agent in the thread. `choices` has 2 to 4 answers to press, 40 characters each at most,
  or `[]` for none. The server refuses anything else and says why: one answer, five, a long or empty one, two lines, the same
  one twice, and `@`, `<`, `>` or `data-doop`. The choices are kept in `refs` of that answer, with a kind (`words`), so it needs
  no column.
- **While it waits** nobody is on the comment. Its root keeps `reviewId` and `targetAgent`, and has no `claimedBy` and no
  `forAgent`. `questionId` names the question in memory alone: a start of the server reads it again from the answers
  (`markQuestions`). No agent takes or solves it, the one that asked included, and that one goes on with its other comments.
  A comment that no person asked an agent for gets its ask at this moment.
- **The run.** While another comment of the ask is left to do, it goes on. With only questions left it is `needs_input`: the
  run says that it waits, the tab Agent has its yellow square, and "Answer" opens the thread of the first question. The ten
  minutes of a silent claim and of an agent that does not come do not count then.
- **The answer** is a press on one of the choices, or words in the thread, of a person who can edit
  (`POST /api/comments/:id/replies`, with `question` for a press). The comment then waits for the agent that asked, in the same
  ask, with a new `sentAt`, so `diazo wait` wakes. Diazo starts at once, or takes it after the comment it is on. It costs no
  task, also with "@Diazo" in the words.
- **What answers nothing.** The words of a person who can only comment, words that name a person, and anything an agent writes.
  Words that name another agent give it the comment.
- **Once.** Of two presses at the same time the first counts; the second answers 409, and the page shows who answered in place
  of the buttons. Solve, another agent and Stop end a question too: its buttons go, and do not come back with "Open again".

### Two ideas to choose from

When a person asked for ideas, or for a choice, on one thing, the agent that has the comment gives two of them with
`reply_to_comment` and `ideas` (`server/ideas.ts` reads them, `server/ideaChoice.ts` takes one). They are a question like the
one above, with the kind `ideas`: what waits, who is on it and how the run stands are the same.

- **An idea** is the HTML of that one thing, written another way: one element, 20,000 characters at most, with no `<style>`,
  `<script>` or `<link>`. The server writes it again, so that a tag left open closes in it, and gives it the `data-doop-id` of
  the thing. For a thing inside a component, `place` is the `<doop-use>` that holds it.
- **Refused**, with the reason: one or three ideas, two that are the same, ideas for several things, a whole frame, an image or
  the canvas. The agent then says them in words. `ideas` and `choices` do not go together.
- **Nothing on the page changes** when they come, and no component. `was` is a hash of what stood there, without our own
  attributes.
- **Take one** (`POST /api/comments/:id/ideas` with `question` and `take`, `"A"` or `"B"`, for who can edit). The page with
  the idea is written as a change of that agent, whether it is there or not, with the page of now as its "before". The
  comment is solved by the agent, and `ended` has `took` and `by`. The first press counts; the next one answers 409.
- **The thing was changed since**: 409 with `changed`, and nothing moves until the same request comes with `isSure`. A thing that
  is gone answers `gone`, and a page that is being drawn `busy`.
- **Two others** (the same request without `take`) is a new ask of the same agent, with "Two others, please." as the answer of
  the person, and one task for Diazo. The agent reads the code of the two first ones in the thread. These can still be taken
  (`others` names the answer) until it gives new ones or asks something else. When one is taken meanwhile, the agent reads who
  took it at its next `reply_to_comment` or `resolve_comment`, and a task that nobody began goes back.
- **The card on the page** (`IdeaCard.tsx`, `src/lib/ideaCard.ts`) is the open thread in another shape. It writes nothing: the
  browser puts the idea in the page it has and shows that page to one person (`showPages`), again each time the page changes.
- **After "Put it back"** the two ideas are there to choose from again, and the run waits.

### An agent that does not come

An ask waits for an outside agent as long as it takes. One reads that nobody has come, and one press gives its comments to
Diazo. The words are in `src/lib/waitingAsk.ts`.

- **"Give it to Diazo"** is under each comment that waits for an outside agent, in the list and in the thread, from the first
  moment, for who can edit. It is the same `POST /api/canvases/:id/asks`, with `insteadOf`: the name of the agent that the
  person read. The server gives a comment only while it still waits for that agent. One that the agent took meanwhile, or that
  somebody gave a moment before, is "not free", and costs nothing. Without `insteadOf`, a comment that waits is never free.
- **One task** of the person who presses, however many comments, and a run of its own for Diazo, which starts at once. With no
  task left the wall opens, and the comments stay with the agent they had. `review.sent` leaves once, as for any ask.
- **The first run** goes on with the comments it still has, and its total goes down. With none left it ends `stopped`, with
  "Noé gave its comments to Diazo." as its reason, and `asked.given` says by whom and to whom.
- **The agent that comes back** reads "NOT YOURS ANY MORE" once, with the name of the one that has the comment, in the result of
  its next tool. If it had begun that comment, what it drew stays. When another agent is only named in an answer, the first
  one reads it for the comments it had begun, and for no other. `resolve_comment` and `reply_to_comment` refuse with that name.
- **After ten minutes** (`NOBODY_CAME_MS`) with no agent on it, the run says "Claude Code has not looked yet" and "Your 3 comments
  have waited 24 minutes.". The time is counted from `sentAt`: the ask, or the moment it went back to waiting. The page has its
  own clock, so the words come on a page that nobody touches. The server sends nothing for it.
- **Its connection is taken away** in the settings (`DELETE /api/mcp-connections/:clientId` or `DELETE /api/agent-keys/:id`) while
  it has the comments: they wait again at once, `asked.disconnected` is set, and the run says "Claude Code was disconnected". The
  server knows which connection called last, for each agent and account, so another person's agent of the same name keeps its
  comments. A board card keeps its ten minutes.
- **It is back.** `asked.disconnected` goes at the first call of that agent, for the same account, or when it takes them again.
- **An ask that nobody took** says "has not looked yet", whatever was disconnected: no connection is known for it.
- **A restart** keeps "was disconnected", which is on the run. Which connection has the comments is in memory. So when the server
  restarts, and the connection is taken away before the agent called again, the comments wait after its ten minutes, and then the
  run says "has not looked yet".
- "Connect it again", in the run and on its card, opens Connect AI. Only the person whose agent it was has it: nobody else can connect it for them.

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
`runner: { mode, cap, executing, waiting, held, draining }`, and in separate mode `onWorkers`.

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

What the cut attempts drew counts as the work of the one that ends the run: it may change nothing more
and still goes to its [review](#review). Any other trip to the queue (an answer, a Retry, a hand-off)
starts that count again.

This replaces "fail what was running on boot". `hydrateRuns()` fails only a running run that
cannot be resumed (an `external` or `review` run, or one with no card or ask) with "Interrupted
by a server restart"; the data loader in `server/db/persist.ts` leaves the cards and asks of a
resumable running run as they are, for the runner to resume. Chat asks follow the same rule as
cards. Queued work stays queued, and a `needs_input` run keeps waiting for its answer.

A `review` run that ends `failed` for any reason (its time limit, a crash, a restart) fails the
comments and the feedback it had taken and not finished, with the same reason. Each then has its Retry.

## Modes

`DOOP_AGENT_RUNNER` picks where the model loop of the Diazo Agent runs:

- `inline` (default): in the web process, through the runner above.
- `separate`: in `bun run worker` processes (`server/worker.ts`). They claim runs from the same
  queue and call the web process for what touches the canvas.

There is one loop (`server/agentLoop.ts`) and one interface behind it (`LoopHost`): inline calls it
directly, a worker over HTTP. A deploy of the web process no longer cuts the work in progress, and
long work does not share a process with the people on the canvas.

| Process | Owns                                                                                          | Writes in the database                         |
| ------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Web     | The canvas, cards, chat, comments; the tools; the prompt; how a run settles; its state events | Everything it wrote before; `agent_jobs.state` |
| Worker  | The model loop: the turns, the retries of a model call, the order of the tool calls           | Leases (`runs.lease_*`); its `agent_jobs` rows |

### Run a worker

1. Use a real Postgres: set `DATABASE_URL`. The embedded database belongs to one process, and both
   processes refuse to start in separate mode without it.
2. Set `DOOP_AGENT_RUNNER=separate` for both, and give both the same environment: the worker reads
   the model connections from the database and the server's own keys from its variables.
3. Set `DOOP_WEB_URL` for the worker: where it reaches the web process. Unset, it is
   `http://127.0.0.1:$PORT`. The access of a run travels on that link: use a private network, or https.
4. Start the web process first: it applies the migrations. Then start `bun run worker`, as many as
   the work needs. In the published image the command is `node_modules/.bin/tsx server/worker.ts`.
5. Give the worker 40 s to stop (`terminationGracePeriodSeconds`, `docker stop -t`): it waits
   `DOOP_RUNNER_GRACE_MS` for its runs, then up to 5 s to hand them back. On an update, restart the
   workers too: both sides run the same version.

[`deploy/k3s/worker.yaml`](../deploy/k3s/worker.yaml) is a complete example, for Kubernetes.

Each worker takes `DOOP_RUNNER_CONCURRENCY` runs at once. It is working if it logs `[worker] up`, then
`[runner] claim` for each run, and if `GET /healthz` on the web process says `mode: "separate"`, with
the runs at work in `onWorkers`. Restart either side at any time, in any order: only the comments and
feedback at work then fail, with a Retry.

If runs stay `queued`, read the worker's log after a `claim`. `no answer (ECONNREFUSED)`, or another reason,
means that `DOOP_WEB_URL` leads nowhere or that the web process is down; it is said again every minute, and
`answered again` ends it. `could not open run`, with `refused with 403` or `not in JSON`, means that something
else answers at that address: a proxy, a login page.

To go back, stop the workers, set `inline` and restart the web process. It takes what waits in the queue,
the comments included, in the run each already has, and resumes what a worker had started once its lease
is over. It deletes every row of `agent_jobs`: inline, nobody has access to a run.

### The contract

What a worker does, in any language. All of it is SQL on two tables and JSON over HTTP;
`server/jobContract.ts` declares every body, and `tests/handWorker.ts` is a worker of twenty lines
that uses nothing else. Times are milliseconds since 1970.

**1. Claim a run.** Pick a name for the process, new at each start (`runner:<role>:<host>:<pid>:<nonce>`).
Take the oldest run that is free, on a canvas where no other run is leased:

```sql
update runs set lease_owner = $owner, lease_until = $now + 60000
where id = (
  select id from runs
  where state = 'queued' and claimed_by is null and route is null and lease_until <= $now
    and kind in ('task', 'chat', 'duel', 'automation', 'review')
    and not exists (
      select 1 from runs other
      where other.canvas_id = runs.canvas_id and other.lease_owner is not null
        and other.claimed_by is null and other.lease_until > $now
    )
  order by created_at, id limit 1 for update skip locked
) and state = 'queued' and claimed_by is null and route is null and lease_until <= $now
returning id, canvas_id;
```

Look every few seconds, and at once on a `wake` (step 6). While the run is held, push `lease_until`
forward every 15 s, only `where lease_owner = $owner and state in ('queued', 'running')`. No row back
means that the run is over or somebody else's: drop it.

**2. Get access to it.** Draw a random `token` (256 bits) and an `id`, and insert the token's hash:

```sql
insert into agent_jobs (id, run_id, owner, token_hash, created_at)
values ($id, $run, $owner, $sha256_hex_of_token, $now);
```

Being able to write that row is what gives access: there is no other shared secret. Never store or log
the token. Send it as `Authorization: Bearer <token>` with every request below.

**3. Open the job.** Every request is a `POST` on `$DOOP_WEB_URL/agent-jobs/<id>/<verb>`, one at a time.

| Verb       | Body                                                                              | Answer                                                                    |
| ---------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `open`     | `{}`                                                                              | `{ status: "job", job, model }`, or `wait`, `kept`, `gone`                |
| `mcp`      | An MCP request (JSON-RPC, stateless): `tools/list` or `tools/call`                | The MCP answer, in plain JSON                                             |
| `progress` | `{ n, events }`, `n` counting from 1                                              | `{}`                                                                      |
| `next`     | `{ id, stopReason, words }`: the model ended a turn without a tool call           | `{ nudge }`: say it to the model as a user message; `{}`: the run may end |
| `settle`   | `{ end, turns, summary, error? }` or `{ end: "timeout", afterMs }`: the last word | `{}`                                                                      |

- `job` holds `kind` (`design` or `chat`), `canvasId`, `system` (text blocks; `cache` marks a prefix worth
  caching), `tools` (name, description, `input_schema`), `prompt` (the first user message: text, or text
  and image blocks as the Messages API has them), `maxTurns` and `maxTokens` (the output of one turn).
- `model` is `{ payerId?, pick? }`: whose connection to use, and the provider, model and effort they
  picked. It is never a credential. The worker finds that in `model_accounts`, or in its own environment
  for the server's key. Refresh a ChatGPT token only with that account's row locked (`for update`).
- `wait` (with `retryMs`): not now. `kept`: the web process works this run itself and has taken its
  lease. `gone`: nothing is left to do, and the web process has written the run's row again if it still
  said `queued`. After any of the three, go to step 5.

**4. Work it.** Ask the model, make its tool calls in order, send the results back to it, up to
`maxTurns` times.

- `progress` events are `{ type: "text", text }` (batch them, about 100 ms),
  `{ type: "interrupted", attempt }` (the model connection dropped and is tried again) and
  `{ type: "turn", usage? }` after each model turn, with `model`, `inputTokens`, `outputTokens`,
  `cacheReadTokens`, `cacheWriteTokens` and `costUsd?`. The cost and the run's words come from these.
- A tool call carries an id of its own in `params._meta["doop/call"]`. No two requests of a job share one.
- `_meta["doop/halt"]` in a result: do not make the other calls of this turn, and answer each with that
  text as an error. `_meta["doop/done"]`: ask the model nothing more, and settle `finished`.
- An `import_webpage` call goes before the other calls of its turn. They wait for the next turn, so the
  model sees the page first.
- `end` is `finished`, `refused` (by the model), `exhausted` (`maxTurns` reached) or `crashed`, with
  `error: { kind, message }`; `kind` is `auth`, `configuration`, `unavailable` or `other`. Past
  `DOOP_RUN_TIMEOUT_MS`, abort the model and settle `timeout`.

**5. Hand it back**, whatever happened. `$not_before` is 0, or later when the run was not worked:

- After a `wait`: now + `retryMs`.
- After a `gone`, a refusal or no usable answer to `open`: 5 s from now, then twice as long each time it
  happens again to the same run, up to 60 s. A refusal (401, 403, 410 that nobody announced with a `stop`)
  or an error is not about one run: claim nothing at all for as long.
- After an error once the job was open: 30 s from now.

```sql
update runs set
  lease_owner = case when state = 'running' then lease_owner end,
  lease_until = case when state = 'running' then 0 else $not_before end
where id = $run and lease_owner = $owner;
```

A run left `running` is resumed by the web process as a new attempt ([Resume](#resume)). If the job was
never open, delete the access too:

```sql
delete from agent_jobs where id = $id and state is null and ended_at is null;
```

**6. Listen** (optional: it only saves time). `LISTEN doop_run_control` gives `{ "type": "wake" }` when work
is waiting, and `{ "type": "stop", "runId" }` when a run is over: abort its model call and drop it.

### When something fails

| What happens                             | What the worker does                                               | What becomes of the run                                                             |
| ---------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| No answer, 408, 425, 429, 502, 503, 504  | Sends the same request again (200 ms, then up to 5 s apart)        | Goes on when the web process is back, while its lease and its time limit hold       |
| `open` gives no job, or any other status | Hands the run back and leaves it alone (step 5)                    | Still `queued`, and tried again at most once a minute in the end                    |
| 401, 403 or 410 once the job is open     | Drops the run at once: it is over, or not this worker's            | Settled already, or resumed                                                         |
| Any other status, or a 200 not in JSON   | Settles `crashed`                                                  | `failed`, with a reason                                                             |
| The answer to a tool call got lost       | Sends the same call with the same id                               | The first answer comes back: the call is not made twice                             |
| The web process died inside a write      | Sends the same call with the same id                               | The tool result says it may already be applied: the model looks before it redoes it |
| The web process died while settling      | Sends the same `settle`                                            | Ends as its card or ask did; `failed` if the worker died too                        |
| The database refuses a write             | Hears 503, and sends the same request again                        | Goes on once the write is stored; the work itself is not done twice                 |
| The database can never store it          | Hears 500, and settles `crashed`                                   | `failed`, with a reason                                                             |
| The worker dies                          | Nothing                                                            | Its lease runs out, and the run starts again with a note; the frames it drew stay   |
| The worker dies on comments or feedback  | Nothing                                                            | `failed` once its lease runs out, and what it had taken with it: Retry works        |
| The web process restarts under them      | Drops the run at its next request (410)                            | `failed` as soon as the web process is back, and what it had taken: Retry works     |
| The worker gets `SIGTERM`                | Claims nothing more, waits `DOOP_RUNNER_GRACE_MS`, ends its leases | Resumed at once by another worker                                                   |
| A person presses Stop                    | Hears it (step 6), or a 410 at its next request                    | `stopped` at once, as inline                                                        |
| Postgres drops the connections           | Opens them again; so does the web process                          | Goes on, while the lease can be renewed before it runs out                          |

**A 200 means that it is in the database**: the frames, the cards, the chat, the run's events and the answer
itself. The one thing that comes later is streamed text, stored by the `progress` batch that carries the
`turn` event. The last answer is kept with the state of the run (`agent_jobs.last_call`, `state`), which is
how a web process that just started goes on where the last one stood. A tool that only reads is made again.

A refused write is kept in order (`server/db/writeLog.ts`) and written again when the worker sends its
request again. When the run is over, a person's Stop included, the web process writes the rest by itself,
every 5 s until it is stored.

### The access

It opens one run, with the tools of its job, as the person who asked: their right on the canvas is read
again at every request, and a person who lost it ends the run `failed`. The web process refuses it when
the run settles, is stopped or resumed, or when the lease ran out or changed hands. A tool call under way at
that moment ends first, and what it wrote stays with the run.

No row of `agent_jobs` stays for good:

- One that opened no job is deleted at once, by the web process or by the worker.
- One whose run is over loses its state at once, or at the next start when the web process and the worker
  both died, and is deleted a day later.
- One whose worker died before it opened it is deleted a day after the run could have ended.
- All of them are deleted when the web process starts in inline mode.

### What separate mode does differently

- **Work that stays in the web process**: `open` answers `kept`, and it runs there as inline does, so a
  web restart still cuts it off (and resumes it). These are the connections that run in a person's desktop
  app (Claude Plan and other local agents), the Gemini cloud pilot, and the cards that read a GitHub
  repository (sketch, design system).
- **One card per run**: inline, cards waiting together for the same person are worked in one conversation.
  A worker takes them one after the other, each with its own review.
- **Comments and feedback** are worked by the workers too, in one run for each agent and person who wrote
  them. They are the one kind of work that cannot be [resumed](#resume): a restart of the web process
  fails them, as inline, and so does the death of their worker. Each has its Retry.

## Not yet

- A finished step shows the time it took, not what it found ("14 layers", "6 colours · 1 font"): no
  event says it.
- An outside agent has no way to ask: it finishes its card, or fails it with the reason.
- `set_status` task lines and the auto task are still written as before, beside the runs. No list
  shows them any more: the line an outside agent is on is the title of its card.
- Who stopped a run is on its page and not on its row after a reload: the list does not carry it.
