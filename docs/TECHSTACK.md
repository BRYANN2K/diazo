# TECHSTACK - Diazo

Status: current, updated 2026-12-27

## 1. Language and Runtime

- TypeScript 5.9 (strict mode) - primary language across `server/`, `src/`, and `shared/`.
  `bun run typecheck` uses `tsgo` (`@typescript/native-preview`, the TypeScript 7 Go compiler) for
  speed; the JS `typescript` package serves editors and the ESLint parser.
- Node.js - runtime; `tsx` 4.23.9 runs server TypeScript directly with no build step, both in dev
  (`tsx watch`) and prod (`NODE_ENV=production node --import tsx server/index.ts`).
  Production loads `tsx` inside Node so the server receives stop signals directly and can flush
  pending edits even when its event loop is briefly busy.
- Bun 1.3.10 - pinned via `packageManager` in `package.json`; used as the package manager and
  script runner, not as the server runtime.
- Rust (stable) - `desktop/src-tauri`, the Tauri desktop shell.

## 2. Core Frameworks and Libraries

- Express 4.19.2 - HTTP server framework in `server/`.
- React 19.3.1 - UI framework in `src/`.
- Zustand 4.5.4 - client-side state management.
- Element ids (`shared/elementId.ts`): anything outside a frame that points at an element
  inside it uses the element's `data-doop-id` attribute, stamped into the frame HTML the first
  time something needs it (a comment, an element link, a layer rename, whose undo and redo find the element by it) and kept by agents like every other
  `data-doop-*` attribute. The server stamps (`server/elementIds.ts`, parse5 by source offset,
  so nothing else is re-serialized; `actions.ensureElementId`, exposed as
  `POST /api/frames/:id/element-id` to the comment role) as an annotation: `store.updateFrame`'s
  `annotation` option keeps `ready_for_dev` sign-off, and no version or activity line is written.
  A positional path that does not resolve in the saved HTML (a script-made element, a frame
  mid-stream) is refused, and a comment falls back to the frame at its point. The frame runtime's
  probe reports an existing id as `elementId`; its positional `cssPath` is now only the editor's
  internal selection language.
- Element links use `/c/<canvasId>?frame=<frameId>&element=<data-doop-id>` (no selector form,
  and no backwards compatibility for the old one). `src/lib/elementLink.ts` owns copying from the
  element toolbar and Layers menu, stamping first when the element has no id; `Stage.tsx`
  focuses its page and frame; `FrameView.tsx` resolves the id in the ready iframe, including
  script-created elements, re-picks the positional path so the Layers panel follows, and falls
  back to frame details if nothing carries the id. Browser regressions in
  `tests/pageCanvasBrowser.test.ts` cover initial loading, cross-page links, stamping on copy,
  clipboard round trips, history and script-created or script-removed elements.
- Radix UI primitives (`@radix-ui/react-*`, ^1.x-2.x) + shadcn 4.19.0 - accessible UI primitives
  generated into `src/components/ui`.
- `@anthropic-ai/sdk` 0.115.0 and `@modelcontextprotocol/sdk` 1.12.0 - power the built-in Diazo
  Agent and the MCP server that lets external agents (e.g. Claude Code) design on a canvas.
- One tool registry (`server/tools/`, [tools.md](tools.md)): every canvas tool that MCP clients and
  the built-in agent both call is defined once, with its zod input, annotations, access and handler.
  `server/mcp.ts` registers it from there; `server/resident.ts` sends each model provider a schema
  generated from the same zod (`zod-to-json-schema`, no `$ref`) and runs the same handler. Tests:
  `agentToolParity.test.ts` (every MCP tool is in the registry or listed with a reason),
  `toolProviderSchemas.test.ts`, `toolRegistryAccess.test.ts`.
- Design inspiration (`server/inspiration.ts`, `search_inspiration` in MCP and the resident agent):
  One Page Love's API (`ONEPAGELOVE_API_KEY`; unset, the tool tells agents to brief without an
  exemplar). `/v1/search` resolves the query to taxonomy filters, `/v1/inspirations?status=live`
  returns the sites with style, colour, fonts and sections, dropping the broadest filter until
  something matches; six-hour in-memory cache for the free plan's 1,000 requests a day. Every
  result credits One Page Love and the authors with the entry's link (their terms). Tests:
  `inspiration.test.ts`.
- Where frame CSS goes (`FRAME_STYLES` in `server/guide.ts`): agents are asked to style an element
  in its own `style` attribute, which is what the editor reads and writes, and to keep a `<style>`
  block for what an attribute cannot say (keyframes, font faces, `:root` custom properties, states,
  pseudo-elements, media and container queries, a component's variant rules, the reset). A property
  a state, variant or query changes sits in the stylesheet with its resting value too, since an
  inline value outranks every rule. Guidance
  only: nothing rejects or rewrites a stylesheet, and a frame already styled by classes keeps them.
  The MCP guide, `create_frame`'s description and the resident agent's system prompt carry the same
  text. Tests: `frameStyleGuidance.test.ts`.
- Agent feedback (`server/agentFeedback.ts`, `shared/agentFeedback.ts`): agents talk to the Doop
  team through two MCP tools, which the resident agent has under the same names. `report_issue`
  (kind `issue`: `bug`, `tool_error`, `confusing`, `missing_capability`, `other`) is for where Doop
  got in their way; `share_feedback` (kind `feedback`: `idea`, `improvement`, `praise`, `other`) is
  for what would help or what worked. Each takes a message and optionally the tool and canvas
  involved. Both land in `agent_feedback` with the account and the MCP client's name. `/mcp` is
  stateless (a fresh server per request), so `handleMcpRequest` remembers the `initialize`
  clientInfo name per credential (a hash of the bearer) and falls back to the OAuth application's
  name. Reports go to PostHog as `agent_feedback_reported` with `kind` and share a cap of 20 an hour
  per account. Instance admins read them at `GET /api/admin/agent-feedback` (Admin → Agent
  feedback), 50 at a time with `kind`, `q` (searched on the server, account email included) and a
  `before=<at>:<id>` cursor for older pages. They never reach the humans on a canvas. Tests:
  `agentFeedback.test.ts`, `agentFeedbackHttp.test.ts` (separate HTTP requests).
- Canvas skills (`shared/skills.ts`, upstream issue #380): named know-how per canvas (name, a
  one-line "when to use it" description, markdown), in `canvas_skills` (migration 0060), mirrored
  in memory and copied with the canvas. Unlike guidelines, which every run carries in full, agents
  see only the list and load a skill with `get_skill` when the task matches. An ask naming one as
  `/name` gets its text in the resident's `# Canvas skills` block (`actions.skillsBrief`). REST
  `GET`/`PUT`/`DELETE /api/canvases/:id/skills/:name`, MCP `list_skills` / `get_skill` /
  `set_skill`, the resident's `get_skill` (chat too) and `set_skill`; writes by agents follow
  `AGENT_GUIDELINE_WRITES`. Memory panel section and `SkillModal.tsx`; the `/` list of Ask's field
  writes `/name` into the ask. Tests: `canvasSkills.test.ts`, `residentSkills.test.ts`,
  `skillsUi.test.tsx`.
- Claude Code on the desktop (`shared/localAgent.ts`, `server/localAgent.ts`,
  `desktop/src-tauri/src/claude.rs`): the model menu is what that Claude Code lists itself. The shell
  asks it (`ask_models`: the `initialize` request of its stream-json input, which its SDK sends too;
  no prompt, so no turn and no usage), leaves out the account that comes with the answer and keeps
  the lines for 10 minutes. The page reads them (`claudeCatalog`: exact id, name, efforts, the short
  names each model answers to today) when it opens, in Settings and every half hour, and sends them
  with a poll when they changed or when the server's answer says `wantsCatalog`
  (`src/lib/catalogSender.ts`, Devin and Grok alike). The server keeps them in memory
  per person (`localAgentRuns.catalog`), up to a week after the desktop's last poll. A pick is an
  exact id; a short name saved before (`opus`) still runs, and shows as the model it is. With no
  list, the menu has the four families without a version, and `unlisted` says why (`away`, `oldApp`,
  `noAnswer`). Any other `claude-*` id typed in Settings is accepted by shape (`isClaudeModel`,
  mirrored by `valid_model` in the shell before the value becomes an argument); `effort`
  (`CLAUDE_EFFORTS`, `local_agent_preferences.effort`) rides the
  job and becomes `--effort`. A pre-alias shell's "Invalid model" is reworded by
  `localAgentRuns` into an update prompt. Which `claude` runs: the one picked in Settings
  (`claude_choose_cli`, a native file panel, never a page-supplied path; `cli.json` in the app's
  data dir), else what the login shell's `command -v claude` names (aliases included) when it is
  2.1+, else the newest known install. The shell is asked once per launch (`$SHELL -l -i -c`, 5s
  bound; Refresh asks again) and its `PATH` is given to every CLI process, since a GUI app's
  `/usr/bin:/bin` PATH lacks the `node` an npm install needs. Shells advertise this with
  `__DOOP_CLAUDE_CHOOSE__`.
- The desktop's polls (`src/lib/localAgent.ts`, `src/lib/acpAgent.ts`): every 3 s, for Claude Code, Devin and Grok
  alike, on the clock of a worker (`src/lib/steadyInterval.ts`), because Chromium slows the timers of a hidden page to
  one call a minute. `server/localAgentRuns.ts` keeps two delays apart. A device holds its place for 30 s after a poll:
  a reloaded page is a new device, stops the CLI the page before it left at work, and has the waiting runs after that
  time. A run lives for 90 s after the last sign of its desktop, a poll or a tool call, whether it waits or is at work.
  Then it fails with `DESKTOP_AWAY_REASON`, which the browser translates (`src/lib/failureWords.ts`). A run goes to one
  device only, which gets it back at each poll. What Claude Code says of a failure goes through `cliFailure`
  (`server/cliFailure.ts`): one sentence, without keys, addresses and paths. A run that it stops at `--max-turns` has no
  text. The shell passes on the `subtype` of its last event (`run_result` in claude.rs), the page turns
  `error_max_turns` into `outOfTurns`, and the run settles `exhausted`, as on a connected account. The sentence is in
  `shared/outOfTurns.ts`, and the browser translates it too. A shell from before `subtype` still ends on "hit a snag".
  Tests: `localAgentRuns.test.ts`, `hiddenWindowPolls.test.ts`, `cliFailure.test.ts`, `outOfTurns.test.ts`.
- Local ACP agents (`shared/acpAgent.ts`, `server/acpAgentPreferences.ts`,
  `desktop/src-tauri/src/acp.rs`, `src/lib/acpAgent.ts`, `src/components/LocalAcpAgent.tsx`): the
  Devin CLI (`devin acp`) and the Grok CLI (`grok agent stdio`) run on the person's desktop as the
  connections `devin-local` and `grok-local`, next to the Claude Plan (`isLocalRunner`). The
  shell is a minimal ACP client (JSON-RPC 2.0 over stdio, no ACP crate: the official one is async
  and `!Send`, the shell's runners are blocking threads): `initialize` (the agent must report
  `mcpCapabilities.http`), `session/new` in an empty private directory with the run's
  `/local-agent/mcp/:id` server and Bearer token, one `session/prompt` (the system brief leads the
  text, ACP having no system prompt), `agent_message_chunk` updates streamed to the page as
  `acp-progress`, `session/cancel` on a stop with 10s to wind down, then the process group is
  killed. `session/request_permission` is granted once for one of the job's Doop tool names
  (`mcp__doop__x`, `doop/x` or bare, never an edit, delete, move or execute call), rejected
  otherwise; `fs/*` and `terminal/*` are refused (the client advertises neither). The binary is
  the allowlisted agent's name found in its installer's dirs, the login shell's PATH
  (`claude::login_shell_path`), the app's PATH and Homebrew; the page passes a model id
  (`valid_model`, the shape of `ACP_MODEL_ID`) and a Grok effort, nothing else. `acp_status` runs
  `--version`, `devin auth status` + `devin models` or `grok models` (cached 10 min, Refresh asks
  again), and the list goes to the server as Claude Code's does. The menu is that list and nothing
  else (`acpMenu`). Devin's CLI lists every model once per effort and per speed: `devinFamilies` folds
  the efforts, so the menu has one entry per model and speed, `main` on the model its heading is
  about, and `devinModelId` sends back the id the CLI gave that step. Its pairs of models on one task
  (Fusion) are most of its 1,700 lines: the shell sends 400 at most, the pairs last; a pair takes the
  effort of its first model. As a Devin id at an effort exists in the list alone, its work waits for
  the list: a Devin desktop is online from the poll after the server's first (`localAgentRuns.online`).
  Grok's effort is
  `--reasoning-effort`. Both follow [effort.md](effort.md). The relay
  is `localAgentRuns`, keyed by agent: jobs carry `agent` and `tools` (absent for the Plan, so old
  shells read Claude jobs unchanged), devices and the online check are per agent,
  `/api/local-agent/acp/:agent` (GET, PUT, `/poll`, `/stop`) beside the Plan's routes, results
  through the shared `/finish/:id`. Preferences in `acp_agent_preferences` (migration 0070, one
  row per person and agent). Usage comes from the prompt response's `usage` and a USD
  `usage_update` cost (`fromAcpUsage`); without them the run record keeps its time only. Known
  limits: Devin also loads the person's own MCP config, and its sessions open in its
  `accept-edits` mode (edits land in the empty run directory). Tests: the Rust tests in `acp.rs`
  (a fake agent in sh), `acpAgents.test.ts`, `acpAgentRow.test.tsx`, `acpAgentRunners.test.tsx`.
- Model menus (`server/modelCatalog.ts`, `catalogForAccount` in `server/agentRunners.ts`,
  `GET /api/model-account/models`): a connected account's menus are its provider's catalog, asked
  with the user's own key: its ids, its names, its order, and nothing it did not list. When it does
  not answer, the last list this process received is served with `live: false` and the reason; with
  none, the model in use alone. A new connection starts on the newest listed model of the line its
  default names (`startOnListed` in `server/modelAccounts.ts`: `gpt-5.6-terra` says Terra).
  `GET /api/agent-runners` serves the same list per enabled account (`listRunners`), so
  the composer's `ModelPicker`, the model duel's choices and Settings' dropdowns agree; the
  picker and Settings still fetch `?kind=` per account on open/mount for a fresh list and its
  error caption. Anthropic and OpenAI (`/v1/models`), Gemini (`/v1beta/models`) and ChatGPT
  subscriptions (the Codex backend's catalog, `CHATGPT_MODELS_URL`, asked with the account's
  token as Codex CLI `CHATGPT_CODEX_CLIENT_VERSION`; the call refreshes the token first) have
  loaders, each with a family filter for reasoning chat models with tools, images and a 16k
  output window, which leaves out the names that move (`…-latest`) too; a picked id only has to be
  shaped like the provider's, and the run is the final check.
- OpenRouter (`/models/user`, the list for that key), DeepSeek, Kimi and Kimi Code (`/models`) are
  asked beside their chat endpoint. They say what each model can do, so what takes no tools is left
  out and whether a model sees images and its efforts are theirs. `askForModels`
  (`server/modelAccounts.ts`) keeps these facts in the account's row (`model_accounts.custom`, as
  `{ known }`), where a run reads them, in the worker too (`withKnownModels` asks once for a
  connection that never had an answer). A pick must be in the list.
- OpenRouter lists hundreds of models. Left out: the names that move (`~…-latest`, its routers), a
  variant (`:free`…) beside its own model, and `:batch`. What the moving names point at says which
  models are current: the newest of each maker is `recommended`, and the menus open on those.
  Tests: `modelLists.test.ts`, `workerModelLists.test.ts`.
- DeepSeek and Kimi keys (`deepseek-key`, `kimi-key`) and the Kimi Code plan (`kimi-code`, a
  Kimi membership's key, sent with a `Diazo/<version>` User-Agent as Kimi Code's terms require)
  run on the Chat Completions transport (`server/chatCompletionsAgent.ts`) against fixed URLs
  (`DEEPSEEK_CHAT_URL`, `KIMI_CHAT_URL`, `KIMI_CODE_CHAT_URL`, an operator's override only). Both refuse a tool-calling conversation that drops an earlier turn's
  `reasoning_content`, so the transport keeps it as a `thinking` block in the run's history and
  sends it back where the config sets `echoReasoning`. Tests: the `reasoning_content` cases in
  `chatCompletionsAgent.test.ts`, `rosterRouting.test.ts`, `providerKeyAccounts.test.ts`.
- Custom providers (`shared/customProvider.ts`, `server/customProviders.ts`,
  `server/customProviderFetch.ts`, `src/components/CustomProviderForm.tsx`): any OpenAI Chat
  Completions or Anthropic Messages endpoint, added in Settings → Diazo Agent by name, API type, base
  URL, an optional key and the models it offers (each with "Sees images" and an optional max output
  tokens, which caps the turn's budget). One is a `model_accounts` row of kind `custom:<id>` (id
  minted by the server, at most 10 per person) with its description in `custom` (jsonb) and extra
  headers in `custom_headers` (sealed; migration 0051), so on/off, the default, the composer pick and
  disconnect are the ordinary account routes. `POST /api/custom-providers` adds, `PUT
/api/custom-providers/:kind` edits (a key or headers left out are kept, empty clears them);
  `/models` lists the endpoint's ids and `/test` runs one turn that must call a tool, both rationed per
  person and able to use an edited provider's stored secrets. Every request goes through
  `customProviderFetch`: https to public addresses only, DNS pinned per request, no redirects, 32 MB
  response cap; `DOOP_CUSTOM_PROVIDER_PRIVATE_HOSTS` admits private hosts and http for a self-hosted
  instance, `DOOP_CUSTOM_PROVIDERS=false` turns the feature off (existing ones read as disconnected).
  Advanced: extra headers (routing and framing headers refused), `max_tokens` vs
  `max_completion_tokens`, and echoing `reasoning_content`. Tests: `customProvider.test.ts`,
  `customProvidersHttp.test.ts`, `customProviderForm.test.tsx`.
- Effort, for every connection (`shared/effort.ts`, [effort.md](effort.md)): four notches mapped to
  each provider's levels per model, Medium when nobody chose. The run row records the notch the
  model really ran at. Tests: `effort.test.ts`.
- Model preferences (`server/agentPreferences.ts`, `shared/modelPreferences.ts`, table
  `agent_preferences`, migration 0088): a person's starred models, in order, and their last pick,
  read with the model menu in `GET /api/agent-runners`. Client: `src/lib/runnerPick.ts` holds them and
  saves each change in order (`src/lib/latestSave.ts`), putting back what the server has when a save
  fails; `doop:agent-runner` is only this browser's copy, shown until the server answers and sent up
  once when it has none. Tests: `agentPreferences.test.ts`, `runnerPickSync.test.ts`.
- The effort set in Settings on a user's OpenAI account (ChatGPT subscription or OpenAI key): the pick lives
  in `model_accounts.reasoning_effort` (`REASONING_EFFORTS` in `shared/modelMenu.ts`: low / medium /
  high / xhigh), set through `PATCH /api/model-account/:kind { effort }`, read by `effortFor` in
  `server/openaiAgent.ts` for every turn, with `DOOP_AGENT_OPENAI_EFFORT` as the default until a
  user picks. The status reports the resolved `effort` for the OpenAI kinds only, which is what
  shows the effort `StepSlider` in Settings. A `RunnerPick` may carry its own `effort` for one run, on
  any connection — the model menu's slider sets it — and `pickModel` honours it (`accountWithPick`);
  the localized names and blurbs for the dials live in `src/lib/effortLabels.ts`.
- Image descriptions (`.workflow/specs/image-descriptions.md`, `server/imageDescriptions.ts`,
  `shared/imageDescriptions.ts`): raster uploads emit `asset.stored` and get an asynchronous
  description. Billing resolves uploader → eligible canvas owner → server; Off on either
  person stops analysis, and a server-only uploader bypasses both accounts. The stable uploader
  ID is `assets.owner_id`; migration 0050 persists `describe_payer_id` and `describe_provider`
  before work so retries never change payer. Runtime errors do not trigger billing fallback.
  The in-memory queue defaults to two concurrent jobs, three attempts 30s apart, and 200
  attempts per canvas per UTC day (counter resets on restart). A 20s deadline bounds storage,
  resizing and model work. Deleted canvases are skipped. Startup recovers unfinished assets;
  migration 0050 excludes pre-feature history. Settings uses `image_description_prefs` and
  `GET`/`PUT /api/image-descriptions`. Agents read `images` on frame summaries and in resident
  kickoff; only standalone image layers are marked pasted references. Success broadcasts
  `asset:described` without changing frame HTML. Tests: `imageDescriptions.test.ts`,
  `describerModels.test.ts`, `imageDescriptionsMcp.test.ts`, `imageDescriptionsHttp.test.ts`,
  `imageDescriptionsCard.test.tsx`.
- Connections and the default (`server/agentDefaults.ts`, `server/modelAccounts.ts`): a person can
  connect every provider at once, one `model_accounts` row per user and kind (composite key and an
  `enabled` flag, migration 0046), plus the Claude Plan on their desktop (`local_agent_preferences`,
  whose `enabled` is the Plan's on/off). Settings → Diazo Agent (`ConnectionTable.tsx`) is grouped
  lists: "Connected" (provider tile, name with a Default or Off badge, a short line, then the model
  dropdown with the effort as a `StepSlider`, the on/off switch and a "…" menu: Make default,
  Replace key (a modal) or Claude Code settings (a modal: which CLI, a pinned model), Disconnect),
  "Add an agent" (every provider not connected, each with Connect; the one being connected shows
  its key field or sign-in under it) and "Image model" (`ImageModelCard.tsx`, a pickable list);
  `agent_defaults`
  stores the marked provider (`PUT /api/agent-runners/default`, connected and on only).
  `resolveDefault` passes over a mark on a connection that is gone or off, then falls back to the
  Plan while on, then the account
  connected first that is on. Account routes are per kind (`/api/model-account/:kind` takes
  `PATCH` and `DELETE`; `GET /api/model-account/models?kind=`) and every one answers with
  the whole view (`accountsView`: every account on or off, the default, the menus). The meter
  counts any connection that is on and names the default; image generation uses the enabled
  account matching the image provider (ChatGPT before an OpenAI key), server keys only for
  someone who connected none (switching every account off does not count). Tests: `anthropicAccount.test.ts` (end to end), `defaultRouting.test.ts`,
  `agentRunners.test.ts`, `chatgptProviderSwitch.test.tsx`, `localClaudeConnection.test.tsx`.
- Which connection runs a task (`shared/agentRunner.ts`, `server/agentRunners.ts`):
  `GET /api/agent-runners` lists every connection that is on, each with the models it lists
  (above), plus `default`. The `ModelPicker` of Ask and of Home offers each one and its
  models; the pick rides on the card as `runner` (a `RunnerPick`: provider, model, effort;
  `tasks.runner` JSON, migration 0045) and the send button's meter names it.
  Its menu is `ModelMenu` (`src/components/ModelMenu.tsx`, its lines in `ModelRows.tsx`): Favourites,
  the model in use always among them, then the connections ("Not running" when `online` is false),
  each opening its models beside the menu, or in its place on a phone and in a dialog. A mouse that
  rests on a connection opens it, as does →. A list leads with the newest model of each line
  (`src/lib/modelLines.ts`: "GPT-6.3 Astra" for Astra), eight at most, among the ones the connection
  puts first itself where it says so (`recommended`: Claude Code's current models, a Devin model
  rather than its other speeds), so a release takes the front without a list to edit; the pick is
  always there, the rest is under "More models (N)", and a custom provider's list, which its person
  wrote, folds nothing. More than 12
  models get a search field, which takes what is typed on any line; Enter takes its first match. The
  menu is placed by the whole field (`over`, a virtual anchor), so it never covers what is written,
  and the models keep their height while a search runs. ↑ ↓ go from line to line, ← → between a line's
  star and its name, Esc closes one level. What the menu holds under the lists is its `footer`: the
  picker puts the effort slider, Compare two models and Model settings there. Tests:
  `modelPickerRunners.test.tsx`, `modelLines.test.ts`, `modelMenuBrowser.test.ts`.
  The model duel (`server/duels.ts`, `DuelDialog.tsx`/`DuelCards.tsx`, `shared/duel.ts`) builds one
  `RunnerPick` per filled slot into one scoped card each. The dialog is the brief alone with three slot
  cards in its foot ("Model 1", "Model 2", "Model 3 (optional)") and one effort slider for all of
  them. A slot opens the same menu's panel (`ModelPanel`) under the slots, and adds Clear (or
  Delete/Backspace on the slot).
  The server runs every pick at one effort (`evenPicks` in `shared/duel.ts`: the request's, else the
  first a pick names, else Medium) and refuses the same model twice. The dialog says so under the
  slots and holds Start back (`duelRepeats`). Start needs two filled slots ("Start duel · 2
  models"). `duelGroups` groups the choices by connection, drops a `default` meta-entry (not a
  model to compare) and keeps a configured model the menu does not list. Entry labels use
  `knownModelName` ("Claude · Opus 5.5", "ChatGPT · GPT-6.1 Sol"), and the comparison card
  names each entry's effort. OpenAI names are written one way by `openaiModelName`
  (`shared/modelMenu.ts`) in every catalog. Tests: `duelDialog.test.tsx`, `duel.test.ts`,
  `claudeModels.test.ts`, `modelNames.test.ts`. `pickModel(payerId, pick)` honours it for that run when the named connection is on, a
  model the provider does not know runs on the connection's configured one, and anything else
  runs on the default. One resident run claims work that agrees on the pick (`actions.nextWork`,
  the `runner` filter on the take functions): comments and automations carry none and run on
  the default, feedback runs on what its task ran on (kept on the feedback, `feedback.runner`,
  migration 0047, so a trimmed task history cannot move it). Tests: `agentRunner.test.ts`,
  `runnerQueue.test.ts`, `modelPickerRunners.test.tsx`, the pick cases in
  `localAgentRouting.test.ts`.
- Orca dev tasks (`shared/devTasks.ts`, `server/devTasks.ts`,
  `desktop/src-tauri/src/orca.rs`, docs/orca.md): a `ready_for_dev` frame can be sent to an
  Orca worktree. `POST /api/frames/:id/dev-tasks` builds the brief (the frame's PNG export,
  the canvas's design tokens and code links), writes a
  `frame_dev_tasks` row (migration 0072; `frameIds`, the brief, the Orca `wt2:` identity —
  never a path) and hands a `dev_task` `RepoRequest` to the requester's desktop over the
  `/api/local-repo/poll` bridge, which only a device holding the canvas's repo grant may
  claim. The shell's typed commands (`orca_status`, `orca_resolve_repo`,
  `orca_launch_task` behind a native confirmation, `orca_poll`, `orca_activate` —
  `__DIAZO_ORCA__`) build one argv each, never a shell string and never `--surface` (the
  person's Chat | CLI setting decides); it reports through `/api/dev-tasks/:id/report`,
  polls `worktree ps` trimmed to the identities it launched (`orca-tasks.json`), and the
  coding agent pushes `update_dev_task` over MCP after reading its brief with
  `get_handoff`. Every change broadcasts `dev-task` to the room. Tests:
  `devTasks.test.ts`, `devTaskRoutes.test.ts`, the `orca::tests` unit tests.
- Pages over MCP (`server/mcp.ts`): `get_canvas` lists `pages` (id, name, `startFrameId`) and
  every frame's `pageId`, and narrows to one page with `page_id`; `create_canvas_page` adds an
  empty page at the end (`actions.createCanvasPage`, a server-minted id, `MAX_PAGES` enforced)
  and returns it for `create_frame`'s `pageId` (a canvas holds 100 pages, a design library 1,000:
  `maxPages` in `server/store.ts`; past 100 the Pages panel gets a filter and a windowed list); `set_canvas_pages` stays the whole-list call for
  rename, reorder and delete; `update_frame` moves a frame between pages (it keeps its x/y; an
  unknown `pageId` is refused with the canvas's page list). The guide's "Frames and HTML" section says when a page beats a
  frame. The resident agent has the same three tools under the same names; both surfaces run
  `server/pageTools.ts`, its kickoff lists the pages and each frame's page and position, and a
  run whose only work was arranging counts as delivered (`arrangeWrites`). Tests: the page cases
  in `mcp-tools.test.ts`, `residentPageTools.test.ts`.
- `ws` 8.18.0 - WebSocket server for realtime multiplayer (cursors, presence, frame edits,
  activity feed) over one room per canvas.
- Big canvases (`shared/frameHtml.ts`, `server/index.ts`, `src/lib/ws.ts`): a canvas opens on one
  page. The web client's `join` carries `deferHtml: true` plus the page it is on (a reconnect) or
  the `?page=` / `?frame=` its link names, and `init` answers with `pageId` and the HTML of that
  page's frames only; every other frame arrives with `html: ''` and `htmlDeferred: true` (a
  client that does not ask, such as the iOS app, still gets every frame whole). The client asks
  for the rest with `frames:load` (`pageId` and/or `frameIds`, at most `MAX_LOAD_FRAME_IDS`),
  answered by `frames:html` batches of about 1M characters, and `store.mergeFrameHtml` fills in
  the frames still deferred. `ws.ts` loads the open page's deferred frames whenever the canvas or
  the page changes, so everything off the stage may assume the open page is complete; what reads
  another page's HTML (the prototype player) calls `requestFrameHtml`. Live `frame:created` /
  `frame:updated` always carry their HTML, for any page. `GET /api/canvases/:id` stays whole
  unless `?pageId=` opens it on one page, and `GET /api/frames/:id` returns one frame with its
  HTML. The room socket negotiates `permessage-deflate` (1 KB threshold, no context takeover),
  and `/api` responses go through `compression` (gzip/brotli; the SSE stream asks for
  `no-transform`). Tests: `deferredHtml.test.ts`, `deferredHtmlRoom.test.ts`,
  `wsDeferredHtml.test.ts`.
- Custom fonts (`shared/fonts.ts`, `server/fonts.ts`, `server/fontFile.ts`): font libraries, one
  per workspace (used on its canvases) and one per person (used on their personal canvases),
  managed in Settings → Fonts and Workspace → Fonts (`FontLibrary.tsx`, strings in the `fonts`
  catalog) over `/api/fonts`
  (`?workspace=` for a workspace's, members only); `GET /api/canvases/:id/fonts` is a canvas's.
  Uploads are TTF/OTF/WOFF/WOFF2 up to 10 MB, one face per file; `fontFile.ts` reads format,
  family (name id 16, else 1), weight (a variable font's `wght` range) and style from the bytes,
  with no font library dependency (zlib for WOFF, brotli for WOFF2), every decompression bounded
  before it starts (1 MB per metadata table, 48 MB for a WOFF2 stream). Bytes are an ordinary `/a/`
  asset, so removing a font never breaks a frame that loads it; re-uploading a face replaces it
  (writes queue per library, so racing uploads of one face leave one row).
  A frame stays self-contained: `withFontFaces` adds the `@font-face` rules for the library
  families its CSS names to one `<style data-doop-fonts>` block in its own HTML (only adds, never
  removes). `actions.createFrame` / `updateFrame` / the final append chunk run it on every write,
  and `FrameView`'s save path runs it too, so a family picked from the Design panel's "Custom
  fonts" group renders at once. Every renderer that reads frame HTML (screenshots, PDF
  export, iOS) gets the font that way. Agents see the library as `fonts` plus a note in
  `get_canvas` and as a system block in the resident agent (`libraryBrief`): name the family,
  never load it from Google Fonts. MCP `upload_font` (`server/fontUpload.ts`, MCP only: a resident run has no
  file to send) adds a face through `addFont`: the library is `canvas_id`'s (its workspace's for members,
  else its owner's for the owner alone, the rule of `GET /api/canvases/:id/fonts`) or `workspace_id`'s
  (members); bytes by `source_url` (`fetchRemote`, the SSRF-pinned fetch, capped at 10 MB), base64, or
  `local_file` (an upload ticket carrying `font`, so `PUT /u/<token>` takes 10 MB and calls `addFont`,
  which checks the library again); the answer names family, weight, style and the CSS to write.
  Tests: `uploadFontHttp.test.ts`, `fonts.test.ts` (a real WOFF2 in `tests/fixtures/fonts`), `fontLibrary.test.ts`,
  `fontLibraryRace.test.ts`, `fontFrameWrites.test.ts` (faces on create, stream end and idle; an idle close sends viewers the
  healed document, so a cut-off script never runs).
- Design tokens (`shared/designTokens.ts`, spec `.workflow/specs/design-tokens.md`): a canvas's
  typed design values (Paper's eleven types: colour, opacity, radius, spacing, container,
  breakpoint, font family / weight / size, line height, letter spacing), each a CSS custom
  property frames use as `var(--name)`, with a value per theme (`canvas.tokenThemes`; a frame
  switches with `data-doop-theme="dark"` on its `<html>`). `withTokenBlock` writes the values a
  frame names into its own `<style data-doop-tokens>` block wherever `withFontFaces` runs, and a
  token change rewrites that block in every frame naming it as an annotation (sign-off stands, no
  version). Stored in `design_tokens` + `canvases.token_themes` (migration 0050); REST under
  `/api/canvases/:id/tokens`, `/token-themes` and `/styleguide.md` (tokens + guidelines as one
  markdown); MCP `get_tokens` (json / css / tailwind / markdown), `create_tokens`, `set_tokens`,
  `set_token_themes`, mirrored on the resident agent; the Tokens part of Assets, in the left column
  (`TokensPanel.tsx`) and token menus on the Design panel's colour, radius and font-size fields.
  Tests: `designTokens.test.ts`, `designTokenWrites.test.ts`, `designTokensHttp.test.ts`.
- Sliders (`shared/sliders.ts`, format in [sliders.md](sliders.md)): the few values a frame leaves to the hand, one
  `<style data-doop-slider>` each, in its own HTML and nowhere else. No DOM: the browser and the server share it, and
  parse5 reads the HTML as a browser does. `readSliders` gives the sliders and why any other was skipped; a frame
  without one costs one look for the attribute's name, and the last 16 answers are kept. `textFor` turns what one
  chooses into the text to write, `writeSlider` puts it in by source offset, with who left it and who set it, and
  `withoutSliderMarks` is the HTML that leaves Diazo: "Export HTML", "Copy HTML" of a frame or of an element, and the
  document inside an SVG (`frameSvg`, `renderLayerSvg`). `withTokenBlock` leaves out a token that has the
  variable of a slider, and a renamed token leaves that frame alone. An element that is copied or moved
  (`src/lib/styleCarry.ts`) takes the value, never the slider, and not even the value where the destination has this
  slider. How one is pulled, and the rows that do it, are the next two entries. Tests: `sliders.test.ts`, and a part of
  `designTokens`, `designTokenWrites`, `elementClipboard`, `styleCarry`, `frameClipboard`, `frameExport`, `frameRaster`,
  `layerExport`, `elementContextMenu`, `frameVersions`, `components`, `componentTools`, `findText`, `reuseNotes` and
  `elementPanelBrowser`.
- Pulling a slider (`src/lib/sliderEdits.ts`, the only door): `showSliders` shows values, `keepSliders` saves them for
  an account, `giveSlidersBack` lets go. Each takes a list, one gesture for one frame or for several. Call `showSliders`
  on the press too: it notes the value ⌘Z goes back to, and ends the step of another slider.
  - A value that shows is in an adopted sheet of the frame's runtime (`frameTuneRuntime.ts`), sent as `doop:tune` and
    never read by a save, a copy or a check (`slopSnapshotOf` waits). `useShownSliders` has them all. A frame that is
    pulled alone is live, even where the canvas would have a picture of it (`use-frame-lods.ts`).
  - `sliderSaves.ts` saves, one queue for each frame: wait while an agent draws (`streams`), then for the texts and
    styles of this page that are on their way (`useFrameSaves`), then a save on the condition of `expectedUpdatedAt`.
    A 409 brings the newer frame: the value is written in that one, and saved again three times at most. `drawnFrames`
    in the store says that a drawing passed by here, so the HTML of the page may be a mended part of it: the frame is
    read from the server first.
  - Two versions of a frame that differ by their sliders alone (`differBySlidersAlone`) are not rendered again:
    `FrameView` and `PrototypePlayer` send `doop:sliders`, which changes the `<style>` elements and tells the scripts. A frame where
    a text is edited gets them as well, and `withKeptSliders` puts them in that text's save.
  - A step of ⌘Z (`history.ts`, type `slider`) holds a value and who had set it for each frame, never an HTML.
  - The others see a pull (`slider:pull`, presence like a cursor, never saved). The door calls `myHand.ts`, which says the
    whole hand in one message: each value with the list of its frames, and `kept` once it is let go, until its save is over. Ten a
    second at most, one every two seconds while the hand is still, an empty one at the end. The server checks it
    (`shared/sliderPull.ts`: 500 frames of this canvas, texts of 200 characters), asks for `edit`, and passes it to
    every other socket with a name for the hand, the account and its name. It goes by socket because two tabs of one
    browser have one `clientId`. It ends the hand itself when the socket closes, changes canvas or loses the right.
    `otherHands.ts` keeps the hands, lets go of one after five silent seconds, and shows a value with `showOthers`, under
    one's own, where the slider takes it (`canBePulledTo`), in a frame that is drawn here. `handOn` gives a row its hand.
    A frame that somebody pulls alone is live while it is on the screen, within the budget. One of several that is a
    picture stays one (`framesAlone`), as on the screen of who pulls.
  - Tests of that: `sliderHands.test.ts`, `sliderPullRoom.test.ts`, `pullSeenBrowser.test.ts`, a part of `access.test.ts`.
  - Tests: `sliderHistory.test.ts`, `sliderLiveBrowser.test.ts` (over `fixtures/sliderApp.html`, the whole app with the
    door on `window`).
- The trial of the sliders (`server/sliderTrial.ts`): how far each number may go before something breaks. `trySliders`
  drives one page: `shared/sliderTrialCollect.ts` shows a value as the editor does, lets the page draw once, and runs the
  collectors of the checks with their trial argument. Two values are compared by `issueKey`, never by a count. What it
  finds is measured again at the start before it is kept, so a page that moves by itself has no limit.
  - `tryAndStore` runs one trial at a time for a frame, stops it when the HTML or the size changes, and keeps the result in
    `FrameChecks.sliders` (`SliderTrial`, `shared/sliderTrial.ts`), told in a second `frame:checks`. `POST
/api/frames/:id/checks` starts it after its answer when `sliders` is true, and `check_frame` waits ten seconds for it.
  - Its page has the priority `idle`: it opens when nobody waits, and is closed the moment somebody needs the slot. The
    trial goes on with another page.
  - A trial speaks of a frame (`speaksOf`) while the HTML without the values of its sliders, and the size, are the same.
    `withKnownTrial` keeps it when checks arrive without it, in the store of the server and in the one of the page.
    `triedFingerprint` leaves out what an agent asks, so a question that comes or goes stops no trial and asks for none.
  - In the page, `watchSliderTrial` (`src/lib/frameChecks.ts`) asks for the frame whose rows show, once for a document, and
    `breakSentence` writes the sentence.
  - Tests: `sliderTrial.test.ts`, and a part of `frameChecksRunner`, `frameChecksBrowser`, `frameChecksHttp`,
    `frameChecksUi`, `checkFrameTool` and `renderBrowser`.
- "Tune", the rows of the sliders (`src/components/tune/`), the first group of `Inspector` outside a phone's sheet:
  - `TuneGroup` reads the sliders of the frame. A row is keyed by its variable and subscribes to its own shown value, so
    one that is pulled is the only one to draw. `NumberRow` takes what it shows, never the frame. The line, the
    square, the tick and the name of another hand are apart in `SliderLine.tsx`. The text of a row is one's own shown
    value, else that of somebody else who pulls (`use-other-hand.ts`), else the one of the frame. The square on the thing
    (`FrameGrips`) and the row of several frames (`SharedTune`) read the same.
  - `SliderBreaks.tsx` is the red of a line and the sentence under it. `TuneGroup` asks for the trial, reads it when it
    speaks of the frame (`speaksOf`), and gives each row the values that hold and the sentences. A result that comes while
    a value is in a hand, on its row or on the canvas, waits until it is let go. `BreakSentence` reads `useSliderHand`: while
    the hand is on another slider, no sentence comes or goes.
  - `ColourRow`, `ChoiceRow`, `SwitchRow` and `WordRow` stand in `SliderRow`: the name, the square of who set it, the keys
    that never reach the canvas and the layer of a row that is off. A row takes its slider, its text (null when several
    frames do not agree), who set it and what to call. `use-options.ts` is the radio buttons of the first two. The width
    of the row decides where the options are, in CSS (`@container`, wrapping, options by pairs), so nothing is measured.
    `data-keeps-space` on a row keeps Space from the hand of the canvas, also after a click (`Stage.tsx`).
  - `use-number-pull.ts` is beside `useValueSlide`: the steps are the slider's, the row is the whole range, and a pull may
    start on the number or on the tick. `movedTo` and `typedText` (`shared/sliders.ts`) turn a hand and typed words into a text.
  - A held arrow goes through `keepSlidersSoon`, kept once 500ms after the last key. `keepSlidersNow` keeps it at once: on
    blur, when the row goes, before ⌘Z. A page that closes sends it with `keepalive` (`sendWaitingSliders`); a frame over
    60 KB, or several over it together, is too long for that, so the browser asks first (`holdPageForSliders`).
  - `src/lib/agentMoves.ts` notes, in this tab only, what an agent has just moved or added, from the `actor` of
    `frame:updated`. A drawing in pieces is compared once it is over with the frame from before it, and the rows stay
    those of before meanwhile. A note goes when the frame was picked alone and let go, or when the value changes.
  - Tests: `tuneGroup.test.tsx`, `tuneBrowser.test.ts` (two accounts and an agent), and a screen of `cutWordsRightBrowser`.
- One slider of several frames (`src/components/tune/SharedTune.tsx`), for the frames picked (`FramesPicked`) and for the
  open page (`PagePanel`):
  - `src/lib/sharedSliders.ts` has the sums, with no DOM: `sharedSliders` says what is shared, with which ends, step and
    options, and `sharedValue` what a row shows. The rows are those of one frame: `NumberRow` takes `mixed`, the
    others a text of null. It gives no `breaks` and asks for no trial.
  - `use-shared-sliders.ts` waits for the HTML of all the frames, so the group comes once and whole. `frameReadings.ts` reads
    one frame in each task of the browser, and each HTML once. While the hand holds a row, the rows stay as they were:
    a frame that is locked, deleted, drawn or loses the slider leaves the row, and the hand goes on with the others.
  - `keepSliders` with several frames leaves out those that one may not write any more and starts with those in view.
    `sliderSaves.ts` sends four saves at a time (`AT_ONCE`) and says the failures in one notice.
  - `showValues` marks a frame that is pulled alone, and `use-frame-lods.ts` makes only that one live: of several, a
    picture stays a picture, so a page of fifty keeps its budget of live frames.
  - Tests: `sharedSliders.test.ts`, `sharedTune.test.tsx`, `severalSlidersBrowser.test.ts`, a part of `sliderHistory`, and two
    screens of `cutWordsRightBrowser`.
- Asking for one more slider (`src/components/tune/TuneAsks.tsx`), in both groups:
  - `src/lib/askForSlider.ts` has the states, with no React and no store. A request keeps a step alone (written, sending,
    refused, sent). The rest is read again each time from its run: whose turn it is, a question, the end. A new state
    goes there, and its words in `sliderAskWords.ts`.
  - The slider that answers is the one that the run says it added: the event `sliders` ([runs.md](runs.md)), which
    `tellSliders` (`server/actions.ts`) writes where an agent's HTML is finished. Its name plays no part.
  - `src/lib/sliderAsks.ts` sends, once for each id (`putRequest`), and keeps: one entry of `parkedWords.ts` for each
    request, 24 on a canvas, 12 canvases, thirty days. `sliderAsksMet` forgets, once the room is in, a request whose run
    the server gives no more. `watchSliderAsks` follows them while the canvas is open, whatever is picked.
  - While a slider of the group is in the hand, no row comes (`use-still.ts`). `tunable.ts` says which frames take sliders.
  - Tests: `askForSlider.test.ts`, `tuneAsks.test.tsx`, `runSliders.test.ts` (the event, on a real server),
    `askSliderBrowser.test.ts`, and two screens of `cutWordsRightBrowser`.
- Pulling the thing itself (`src/components/grips/`), one element in `FrameView` while its own squares show (`gripsShown`):
  - `frameGripRuntime.ts`, in the frame, measures. `followGrips` (`frameBridge.ts`) asks for the things of some sliders:
    the frame looks at them once for each drawing of the browser and sends `doop:grips-moved` when one has moved by half
    a pixel or more, until it is told to stop. `tryGrip` asks where one can go: up to 30 values shown and measured before
    the browser paints, transitions off, then the value of now again. It saves nothing and sends nothing.
  - `gripPath.ts` has the sums, with no DOM: `valuesToTry`, `pathOf`, `valueNear` (the value for a place, the one nearest
    to now where a path meets itself), `placeFor` (the place for a value) and `staysWithin`.
  - `gripPull.ts` is one pull, from the press on. It has the steps and the keys of the row and the same door
    (`sliderEdits.ts`). `gripCatch.ts` says which square a pointer catches. The squares never take the pointer themselves:
    the stage hears the press first, so a right click and a double click go to what is under.
  - `FrameGrips` draws the squares in the layer of the pins, through the context `PinLayer` that `Stage` fills: a frame
    is under that layer whatever its `z-index`. `IN_PIN_LAYER` (`PinLayer.ts`) has the order there: a pin, a pin that is
    touched, the squares, an open pin. The path, the outline and the cyan square stay in the frame, under the pins.
  - `sliderHand.ts` holds what the row, the square and the line above the bar share: the slider in the hand, and whether
    a person ever changed one in this browser (`doop:slider-pulled`), which `sliderEdits.ts` alone says, for every kind. `playing.ts` says when a prototype or a film plays.
  - Tests: `gripPath.test.ts`, `sliderGripBrowser.test.ts` (over the frame of `gripRig.ts`), and with the pins, the pen,
    ⌘Z and Esc `markOnTheShellBrowser.test.ts`.
- A value set by hand, and what an agent asks about it:
  - `server/sliderGuard.ts` is pure: `guardSliders` takes what an agent wrote, the last finished drawing and the frame as it
    is now, and gives the HTML to keep with what was held back. `guarded` in `server/actions.ts` is the one door to it, for
    a new frame, an update, a piece of a drawing, one that was cut, and an older version. A new way to write a frame
    goes through there: `sliderGuard.test.ts` lists every call that writes and fails on one it does not know.
  - `server/sliderAnswers.ts` carries what was held back to the answer of the tool (`withHeldNotes`, around each tool of
    MCP and of the resident agent), and remembers the last answers for whoever comes second.
  - `POST /api/frames/:id/sliders/answer` takes the variable, the time of the question and "move" or "keep". It writes in
    the HTML the server has. 409 says why not, with the first answer and the frame.
  - The question is in the HTML (`SliderAsk`). A write that changes only questions is `quiet` in `store.updateFrame`: no
    version, no approval, no webhook, and `updatedBy` stays. A person's save never changes a question, but for the
    variables in `givenBack`, which ⌘Z sends.
  - In the app: `src/lib/sliderQuestions.ts` (who is asked, the answer), `SliderQuestion.tsx` under a row, `SliderWish` on
    its line, `GripWish.tsx` on the canvas. A step of ⌘Z holds `rest` beside the value: what the agent left and asked.
    `NumberRow` gets the cyan square as `wish`, which `SharedTune` never gives. The two buttons read `useOtherHand`.
  - Tests: `sliderGuard.test.ts`, `sliderQuestionBrowser.test.ts` (two accounts and an agent), and a part of
    `tuneGroup`, `sliderHistory` and `cutWordsRightBrowser`.
- The black line above the bar is one at a time: `barLine()` (`src/lib/barLine.ts`) alone says which goes first. The tool
  in hand, Mark too, the guide one drags (`GuideLine`, from `useGuideDrag`), the pull, the slider one asks for, the sliders one could pull, then what a commenter may do. A new line takes its place there, and in
  `STANDS_ABOVE` of `use-notice-lift.ts`.
- Sliders and components (`server/componentSliders.ts`): the stylesheet of a component made beside a slider holds the
  slider's value in a rule of its own, `:where(:root [data-doop-instance="…"])`, one for each variable.
  `cssInFrame` leaves that rule out in a frame that has the slider, so nothing hides it, and a token of the same name never
  counts on an instance elsewhere. A `style()` query asks the parent of an element, and nothing above an instance holds
  the value, so `cssInFrame` answers such a query itself in a frame without the slider. `cssOfMain` compares a main with its component as if each slider had the value that
  is held, so a pull is no revision and `propagateComponents` is not called. `rawCss` holds the value on `:where(:root)`,
  under any slider, and `besideSliders` puts it there when a new `css` sets it on `:root`. Tests: `components`.
- Sliders and agents: `SLIDERS` (`server/guide.ts`) is the one part that the guide and every role of Diazo's agent share.
  `signSliders` (`server/actions.ts`) writes who left a value, at the four writes an agent can make: a new frame, a whole
  or a small edit, a piece of a stream, and a stream that expires. It compares with `StreamState.finished`, the last finished
  HTML, so a drawing in pieces does not lose who had set a value. A copy, a restore, the spread of a component and a
  person's write go past it. `sliderNotes` (`server/sliderNotes.ts`) is the note after a whole-frame write, and
  `sliderReading.ts` the words of `get_frame` and of the request of Diazo's agent, where they are quoted as data. Tests:
  `sliderGuidance.test.ts`, `sliderStamps.test.ts`, `sliderReading.test.ts`, and a part of `reuseNotes`, `mcp-tools`,
  `frameToCode` and `chatActions`.
- Hosted fonts (`shared/webFonts.ts`): the Design panel's font menu offers the "Fonts" group, a
  curated roster of open families on Google Fonts (`WEB_FONTS`, each with its css2 axes), plus
  two "Device fonts" (system UI, system monospace) labelled as varying by viewer; the OS stacks
  (Georgia, Verdana, Trebuchet, Helvetica, Arial, Times, Courier) were dropped from the menu since
  the server's renderer has none of them and exports disagreed with the editor. Naming a roster
  family in CSS is all it takes: `withWebFontLinks` adds one `<link rel="stylesheet"
data-doop-webfonts>` for the roster families the frame names and does not load itself (a
  library family of the same name wins, and leaves the link when uploaded later), run wherever
  `withFontFaces` runs (`actions` on every write, `FrameView`'s save path). The screenshot and
  PDF renderers already admit the two Google Fonts origins. Agents get the roster as `webFonts`
  plus a note in `get_canvas` and in the resident agent's `# Fonts` block (`webFontsBrief`).
  Self-hosted instances without outbound internet render roster fonts as their generic in
  exports. Tests: `webFonts.test.ts`, the hosted case in `fontFrameWrites.test.ts`, the font pick in
  `elementPanelBrowser.test.ts`.
- Fonts from this computer (`src/lib/localFonts.ts`, `desktop/src-tauri/src/fonts.rs`): in the
  desktop shell the font library card has "Add from this computer" (shells advertise it with
  `__DOOP_LOCAL_FONTS__`). `fonts_choose_local` opens the native file panel in the platform's
  fonts folder (the person's own first) and remembers the picks; `fonts_read_local` hands the
  page one picked file's bytes once, by that path and no other, and the page uploads it through
  the ordinary `POST /api/fonts`, so a local font becomes a library font rather than a
  device-only reference. Collections (`.ttc`, `.dfont`) and files over 10 MB are left out by
  name. A confirm dialog before the upload says the fonts are shared with the library and that
  OS fonts are often licensed for one person; Doop checks no licences (Figma's posture for shared
  fonts). Tests: the Rust unit tests in `fonts.rs`, `localFonts.test.ts`.
- Profile photos (`shared/avatar.ts`, `server/avatars.ts`): Settings → Your account → Photo uploads a
  PNG/JPG/WebP/GIF under 2 MB as raw bytes to `POST /api/me/avatar`, which stores it as an ordinary
  immutable `/a/` asset and points better-auth's `user.image` at it; `DELETE /api/me/avatar` puts the
  initials back. `avatarUrl` is the one rule for what a face may load: only such `/a/` uploads, never
  a social provider's picture or a URL set through the raw update-user call, so no account can make
  every viewer fetch an address it chose. The `Avatar` primitive takes `image` (a photo that fails to
  load falls back to the initials, and an agent has no photo); it rides `Presence` (set at `join`, re-announced to the person's
  rooms on a change), `/api/me`, the session, canvas `people`, the share list and workspace members.
  Tests: `avatar.test.ts`, `avatarFace.test.tsx`.
- Outside a canvas room, `GET /api/me/events` (`server/userEvents.ts`, Server-Sent Events, one
  stream per tab) pings a user's open pages with `{ type: 'canvases' }` when a canvas or workspace
  membership adds or removes them (the workspace pings come from `addMember`, `removeMember`,
  `acceptInvite` and `deleteWorkspace` themselves). Home (`src/hooks/use-user-events.ts`) refetches
  on each ping and every time the stream opens, dropping a response older than one already shown.
  Inviting someone to a canvas also emails them once (`server/canvasShares.ts`, SMTP only). Tests:
  `canvasShares.test.ts`, `userEventsHttp.test.ts`.
- Frame image export (`src/lib/frameRaster.ts`, `src/lib/frameExport.ts`): the PNG / JPG download
  and Copy as PNG are drawn by the browser showing the frame, not by the server's Chromium. The
  runtime answers `doop:snapshot` with its live document (`exportSnapshot`: what an HTML copy
  loses is captured first, every `<canvas>` as its pixels, each `<img>` at the source the
  browser picked, a `blob:` image as its bytes, every stylesheet as the CSSOM holds it, adopted
  sheets included; `html: null` when a canvas is tainted, and the export goes to the server; `snapshotFrame` in
  `frameBridge.ts`, the store's HTML only when the frame is not mounted: a mounted frame that
  does not answer within its 15s is unreadable, and the server renders), `inlineDocument` turns it
  into one SVG sized to the frame, every image, stylesheet (both `@import` forms, cycles cut)
  and font fetched and inlined as a data: URL (an SVG drawn as an image loads nothing itself;
  scripts and `srcset` are dropped, a link's `media` kept; a nested document (iframe, object, embed) sends
  the frame to the server, since it would be a hole in the picture),
  and the SVG is drawn onto a canvas at 2x from a data: URL (a blob: URL taints the canvas in
  Chromium) and encoded. A resource the browser cannot fetch (an image host without CORS)
  rejects the whole render and the export falls back to `/i/<id>.<ext>` as before, so what the
  person sees on the canvas is never the export's blocker. An element inside a frame exports
  too (the element menu's Export… dialog and Copy as PNG, `downloadElementExport` /
  `copyElementPng`): the frame is rendered whole and cut to the element's live box
  (`doop:inspect` rect, `clipToFrame`, the raster's `clip` option), so every style it inherits
  and whatever paints behind it stay in the picture; a server render is cropped here the same
  way (`cropRaster`), and a frame off screen says so. The element panel's Design tab ends with the
  same Export section (`LayerExportSection.tsx`: the shared scale and format, "Export <layer>",
  Copy as PNG). Agents export a layer with `export_layer` (MCP and the resident,
  `server/layerExport.ts`), named by `element_id` (its `data-doop-id`) or a CSS `selector`: PNG and
  JPG are `/i/<frameId>.<png|jpg>?scale=&element=` (or `&selector=`), the frame rendered whole and
  screenshotted to the first match's box clipped to the frame (`layer` in `renderFrame`, with its
  own pixel budget so a layer low on a tall frame still renders); SVG is `/i/<frameId>.svg?element=`,
  the rendered document serialized into a `foreignObject` and cropped by `viewBox`
  (`renderLayerSvg`). A missing, invalid or empty match is a 404; `/i/<id>.svg` without a layer is
  a 404 too. Tests: `layerExport.test.ts`, `layerExportHttp.test.ts`,
  `layerExportSection.test.tsx`. Tests: `frameRaster.test.ts`,
  `frameRasterBrowser.test.ts` (pixels in Chromium, the live runtime included),
  `frameExport.test.ts`. Scale and format (`shared/exportScale.ts`, `src/lib/exportSettings.ts`,
  `ExportOptions.tsx`): the "Export image…" row of the Inspector's "…" menu and the Export… dialog (frames, and elements
  from their menu) pick 0.5x / 1x / 2x / 3x / 4x or a typed multiplier (0.1-4, two decimals) and
  PNG / JPG / SVG, remembered per browser under `doop:export-settings` (2x PNG by default) and
  named `Name@2x.png` as Figma does. Up to 2x a scale is honoured as before; above it,
  `fitExportScale` brings a huge frame down to 16,384 px a side and 64 MP, the same limit
  for the browser render, `/i/<id>.png?scale=` (any parsed scale, 1x when unreadable) and MCP
  `export_frame`'s `scale`, and the toast says so. SVG is `frameSvg`: the inlined document
  `inlineDocument` already builds, cropped by `viewBox` for an element, on white, settled for
  a file opened as a page, where the viewer's window would be the viewport (`standalone`,
  `FrameViewport`): viewport units become the frame's px, `@media` rules and `<style media>` are
  kept or dropped by a hidden iframe of the frame's size, imported sheets included, and inline
  handlers and `javascript:` URLs are stripped; HTML in a
  `foreignObject`, so it opens in browsers but is not editable vector art, and it has no server
  fallback. Tests: `exportScale.test.ts`, the scale and SVG cases in `frameExport.test.ts`,
  `frameRasterBrowser.test.ts` (the SVG opened as a page in a wide window), `exportOptions.test.tsx`
  and `mcpPdfExport.test.ts`.
- Server-side renderer (`server/renderBrowser.ts`, used by `server/screenshot.ts`): every headless
  Chromium page (frame images, MCP screenshots, the resident's checks, PDF
  exports, website imports) goes through one gate of `RENDER_CONCURRENCY` pages (default 4;
  background work gets at most `RENDER_BACKGROUND_CONCURRENCY`, default 2 and always one below
  the total, a waiting agent goes before a waiting thumbnail), a bounded
  queue that refuses with `RendererBusyError` (HTTP 503 + Retry-After) and a lease that closes a
  page held past 120s. A browser that cannot open a page within 15s is killed with its process
  group and the open retried once on a fresh launch; a render that fails like a browser failure
  runs a health probe outside the gate and is retried once if the probe kills the browser; a
  browser is recycled after 500 pages or an hour. DevTools commands time out at 60s, not 180s.
  Screenshots are capped at 50M device px (`server/renderLimits.ts`; MCP says when it cropped).
  A capture waits 120ms after load for late layout; a stored preview (`server/thumbs.ts`) goes as
  soon as its page is painted and still, and keeps the 120ms when its source has a script, an event
  handler, an embedded page, a template, an SVG or GIF image or an SVG animation, or when a CSS animation runs
  (`tests/previewSettle.test.ts`).
  `GET /healthz/renderer` reports the counters (`kills`, `lastOpenedAt`, `failedOpensInARow`,
  queue depth) for an uptime check. Context: the 2026-11-05 wedge, where one browser stopped
  making pages for two hours. Tests: `renderBrowser.test.ts`.
  `REMOTE_BROWSER_URL` (+ `REMOTE_BROWSER_TOKEN`, sent as a Bearer header) swaps the local launch
  for `puppeteer.connect` to a remote Chrome over CDP: Cloudflare Browser Run
  (`wss://api.cloudflare.com/client/v4/accounts/<id>/browser-run/devtools/browser`), browserless
  or a renderer service; everything past the connect is unchanged, so switching provider is an env
  change. A remote browser is closed 30s after its last page (`idleCloseMs`; providers bill open
  sessions), and one whose close stalls is disconnected, having no process to kill. Assets load
  from `BETTER_AUTH_URL`, which the remote browser must reach. `REMOTE_BROWSER_ISOLATED` declares the
  browser cannot reach our private network (a hosted provider): it then fetches public URLs itself
  instead of through `guardPublicPageRequests`' DNS-pinned proxy; never set it for a self-hosted
  renderer.
- `pdf-lib` 1.17.1 - joins the vector PDF export (`server/pdfExport.ts`): headless Chrome prints
  each frame onto a page of its own size (inside an iframe of the frame's size, as the canvas shows
  it, so content taller than the frame is clipped rather than paginated: bare, Chrome moved a block
  straddling the edge whole onto a dropped second sheet), pages in the order the frames are listed (a whole page
  in canvas reading order, `shared/frameOrder.ts`; the Export checklist sends its displayed
  order); render limits in `shared/pdfLimits.ts`, which also sizes the browser's download
  timeout; served by `GET /api/canvases/:id/export.pdf` and MCP `export_frame`.

## 3. Data and Persistence

- PostgreSQL 16 (`postgres:16-alpine` in `docker-compose.yml`) - primary database.
- drizzle-orm 0.45.2 + drizzle-kit - schema in `server/db/schema.ts` and
  `server/db/auth-schema.ts`; migrations generated via `npx drizzle-kit generate` into
  `server/db/migrations`, applied at boot by `server/db/index.ts` (never by drizzle-kit itself).
- `@electric-sql/pglite` 0.5.4 - embedded Postgres so `bun run dev` works with zero external
  services.
- `pg` 8.22.0 - Postgres driver for the real-database path.
- Frame HTML in memory (`server/store.ts`, `server/frameHtml.ts`): the store keeps every canvas
  and frame, but frame HTML (most of the data) loads per canvas. Boot reads `frames` without `html`;
  `store.load(canvasId)` reads one canvas's (concurrent calls share the read) and `evictIdle` drops
  it after `CANVAS_IDLE_MS` (10 min) unused, never while a room, an MCP agent's presence, a stream,
  a `store.hold` or an unsaved frame is on it (`persist.frameWritePending`: dirty from a save until
  a write at that state succeeds, so a debounce, a write in flight and a failed write all count; the
  sweep retries a failed one). Entry points load and hold for their length, and the rest stays
  synchronous: the REST middleware for `/api/canvases/:id`, `/api/frames/:id` and
  `/api/comments/:id` (behind the session gate, held until the response closes), the room `join`,
  every MCP tool naming `canvas_id`, `frame_id` or `frame_ids` (`server/toolLoads.ts` wraps
  `registerTool`), resident sweeps and automation pulls, ingest, the local and Gemini agent
  endpoints. `/i/` renders
  read the one frame's HTML (`store.renderableFrame`) instead of loading its canvas. Reading an
  unloaded frame's `html` throws `FrameHtmlNotLoadedError` and starts loading that canvas, so a
  missed entry point fails loudly rather than seeing an empty design; assigning it always works. The
  boot asset-ref reconcile pages through Postgres. Context: by 2026-11-09 frame HTML was 6.4 GB on
  disk and ~11.7 GB of V8 heap (60% of frames hold a non-Latin-1 character, which makes V8 store
  the whole string at two bytes a character), against a 12 GB heap cap. Tests:
  `lazyFrameHtml.test.ts`, `lazyFrameHtmlHttp.test.ts` (a restart, then REST, the room, MCP and an
  idle drop).
- Runs (`shared/runs.ts`, `server/runs.ts`, `server/runLifecycle.ts`, `server/runTrace.ts`):
  each request to the built-in agent is a `runs` row with an ordered `run_events` list (migration
  0086), kept in memory for open and recent runs and written per run in order. The room carries
  `run` and `run:event`; `GET /api/runs/:id?after=` pages events by seq. Tests: `runs.test.ts`,
  `residentRuns.test.ts`, `runRoutes.test.ts`, `runsMigration.test.ts`. Architecture note:
  [runs.md](runs.md).
- The line over a frame (`FrameTitle`): its name, then what is said of it, then the shape of its status
  (`FrameStatusMark`, `StatusShape`) or the tag of the agent that draws it. `src/lib/titleFit.ts` holds the
  order in which things leave when the frame is small on the screen, and `useTitleFit` measures the line once per
  content, so a zoom is arithmetic and reads no layout. Its `hasTitleLine()` says which frames have no line, under
  8%. Tests: `titleFit.test.ts`, `statusShape.test.tsx`,
  `frameTitleBrowser.test.ts`.
- A frame's run label (`src/lib/frameRuns.ts`, `RunLabel`): the notes of every frame are worked
  out once per change of the runs, `pendingFrames`, presences or streams, and a frame draws again
  only when its own note changes. The sketch of a frame being drawn sits in an
  element of its own over it (`FrameDraft`), its line and squares are those of who holds it (`HolderMarks`), and the placeholder of an agent with no frame yet
  has marks of its own (`GhostFrames`): a dashed line, no squares, still blocks. The sketch's jellyfish are the `sketch` variant of
  `AsciiJellyfish`: a field of 360 px or so scaled with its frame, whose bitmap follows the zoom by
  powers of two, and one of them moves at a time. Tests: `frameRuns.test.ts`,
  `frameRunLabelBrowser.test.ts` (the real server), `frameRunLabelZoomBrowser.test.ts` (every width,
  and 300 frames), `frameDraftBrowser.test.ts` (the look, zoom by zoom), `ghostFrames.test.tsx` (the placeholder).
- Asks (`shared/askContext.ts`, `server/askContext.ts`, `server/askImages.ts`,
  `server/designWork.ts`, `server/runSteps.ts`, migration 0090: `chat_messages.context` and
  `design`, `runs.thread_id` and `progress`): an ask carries what the person pointed at, and
  `start_design` hands its run from the chat turn (`runChat`) to the design loop (`runAgent`), which
  works on cards and asks alike through `DesignJob`. Tests: `askContext.test.ts`,
  `askContextHttp.test.ts`, `askContextMigration.test.ts`, `askDesignHttp.test.ts`,
  `askDesignStagesHttp.test.ts`, `chatActions.test.ts`; `tests/stubModel.ts` plays the model over
  HTTP, as a person's own provider or as the server's tier.
- Ask on the client (`src/components/ask/`, in the tab Agent of the right column, `RightColumn.tsx`, or in a
  phone's sheet). `src/lib/askOpen.ts` is the one truth for "the agent is in view" and the one way to open it;
  `rightTab.ts` names the tabs and the one a canvas opens on, which no browser keeps, and `keepAskKeys.ts` says what the keys do there.
  `src/lib/askThreads.ts` cuts the chat log into threads, `askRun.ts` a run's events into steps, words
  and time, `askMenu.ts` finds the `@` or the `/` being typed and `askText.ts` reads the agent's words
  (never as HTML); all four are pure. `askField.ts` holds what the next ask carries and sends it.
  `askRequest.ts` puts one request on the server, for that field and for the line below.
  `use-stick-to-end.ts` follows the end of a thread, `use-keep-focus.ts` gives the keyboard back to the
  field when the control it was on goes away. Tests: one file for each of these in `tests/`,
  `askField.test.tsx`, `askPanel.test.tsx`, and `askPanelBrowser.test.ts` on the real server and a stub
  model (the keyboard alone, two people, a guest), `agentTabBrowser.test.ts` (the tab, each way to it, the
  keys, what it keeps) and `agentTabRolesBrowser.test.ts` (who has it).
- The line beside what is picked (`src/components/ask/AskBeside.tsx`, an editor's on a computer). `askBeside.ts` holds
  the line, the words of each thing and the requests on their way. Its state is its own, and it changes its names and
  pictures with the same pure functions as `askField.ts` (`askExtras.ts`). `askEntries.tsx` has the rows of the two lists
  for both, and `AskPlus.tsx` is the "+" of both. `AskPast.tsx` is the view of Agent that lists the past conversations;
  `showPast()` and `openAskView()` (`askOpen.ts`) open it. `besideDrafts.ts` keeps the words in the browser: 24 things on a
  canvas and 12 canvases, the ones touched longest ago leave first, and none after thirty days. It is a shelf of
  `parkedWords.ts`, as `composerDrafts.ts` is, which holds them for one account and empties both when it signs out.
  `askThing.ts` says what it is about and finds it again in a later save, by its `data-doop-id`, else by its markup;
  `besidePlace.ts` says where it and its list stand. Both are pure. The id of an element is asked for at the first letter; that
  save goes to the room with `annotation: true`, so no screen shows it as an edit. Tests: one file for each,
  `slashKeys.test.ts` (`/` on eight kinds of keyboard), `askBesideBrowser.test.ts` and `askPlusBrowser.test.ts`. Once the server has a request,
  `showAskedBeside()` in `askField.ts` puts its conversation in Agent, unless its field holds something.
- Questions, plans and review (`server/runAnswers.ts`, `server/runFrames.ts`, `server/runReview.ts`,
  migration 0089: `run_frames`, `runs.outcome`): a run waits in `needs_input` for an answer and in
  `needs_review` for a decision on each frame it wrote. A write names its execution
  (`actor.runId`), and the first one to a frame files the state a revert puts back. Client:
  `src/hooks/use-run-review.ts`, `RunQuestion`, `RunFrames`. Tests:
  `runPipeline.test.ts` (the whole path on a real server and a stub model, a SIGKILL included),
  `runAnswersHttp.test.ts`, `runCardQuestionHttp.test.ts`, `runReview.test.ts`,
  `runReviewHttp.test.ts`, `runReviewMigration.test.ts`, `runWaiting.test.tsx`,
  `runReviewBrowser.test.ts`.
- The runs list (`server/runList.ts`, `GET /api/canvases/:id/run-list`): filters, counts, totals and
  key-cut pages; a run's cost reaches editors only (`server/runCost.ts`). Client:
  `src/lib/runList.ts` (one list per canvas), `runsView.ts` (the filters, the scroll and the open run,
  kept while the agent is not in view), `runStory.ts` and `runLines.ts` (a run's events, then its lines),
  `runWords.ts` (what a row and a run's page both say). Rows have a fixed height and use
  `content-visibility`, so a thousand scroll without a virtual list. Tests: `runList.test.ts` and
  `runListHttp.test.ts` (the server's), `runListView.test.ts`, `runLines.test.ts`,
  `askRuns.test.tsx`, `runWaiting.test.tsx`.
- Who takes a card (`shared/cardRoute.ts`, `server/cardRouting.ts`, `tasks.route` and `runs.route`,
  migration 0088): anyone, or an outside agent the resident leaves it to. Tests:
  `cardRoute.test.ts`, `runListHttp.test.ts`.
- Run queue (`server/runQueue.ts`, `server/runner.ts`, `server/residentRunner.ts`,
  `server/runResume.ts`): migration 0087 adds `runs.lease_until`, `lease_owner` and `claimed_by`
  and the `runs_queue_idx` index. One runner per process leases the runs it executes with a
  compare-and-set `UPDATE` (the oldest queued run first, `FOR UPDATE SKIP LOCKED`), renews them
  every 15 s for 60 s (`DOOP_RUNNER_LEASE_MS`) and frees them when the run leaves `running`. It caps executions
  (`DOOP_RUNNER_CONCURRENCY`, default 2), ends a run past `DOOP_RUN_TIMEOUT_MS` (default 20 min)
  `failed`, and on `SIGTERM` stops claiming, waits `DOOP_RUNNER_GRACE_MS` (default 25 s), then ends
  its leases. A run whose lease ran out goes back to `queued` with `attempt + 1` and a note from
  the previous attempt's events, up to `DOOP_RUN_MAX_RESUMES` (default 2), then `failed`; this
  replaced failing running runs at boot. Outside-agent card claims live on `claimed_by` and
  survive a restart. `DOOP_AGENT_RUNNER=inline` (default) runs the resident in the web process;
  `separate` runs the model loop in `bun run worker` processes (next line). `/healthz` reports the
  runner. Tests: `runQueue.test.ts`, `runQueueMigration.test.ts`, `runBridge.test.ts`,
  `residentResume.test.ts`, `externalClaims.test.ts`, `externalClaimsHttp.test.ts`.
- Agent workers (`server/worker.ts`, `server/agentWorker.ts`, `server/jobClient.ts`): with
  `DOOP_AGENT_RUNNER=separate`, a worker claims runs with SQL and works them with the loop inline
  mode uses (`server/agentLoop.ts`). It reaches the web process at `DOOP_WEB_URL` on
  `/agent-jobs/<id>/…` (`server/jobHost.ts`; bodies in `server/jobContract.ts`, tools over MCP in
  `server/runMcp.ts`). `agent_jobs` (migration 0091) keeps the hash of each run's access, the
  state of its session and its last answer, so a restarted web process goes on with the run and a
  tool call sent again is not made twice. A worker hears 200 once everything is stored:
  `server/db/writeLog.ts` keeps what the database refused for a run, in order, and writes it again
  (`server/db/failure.ts` tells a refusal that may pass from one that never will, `server/storable.ts`
  makes text and JSON safe for Postgres). `server/runBridge.ts` and `server/workerLink.ts` tell the
  workers of new work and of a Stop over Postgres `LISTEN`/`NOTIFY`. The contract is in
  [runs.md, Modes](runs.md#modes). Tests, on real processes and one shared database
  (`workerRig.ts`, `handWorker.ts`, `pgliteServer.ts`): `worker.test.ts`, `workerRestarts.test.ts`,
  `workerRefused.test.ts`, `reviewQueue.test.ts`, `agentJobs.test.ts`, `agentJobWrites.test.ts`.
  In one process: `agentLoop.test.ts`, `jobHost.test.ts`, `jobClient.test.ts`, `writeLog.test.ts`,
  `storable.test.ts`. `DOOP_TEST_RUNNER=separate` runs the other HTTP tests on
  that mode, but for those that write the embedded database or batch several cards in one run.
- Automations (`shared/automations.ts`, `server/automations.ts`) support schedules and
  approval triggers scoped to one canvas. An approval trigger fires on the approved status
  category only (`approvalCategory` in `shared/frameStatuses.ts`), so a move to done does not
  start a run. The five-second worker groups up to ten signed-off frames per run. `automation_approvals` retains dispatch receipts independently of the
  pruned run log. Run state stores the approved source identities, frozen steps, current
  step, task ID, summaries and result links; database leases serialize execution. Agent tasks
  and their wait points commit together. The next step waits for completion, checks source
  approvals and access again, and stops on failure or after one hour. Interrupted external
  calls require a destination check rather than automatic replay. Integration-owned action
  hooks create Linear issues or send Slack messages using the workflow owner's connection.
  Approval presets create draft sizes, translations and companion assets on the watched canvas.
  The worker queues independent workflows with concurrency four and keeps discovering work
  while integrations await I/O. Receipt lookup is batched. Later agent briefs include earlier
  draft-result links and completion summaries, so localization can build on generated sizes.
  The editor page holds its unsaved work with `holdPage` (`src/lib/navigate.ts`): `navigate`, the
  back and forward buttons and the desktop tabs then ask before they leave. So does the desktop
  app: the page tells it that it holds something (`src/lib/desktopHold.ts`, `page_hold.rs`), and
  quitting, closing the window and restarting into an update come back to the page as a question. A
  page that does not answer within five seconds no longer holds the app. The answer of a save is
  merged into the draft (`keepDraft`): what was changed since it was sent stays. The hours of a
  schedule and of its next run are written on the clock of `schedule.tz`, whose name shows when the
  reader is not in it (`otherZone`); a run that is over is on the reader's clock. Tests:
  `automationLeave.test.tsx`, `automationLeaveBrowser.test.ts`, `automationClock.test.tsx`,
  `automationClockBrowser.test.ts`.

## 4. Canvas Drawing

- Canvas zoom: the camera runs from 2% to 1600%, and from 8% at 900px and under. `zoomLimits()` in
  `src/lib/zoomLimits.ts` says so to the wheel, a pinch, the keys, the menu, a fit, a link and following: a phone that
  follows somebody at 3% stops at 8%. A window that crosses 900px moves nothing: the next zoom takes the floor it has then.
  `Stage.tsx` lays the `.world` out at CSS zoom k, the settled camera zoom clamped
  to 1-16, and its transform carries only the camera's movement since (`scale(zoom / k)`).
  Chromium passes k into each frame iframe (and the drag preview) as pixel density, so frame
  documents keep design-px viewports and rasterize at k×, out of process too (a transform on
  the iframe only stretched a 1× raster there); k is the whole number at or above the zoom,
  since the iframe box snaps to whole pixels and only a whole k keeps every design size exact.
  Elsewhere (`FRAME_DOCUMENTS_TAKE_ZOOM_AS_DENSITY` false) each `FrameView` iframe undoes k (`zoom: 1/k`, `scale(k)`); `src/lib/layoutZoom.ts` snaps k to a
  float32 whose inverse multiplies back to exactly 1, since engines multiply zoom in float32.
  WebKit (the desktop app) rasterizes a composited layer at its CSS size, so a transform-only
  scale went soft past 100%. Both engines tile what is on screen, so backing memory follows the
  viewport, not k. From 300% a 1px pixel grid fades in over the frames (full at 500%): the
  Stage draws it over the bare paper, under the world, and each frame draws its own over its
  document and under its chrome (`PixelGrid.tsx`, faded by `--pixel-grid`), so pins, threads,
  grips, cursors and guides stay above it. Tests: `pixelGridBrowser.test.ts`. Frame
  names sit inside their frame, counter-scaled by `--zoom`, so they keep size and gap at every
  zoom and stack with their own frame (a later frame covers an earlier frame's name, never the
  reverse). The selected frame's size badge lives in a screen-space layer (`FrameLabelLayer`),
  placed from `--vx`/`--vy`/`--zoom`. ⇧1 / ⇧2 (fit all / fit selection), frame deep links and
  fly-tos fit into the stage area the chrome leaves open: `CanvasPage` passes `Stage` the `insets`
  that `editorShell()` works out, `Stage` keeps them in `src/lib/stageRoom.ts`, and `fitBox`
  (`src/lib/viewFit.ts`) centres there. A paste, a new frame, a film's camera and a follow ask the
  same module (`stageMiddle`, `stageRoom`).
  Tests: `viewFit.test.ts`, `fitSelectionBrowser.test.ts`.
- View options (`src/lib/viewOptions.ts`, per browser under `doop:view-options`): the menu of the
  zoom (in the head at the right, or in a phone's pill above the bar) opens on a field for a typed level (`150`, `150%`; `parseZoomPercent`) and switches the
  pixel grid (⇧'), other people's cursors (⌘⌥\ / Ctrl+Alt+\) and the comment pins (⇧C), each read
  by `code` (registry actions `pixel-grid`, `comments`, `cursors`). Hidden pins still show under
  Mark and for a thread that is open. Tests: `viewOptions.test.ts`, `zoomMenu.test.tsx`.
- Live frames (`src/lib/frameLod.ts`, `src/hooks/use-frame-lods.ts`): every frame is an iframe, so
  once the camera settles `Stage` gives a document only to the frames worth one: on screen (a
  quarter screen of margin), at least 96px on their shorter side, the largest first, within a
  per-device budget (12, or 3 on touch). Selected, streamed-into, peer-edited and context-menu
  frames, the frame of a picked element and every frame in prototype mode stay live. So is, for three
  seconds at most, a picture that one has just clicked or drawn on (`src/lib/frameWake.ts`), in the place of
  another within the budget: the comment is saved without waiting, and takes the name of the thing when the
  frame answers, a click with `PATCH /api/comments/:id/anchor`, a drawing with `PATCH /api/comments/:id/mark`
  and `read: true`, which the server takes from the author, once, while it has no thing (`saveNamed`). The other
  frames on screen are drawn as pictures (`'image'`), frames off screen as `'none'`; zooming out
  never mounts a document. A picture (`FrameImage.tsx`, `src/lib/framePreviews.ts`) is the
  server's render at about the width the frame takes on screen: `/i/<id>.<jpg|png>?lod=<w>&v=<updatedAt>`,
  `w` one of 128 / 256 / 512 / 1024 (`shared/framePreview.ts`, picked from zoom × device pixel
  ratio once the camera settles), png only for standalone shapes. The client keeps one decoded
  picture per frame (object URL and retained decoded image). Its LRU targets 400 entries or
  64 MiB of compressed blobs. On-screen request holders are protected; releasing them enforces
  eviction, even while off-screen components remain subscribed. A wider picture is reused only
  for the same version and format. The old picture stays visible while an edit's replacement
  loads. Cache notifications flush once per animation frame; initial arrivals have no individual
  fade. Requests use `thumbLoader` (six at a time). Network failures, 429 and 503 retry with
  exponential backoff and Retry-After, at most five tries; failed requests can retry after a
  cooldown or when the frame returns. Failure and stale-retry markers are bounded. Until a
  picture arrives a page shows a neutral `bg-paper-deep` well. A frame going live keeps its
  picture over the iframe until the runtime shows the document, then fades it once. The cover
  expires after three seconds if no runtime reply arrives. Deferred client HTML stays deferred;
  the server chooses PNG for standalone elements, including a deferred client's JPEG request,
  and preserves their transparent background.
  Server side (`server/previews.ts`, `server/thumbs.ts`), each width renders at background
  priority and is stored as `thumb/<id>-w<w>-v<renderedAt>.<ext>`. The shared freshness ledger
  (`thumb/_freshness.json`) records versions and HTML/dimension fingerprints. Unchanged images
  survive restarts and position-only moves without rendering. The fingerprint detects an edit
  even if the process stopped before recording its write notification. Legacy unversioned
  objects are served stale and replaced on demand. A missing or unreadable ledger requires
  regeneration on demand; storage writes are best-effort and failed writes may cost another
  render after restart. Old version objects are removed after replacement; deletion runs four
  objects at a time. A crash between an object write and its ledger update can leave an orphan.
  Stored older designs are marked `X-Doop-Preview: stale` and `no-store`; they never enter the
  current-version cache or become immutable under a newer URL. Recently requested variants
  refresh after 15 seconds of quiet following a design write; variants unused for a day expire.
  Frames never requested as images are not pre-rendered. Stage captures are capped at about
  four million pixels. Moving still changes the client's version URL and can re-download the
  same picture, but it does not re-render it. Only a fresh picture under its own `v` is immutable.
  Tests: `frameLod.test.ts`, `framePreviews.test.ts`, `frameImage.test.tsx`, `thumbLoader.test.ts`,
  `thumbs.test.ts`, `previews.test.ts`, `framePreviewHttp.test.ts`, `framePreviewsBrowser.test.ts`,
  `frameLodBrowser.test.ts`, `framePreviewPerformance.test.ts`.
- Canvas panel layout (Settings → Appearance → Canvas panels, `src/lib/panelLayout.ts`, per
  browser under `doop:panel-layout`): `docked` (the default) lays the left column and the right one
  (`RightColumn.tsx`: the settings of a frame or an element, how many frames, or the open page) flush on the window's
  edges (`Panel surface="docked"`), `floating` gives them 12px of air. The stage fills the window in both, so the camera never changes when a column does. Phones
  and ⌘. ignore the setting. `editorShell()` (`src/lib/editorShell.ts`) holds both geometries: the column,
  the insets, the bar's middle and room, the edges the rulers lie on.
  The left column (`src/components/editor/LeftColumn.tsx`) is open unless this browser closed it
  (`doop:left-column`, `open` or `closed`; `doop:layers-open` is not read any more). Its width is `layers` in
  `doop:canvas-panel-widths`, written by a drag alone; 252, which every browser used to save, counts as
  no choice (`src/lib/panelWidths.ts`). The right column is open unless this browser folded it (`doop:right-column`,
  `open` or `closed`; `setRightColumnOpen` is the only writer), and `src/lib/rightView.ts` says what it shows: a tab, or
  the comments, Memory or Usage in the place of the tabs (`rightList`, never stored; `src/lib/askOpen.ts` opens and
  closes them). Its "…" is `ColumnMenu.tsx`, whose folder row is what was known when the menu opened. Somebody who cannot edit has a key of their own, `doop:reader-column`, and is folded the first time.
  The bar (`EditorBar.tsx`) has one list of tools for a computer and a phone. On a computer they are in `ToolStrip.tsx`,
  which scrolls: `src/lib/barTools.ts` says how wide it is, so that its edge cuts a tool in half, and where it stops.
  Ask is outlined while Agent shows a `YesButton` (`src/lib/asksYes.ts`). Tests: `barTools.test.ts`,
  `askPanel.test.tsx`, `runWaiting.test.tsx`, `editorBarBrowser.test.ts`, `barDoorsBrowser.test.ts`.
  Tests: `editorShell.test.ts`, `panelWidths.test.ts`, `panelLayout.test.ts`, `leftColumnBrowser.test.ts`,
  `rightColumnBrowser.test.ts`, `rightListsBrowser.test.ts`, `fitSelectionBrowser.test.ts`.
- What stands above the bar on a computer is in the bar's dock (`data-bar-dock`, `CanvasPage`): the place of the
  line that asks while it stands on the bar (`data-beside-place`), a note, the line of
  a drawing tool (`ToolLine`, which the Stage draws in a slot of the dock, since it owns the path in hand) or of a
  commenter (`CommentLine`) or of a slider (`TuneLine`) and the run cards. `ToastStack` and `UpdateCard` are mounted
  outside the page and stand on `--float-bottom` and `--float-right`. `useNoticeLift`
  (`src/hooks/use-notice-lift.ts`) writes the first: the corner, or the lowest place where neither lies on
  something of the dock. In a window too low for that they stay in the corner. The variable stays between two
  notices, and `--float-glide` is 0ms when the corner itself moved, so that none crosses the timeline. Tests: `noticeLift.test.ts`,
  `noticeLiftBrowser.test.ts`, `barStackBrowser.test.ts`, `toolLineBrowser.test.ts`, `accessNoteBrowser.test.ts`.
- Stacking (`shared/frameStack.ts`): frames and standalone elements stack per page by `frames.z`
  (nullable double, migration `0043_frame_stack`; unset stacks by `createdAt`), and `canvas.frames` is kept in that order, back
  to front, on the server and in the client store, so "topmost under a point" walks it backwards.
  A new frame lands in front of its page (a frame moved to another page too; undoing a delete
  passes its old `z`). The Layers panel lists the page front first, as Figma does: dragging a
  frame or standalone row between top-level rows (or onto the list's tail, the back) and ⌥↑/⌥↓
  restack it through `restackFrame` (`PATCH /api/frames/:id { z }`, one undo step), with a `z`
  halfway between the new neighbours, renumbering the page when doubles run out of room. An
  element dropped between root rows is lifted out through `stackRoom` + `detachLayer`: a
  renumbering the drop needed is saved first and rides in the detach's own undo step (a
  `stack` entry leading the `transfer`), or stands as its own step when the lift is called off.
  `Stage.tsx` mounts frames in creation order and paints them by `z-index` inside an isolated
  layer, since moving an iframe in the DOM reloads it. Tests: `frameStack.test.ts`,
  `frameStackStore.test.ts`, `layersStack.test.tsx`.
- Page background (`shared/pageBackground.ts`): a page may carry `background` (`#rrggbb`),
  kept across page-list saves the way `startFrameId` is and copied with the page and the
  canvas; `PUT /api/canvases/:id/pages/:pageId/background { color | null }` (edit role) and MCP
  `set_page_background` set it, peers get the page list. `PagePanel.tsx` is what the right
  column shows with nothing picked: the name of the active page, how many frames it has, and its Background
  `ColorField`. One gesture in the picker is one undo step (`page-background` history entry, `PaintGesture`), and a
  shade still waiting to be saved is dropped once a newer one is there. A native ⌘Z with the focus on that swatch
  goes to the canvas (`leavesUndoToCanvas`, `src/lib/keys.ts`).
  `src/lib/paper.ts` resolves the paper a page shows (its colour, else the theme) and its tone;
  `Stage` paints it with contrast dots and a standalone drawing takes its ink from that tone.
  Tests: `pageBackground.test.ts`, the background cases in `storePages.test.ts`, `pages.test.ts`
  and `guideEdits.test.ts`.
- Selection keys (`src/lib/selectionKeys.ts`, chords in `src/lib/keys.ts`), as Figma binds them: ↩
  goes into the selected frame or element (its first layer), ⇧↩ back out to the parent (a root
  layer's parent is the frame; a standalone shape has none), Tab / ⇧Tab to the next or previous
  sibling (frames walk the page's stack the way the Layers panel lists it, wrapping), ⌘A takes
  every unlocked frame on the page or every unlocked sibling of the picked element
  (`store.pickElements`), and ⌘] / ⌘[ step the picked elements, together, or the selected frame
  forward or backward, ⌘⌥] / ⌘⌥[ to the front or back (`reorderElements` / `reorderLayers`,
  `restackFrame`), one undo step each. A picked standalone shape is its page's row: Tab, ⌘A and
  the brackets treat it as a frame, and ⌘A skips stack-locked shapes (`isStackLocked`). ↩ and Tab act only when no control has the keyboard (`isControlTarget`) and
  something is selected, so buttons, menus and the Layers tree keep theirs. The bracket chords are
  read by `code` too, since ⌥ changes the typed character on macOS. Tests: `selectionKeys.test.ts`.
- Cut (`cutSelection` in `src/lib/elementClipboard.ts`): ⌘X and the frame and element menus' Cut
  copy the selection, then remove it the way ⌫ does (one undo step, locked frames and layers stay),
  editors only and only once the copy landed. Tests: `cutSelection.test.ts`, the cut cases in
  `elementContextMenuBrowser.test.ts`.
- Dictation (`src/components/ask/AskDictation.tsx`, over `src/hooks/useDictation.ts`): one session for the canvas,
  whichever button started it (the microphone of Ask's field, or Talk in the bar of a phone). `hear()` (`src/lib/heardWords.ts`)
  says where the words go in a draft that somebody may be typing in. It stops once `useAskFieldInView()` is false, and
  `cut()` drops what comes late after a send. Tests: `heardWords.test.ts`, `useDictation.test.tsx`, `askField.test.tsx`,
  the Talk cases in `agentTabBrowser.test.ts` (`fakeEar.ts` stands in for the browser's recogniser).
- Canvas commands (`src/lib/actions/`): every editor command is one entry in `registry.ts` (id,
  label key in the `actions` catalog, menu and section, chords, `edit`, `enabled`, `checked`,
  `run`), and the keyboard (`dispatchActionKey`, called first by `CanvasPage`'s keydown), the ⌘K
  palette (`CommandPalette.tsx`, cmdk through `ui/command.tsx`; text that names no command goes to
  Ask's field), the main menu off the bar's Doop mark (`MainMenu.tsx`: Go to files, then File,
  Edit, View, Object, Text, Arrange, Help) and the ⌃⇧? sheet (`ShortcutsSheet.tsx`) all read it.
  `CanvasPage` lends the registry its modals and panels as the `ActionHost`. A command that is not for this person or
  this window says so with `there`: `rowsOf(menu)` leaves its row out of all of these, and of the desktop's menu bar,
  which gets its menus again when a row comes or goes (`appMenu.ts`). One that cannot run now has a grey row, and
  `reason` for it to say why. Chords (`chords.ts`)
  are `mod` (⌘ on a Mac, Ctrl elsewhere), ⌥ chords by `code`, `macOnly` / `notMac` per platform (⌘Y
  is outlines on a Mac, redo elsewhere), `global` for the two that act from fields (⌘K palette, ⌘/
  agent; a bare `/` opens the agent outside fields). A chord whose command is disabled or finds
  nothing falls through to the browser. ⌫, Esc, ↩/Tab and the arrows stay in `CanvasPage`'s own
  handler (their rules are shown, `hintOnly`). What the commands do lives in `edits.ts`: align /
  distribute / tidy / pack (`arrange.ts`, pure geometry) move frames as one undo step
  (`patchFrames`) and layers through the runtime's `move` geometry edit; ⌘G / ⌥⌘G wrap sibling
  layers in a `div` (carrying a flex parent's flow; grid children are refused; a frame edited while
  its layout is read is left alone) and ⇧⌘G / ⌘⌫ unwrap (`groupElements` / `ungroupElements` in
  `layers.ts`). Layers placed freely get a box that surrounds them: the frame tries it on the live
  document in one go (`frameGroupRuntime.ts`), measures that nothing moved and nothing passes behind
  another layer, puts everything back, and answers with the styles to save or with "none", which is
  a notice and no change. Ungrouping asks it for the place of each layer in the parent, and of what those layers hold freely in the group's box; with no
  answer, a notice and no change. Such a group
  carries `data-doop-group`, and a resize gives what it holds the same growth, letters aside; ⇧A makes a box a flex container, or wraps the pick in one, turning the space between
  the layers into `gap` and dropping their flow margins so nothing moves; ⌥⌘C / ⌥⌘V copy and paste
  computed looks (`doop:computed`), text styles only between text layers; ⇧⌘V / ⇧⌘R paste over or
  replace the selection from the canvas clip (a frame goes only once all its replacements land; one
  undo step, a single `transfer` (`replaceFramesTracked`), so undo never removes a replacement
  before its original is back; tests in `replaceFrames.test.ts`); ⇧⌘U links (`setElementLink`: an
  image or SVG is wrapped in the link, other layers' content is); ⌃C is the EyeDropper. ⌘F / ⌥⌘F is
  the find bar (`FindBar.tsx`, `findText.ts`: text nodes only, locked layers found but never
  replaced, replace-all is one undo step across frames). It is laid out as a palette: one
  `Segmented` for This canvas / Library / All (This page or All pages under This canvas; the
  replace line moves it to the page), results in sections (`bySection` in `findRows.ts`: the
  canvases' matches, then library items, one row per item with its `ItemThumb`, kind, category and
  variant count, `find/FindResultList.tsx`; the page's matches under their frame's name with a
  lock mark, `find/FindTextList.tsx`), and a side pane (`find/FindPreviewPane.tsx`, above the list
  on a phone) with the pointed result large and live, variant chips and Insert / Go to. Keys:
  ↑/↓ walk, ↩ inserts or goes, ⇧↩ goes, ⌥↩ opens the variants, ⌘C copies the id; start, loading
  (skeleton rows) and empty states. The preview (`FindPreview.tsx`, `shared/findPreviewRuntime.ts`)
  plays the item as the canvas does: scripts, CSS animations, transitions and Web Animations run,
  the pane's preview takes the pointer so hover demos react, a clicked link inside is not
  followed, and the runtime pauses what runs while the preview is off screen or the tab hidden
  (`{ play }` message). A library frame the person cannot open is read through
  `/api/libraries/:id/items/:itemId/html`; an insert from a preview the pointer touched snapshots a
  fresh render. Tests: `findBarUi.test.tsx`, `findPreview.test.tsx`, `findPreviewRuntime.test.ts`,
  the motion cases in `findPreviewRuntimeBrowser.test.ts`. View toggles: ⇧' / ⇧C / ⌥⌘\ switch the view
  options (pixel grid, comment pins, cursors), ⌘Y outline mode (an adopted sheet in each frame's
  runtime, never saved or exported), ⌥L collapses the Layers tree. N / ⇧N zoom to the next frame in
  reading order, Home / End bring it into view, PgUp / PgDn change page. Tests:
  `actionRegistry.test.ts` (no chord bound twice per platform, nor over a tool key),
  `actionChords.test.ts`, `arrange.test.ts`, `groupLayers.test.ts`, `findText.test.ts`.
- `src/lib/tools.ts` defines bottom-toolbar tools and shortcuts. `Stage.tsx` delegates drawing
  gestures and world-space previews to `CanvasDrawing.tsx`; Space/middle-button panning takes
  precedence over drawing.
- Zoom tool (Z, keyboard only; math in `src/lib/zoomTool.ts`): a click doubles the
  zoom about the pointer, ⌥-click halves it (the cursor turns to zoom-out while ⌥ is down), and a
  drag zooms onto the box it draws, filling the stage's open area. Z is the tool only while held:
  letting go returns to the previous tool, and the tool rail has no button for it.
  Tests: `zoomTool.test.ts`, the Zoom cases in `tools.test.ts`.
- `src/lib/drawing.ts` creates rectangles, circles, straight and cubic Bézier SVG paths, text and empty
  frames through the existing frame API. Drawing inside a frame appends a positioned HTML/SVG
  layer. Standalone elements use frame persistence with a `data-doop-canvas-element` body marker
  for transparent canvas chrome; no separate shape schema or protocol is required. Pasted and
  dropped images (`src/lib/frameClipboard.ts`) are standalone elements too: one
  `<img data-doop-drawing="image">` named after its file. Agents place one with MCP
  `upload_asset`'s `place` (`{ x, y, page_id, name, width }`, all optional; `{}` auto-places):
  `shared/canvasImage.ts` builds the element for the browser and the server alike,
  `server/imageSize.ts` reads the picture's size from its header (PNG, JPEG with its EXIF turn,
  GIF, WebP, SVG; no image library) and `server/placeImage.ts` creates the frame without a
  reveal or a board task. A local file's placement rides its upload ticket and lands when
  `PUT /u/<token>` receives the bytes. An agent's SVG stays an `<img>`: the vector import needs
  the browser. Tests: `imageSize.test.ts`, `uploadAssetPlaceHttp.test.ts`. A standalone text or path takes its ink
  from the theme the person drew under (`drawingInk`: the dark theme's `--ink`, else `DRAWING_INK`),
  since it sits on the canvas paper; inside a frame the dark ink stays. The Layers
  panel shows one as a single layer at the root (no frame row, no name label on the canvas) and
  its rows drag between frames and the root: a drop on another frame's row moves the element
  there (`transferLayer` in `src/lib/layerEdits.ts`, removing a standalone's shell), a drop on
  the band above a root row or the list's tail lifts it onto the canvas at its rendered spot
  (`detachLayer`, measured through the frame bridge). On the canvas a standalone element moves
  through the frame drag (live, snapping, one undo step) and, let go over a frame, goes into it
  through `moveDrawing`. A layer leaving its frame takes the CSS it
  relies on along (`src/lib/styleCarry.ts`: the matching rules, their keyframes, font faces and
  custom properties, as one `<style data-doop-carried>`, every rule scoped through a
  `data-doop-carried-scope` mark on the moved root so the destination's own layers keep their
  look); copy/paste across frames carries it the same way. Tests: `layerTransfer.test.ts`, `layersDragAcross.test.tsx`, `styleCarry.test.ts`.
- The pen snaps to the nearest anchor on its unfinished path within eight screen pixels,
  highlights the target, and previews a closed curve when approaching the first anchor.
  Alt bypasses snapping. Double-clicking a native path opens `PathEditor.tsx`: anchors and
  Bézier handles can be dragged, and points can switch between corners and curves or be deleted.
  Drawing and editing use 0.75px guide strokes, 5px anchor markers and 4px handle markers at every
  zoom. Invisible 18px editing targets keep the smaller markers easy to grab.
  Each completed edit is one undo step. Alt moves a handle independently; Shift constrains
  its angle. `pathEditing.ts` reads existing line/cubic SVGs, preserves their affine transforms,
  resizes standalone bounds, and refuses to overwrite a concurrently changed path. The editor
  overlays the world canvas while the iframe hides the original through a transient marker.
  It refreshes geometry from the latest store state after saves, undo/redo, and remote changes,
  so an undo issued while a save finishes cannot leave stale anchors in the editor.
  Selecting an anchor or handle does not edit it until the pointer moves two screen pixels.
  Path saves send `expectedUpdatedAt` to the frame PATCH route. The server checks it synchronously
  before writing and returns HTTP 409 with the current frame on a conflict; the editor reloads
  that version without recording an undo step. Frame timestamps advance monotonically, even
  for multiple writes in the same millisecond, so concurrent saves cannot share a version.
  Delayed HTTP save responses cannot replace a newer frame received through the room.
- Undo and redo (`src/lib/history.ts`) run one press at a time, in the order of the presses. The repeats of a
  held key never wait. A press that waits goes away when something new is done, when the step before it fails,
  when the canvas is left and when the person may no longer edit. A step that writes HTML or a size back is
  recorded only when the page took the reply (`refreshFrame` says so); one that holds a page, a place or a
  creation always is. A frame that undo or redo deletes is copied just before, so it comes back as it left.
  Tests: `undoInTurn.test.ts`, `undoOlderAnswer.test.tsx`.
- A page that came out of a frame's document is not posted back to it (`FrameView`, the effect that posts
  `doop:html`), and a drawing older than the store posts nothing. The page of somebody else, of ⌘Z or of a restore
  always is, also when the document has shown the same one before. When a setting comes from a document that did
  not have that page yet, both changes are kept (`src/lib/pageMerge.ts`), unless they touch the same place: then
  the setting wins. The saves of one frame's page leave one after another, and a page that the room sends from
  before the last of them does not replace it (`src/lib/pageSaves.ts`). Tests: `settingsInARow.test.tsx`,
  `frameLocalEdits.test.ts`.
- Saves are serialized, tracked by undo/redo, and scoped to the originating canvas/page. Each
  completed gesture has its own undo entry. The Layers panel shows the drawing's `data-name`.
  Completed saves survive navigation; unfinished drafts are cancelled. Drawing shortcuts leave
  native fields and rich-text editors alone, except for the drawing textarea's keys: ⌘/Ctrl+Enter,
  Esc and a blur all commit the typed text (an empty draft is dropped).
- The Text tool (T) edits the text layer under the pointer instead of stacking a new one on it
  (`src/lib/textToolTarget.ts`). Over a frame, the hover probe runs in text mode (`doop:hover`
  with `text`, `textHoverProbe` in the runtime) and outlines only text a click can edit; the
  press asks the frame under it (`textEditUnder`, 300 ms budget) and, on a hit, enters inline
  editing with the caret at the click (`doop:edit` with `caret`). A click on empty space, or one
  the frame does not answer in time, still drafts a new text layer; a click while a text edit is
  open only ends that edit. "Edit text" in the small bar has no point to look under, so it names the element
  (`doop:edit` with `selector`), and all of its text is selected (`editTextButtonBrowser.test.ts`). Tests: the text-tool cases in `drawingShapesBrowser.test.ts`.
- Holding ⌥ with something selected (Select tool) shows distances, as in Figma
  (`src/components/MeasureOverlay.tsx`, geometry in `src/lib/measure.ts`, key state in
  `src/lib/measureKey.ts`): from the selected frame or element to the frame, element or drawing
  under the pointer (`doop:measure` in the runtime, through `measureElement` in `frameBridge.ts`;
  the parent when the pointer is over the selection itself), as black or white lines
  closed by a short stroke at both ends, with their length beside them (`Distance.tsx`). A frame one measures to has a
  dashed line, in place of its line under the pointer. The same `Distance` says how far a moved frame is from the
  nearest one it lines up with, on each side (`alignedDistances` in `src/lib/snap.ts`). Boxes apart are measured across the gap, overlapping ones edge to matching edge. A
  pressed button (a drag owns ⌥) or a focused text field shows nothing. Tests:
  `measure.test.ts`, `measureBrowser.test.ts`.
- ⌥-drag duplicates, as in Figma (it was ⌥⇧ before). On a frame (`FrameView` `startDrag`), the
  original stays and a live copy follows the pointer; the copies exist only locally
  (`src/lib/frameStandIns.ts`: never saved, skipped by `settleFrames` and by snapping) until the
  release creates them through `api.createFrame` inside `trackSave`, one undo step that removes
  them. Releasing ⌥ mid-drag turns the copy back into a move of the original; pressing it again
  brings the copy back. On a layer (`ElementMove.tsx`), the original stays in place under a
  stand-in iframe (`data-origin-copy`) and the dragged copy is inserted at the release, one step
  as well. A multi-pick of layers ignores ⌥ and moves (upstream's multi-layer copy is not
  ported). ⌃ (Control) held
  mid-drag skips snapping on every move, frame, drawing or layer, as in Figma, since ⌥ now means
  duplicate (`snapBypassHeld`, `replayWithKeys` in `src/lib/keys.ts`). Tests:
  `frameRotateBrowser.test.ts`, `drawingMoveBrowser.test.ts`, `drawingGeometryBrowser.test.ts`,
  `rulersBrowser.test.ts`.
- `ElementMove.tsx` moves a drawing as an unclipped copy under the pointer and highlights the
  destination frame; the original is hidden in its frame (`doop:drawing-moving`) once the copy
  paints, and the copy stays until the frames show the save, so the shape itself follows the drag.
  While anything moves (a drawing, a layer, a standalone shape) its outline, grips and size badge
  stay hidden. Drawings and layers snap to their frame's edges and centre, their parent box and
  their siblings (`snapRects` on the runtime's hit replies) as well as the ruler guides.
  Ordinary HTML/SVG layers move in place through the runtime's geometry/style gesture bridge,
  preserving layout and transforms and committing one undo step per drag. A drag on one of
  several picked layers (or inside one) moves them all: the rest ride the gesture as `followers`
  (`styleGesture` `begin`), each translated by the pressed layer's delta, put back on Escape and
  saved with it as one step; a multi-pick never takes a layout drop, and the pressed layer
  becomes the pick's primary.
  The iframe runtime hit-tests the pointer in browser paint order and measures CSS layout
  size separately from transformed bounds. Pending pointer events are buffered until its
  reply, so fast drags and cancellation remain reliable. `src/lib/drawingMove.ts` preserves markup and translates coordinates when
  moving drawings into, between, and out of frames. Transfers save the destination before
  removing the source and use one undo entry; a failed prerequisite leaves the original intact.
  Rollback keeps a detached copy if its content, name, geometry, page, or flags changed after creation.
- A selected element inside a frame is dressed the way Paper draws a selection: a one-pixel
  line just outside it, a yellow square on each corner, grabbable unmarked edges, and a `W × H` badge underneath
  (`ElementResizeHandles.tsx`; geometry in `src/lib/elementResize.ts`). A drag opens the runtime's
  style gesture (`styleGesture` begin / commit / cancel in `frameBridge.ts`), previews inline
  `width` / `height` in the live document on every move and commits once on release as a discrete
  undo step, the same properties the Design panel's Size fields write. Pulling a west or north
  side outward still grows the box (flow layout places the element; the drag changes its size,
  never its place). Deltas are measured from the computed size, so a content-box element keeps
  its padding, divided by the element's render scale, and re-anchored while a pinch owns the
  finger. Shift keeps the aspect ratio (letting go puts the other axis back); Esc, or the grips
  leaving mid-drag, cancels. Until one lets go, the size at the start stays as a dashed line, for a frame too
  (`StartSize.tsx`); Esc puts a frame back as well, and what is picked stays picked. Tests: `handMarksBrowser.test.ts`. The runtime's hit info carries `sizable` and `locked`, so inline
  text runs, rotated or skewed elements, locked layers, locked frames and every tool but Select get no
  grips. `tests/elementResize.test.ts` covers the geometry and `tests/elementResizeBrowser.test.ts`
  drags the grips in Chromium.
- A selected frame wears the same furniture as a selected element (`FrameResizeHandles.tsx`,
  geometry in `src/lib/frameResize.ts`): a square on each corner, grabbable edges, a one-pixel
  line, all in screen px at every zoom, and a `W × H` badge under the frame in the label layer.
  A west or north pull moves that edge and keeps the far one still; Shift keeps the ratio; the
  dragged edges snap to neighbours and guides (`snapFrame` takes the handle). Frames go down to
  1×1 (`MIN_FRAME_SIZE`, also the Inspector's floor). `tests/frameResize.test.ts` covers the
  geometry, `tests/frameResizeBrowser.test.ts` drags the grips in Chromium.
  ⌥ on a grip resizes from the centre (no snapping while held), and an edge grip with the ratio
  kept (Shift, or a pasted image's locked one) grows the other axis about the opposite edge's
  centre. A pasted image (a standalone `<img data-doop-drawing="image">` shell,
  `shared/canvasImage.ts`) resizes as in Figma (`src/lib/imageCrop.ts`): a plain drag keeps its
  proportions and scales the whole picture; ⌃ on a Mac squishes it (`object-fit: fill`, from any
  grip; the grips swallow ⌃-click's context menu); ⌘ (Ctrl elsewhere) crops it, the picture
  keeping its size and place on the canvas (in the frame's own axes when it is turned) while the
  edges cut it or uncover more. The `<img>` box is percentages of the shell and the document clips
  it. While dragging, the frame's document is hidden and a plain `<img>` with the image's own
  styles shows each move (`flushSync` with the store's resize, so a crop is never drawn against
  the old size); the markup is written once at the release with the new box, one PATCH and one
  undo step, and the stand-in stays until the document shows it. Tests: `imageCrop.test.ts`,
  the pasted-image cases in `frameResizeBrowser.test.ts`. The interactive crop mode (double-click
  an image, move it inside its crop, confirm or cancel) is not ported yet.
  The frame Inspector's X / Y / W / H are the same `NumberField` the element panel uses
  (`src/components/ui/property-field.tsx`): the field's icon is the drag handle, the unit when it
  has none (`useValueScrub`, `data-scrub`; Shift ×10, Alt ×0.1, Esc cancels) and ↑/↓ nudge. A drag
  previews every step through `patchFrameLocal` and, through `PropertyScrubContext`, commits once
  on release as one discrete undo step and one PATCH; Esc puts the frame's box back and saves
  nothing. A field given `slider={[min, max]}` (element and fill opacity, corner radius) is also a
  slider (`useValueSlide`): hover shows the value as a fill and thumb across the field, and a drag
  anywhere else on it moves the value by the share of the width travelled (never jumping to the
  pointer); a click still types, mouse and pen only. Tests: `inspectorScrub.test.tsx`,
  `valueSlide.test.tsx`.
- Frame rotation (`shared/frameRotation.ts`, `src/lib/frameRotate.ts`): a selected frame wears a
  zone just outside each corner (`data-frame-rotate-handle`, 18 screen px, clear of the corner
  grip) that shows Figma's curved double-arrow cursor, turned to curve around its corner and with
  the frame's own rotation (`rotateCursor`, tagged `data-cursor="rotate"`). A drag there turns the
  frame about its centre with the pointer (`startRotate` in `FrameView.tsx`; Shift snaps to 15°,
  Esc puts it back), broadcast live as `frame:drag`'s `rotation` and saved once on release as one
  discrete undo step. `Frame.rotation` is degrees clockwise about the centre, stored in
  `frames.rotation` (migration `0048_frame_rotation`) normalised to (-180, 180] with 0 unset;
  `x`/`y`/`width`/`height` stay the unrotated box and the wrapper carries `rotate()`, so the
  frame's name, grips and pins turn with it. The Inspector has a Rotation line when the frame is turned, or after Rotate… in its "…" menu; the
  size badge sits under the turned bounds, and a press inside a turned frame
  is turned back into design px (`unrotatePoint`, `frameDesignPoint` for the element move hook and the
  path editor's `frameTurnMatrix`) before the runtime is probed; the frame's own grips pull along
  its axes with the far corner held still (`keepAnchorTurned`) and do not snap while turned. MCP `update_frame`
  takes `rotation` through `server/pageTools.ts` (normalisation and page validation), and
  `get_canvas` lists it when set; copy, paste and duplicate
  (`frameClipboard.ts`) carry it. A drawing dragged in, out of or between turned frames lands
  through `turnedDropRect` (its centre carried through each frame's turn), and a turn whose frame,
  page or canvas goes mid-drag ends unsaved. Not yet turned: marquee selection,
  snapping and exports read the unrotated box. Tests: `frameRotation.test.ts`,
  `frameRotationHttp.test.ts`, `frameRotateBrowser.test.ts`.
- Element rotation (`src/lib/elementRotate.ts`): an element inside a frame wears the same rotate
  zones (`data-rotate-handle` in `ElementResizeHandles.tsx`); a drag there turns it about its centre
  through the runtime's `rotate` geometry edit inside a style gesture (preview per move, one
  discrete save on release, Shift snaps to 15°, Esc cancels), the same way the Design panel's
  Rotation field sets it. The runtime reports an element's own turn (`ownRotation`: its `rotate`
  plus a plain 2D `transform` angle; skew, flip and 3D stay out) and its box before that turn
  (`box`, via a uniform render scale read off the turned bounds) in hit info, `inspect` and
  `doop:locate`; `selectionBox` draws the outline, grips and zones on that box, centred on the
  bounds and turned with it, so a turned layer keeps its grips and resizes along its own axes
  (`derotateDelta`; no guide snapping while turned). `sizable` now admits the element's own turn
  and still refuses a turned, skewed, 3D or nonuniformly scaled ancestor; unsupported transforms
  use the axis-aligned rendered bounds for the selection outline. The small bar lifts to 30px above a
  selection wearing furniture, clear of the top zones, and `ElementBar.tsx` keeps it between the columns
  (`elementBarPlace.ts`, with the shell that `CanvasPage` gives to `useOpenShell`). Tests: `elementBarPlace.test.ts`,
  `smallBarBrowser.test.ts`, `smallWindowBrowser.test.ts`, `elementRotate.test.ts`,
  `elementRotateBrowser.test.ts`, the turned cases in `elementResizeBrowser.test.ts`.
- Rulers and guides (`src/components/Rulers.tsx`, math in `src/lib/rulers.ts`): ⇧R or the zoom menu
  toggles `<canvas>` rulers on the canvas's top and left edges: beside the docked column, or on the
  window's edges, where the floating chrome steps in by `RULER_PX` (remembered under
  `doop:rulers`, hidden on phones and under ⌘.). Ticks step 1/2/5×10ⁿ by zoom; labels count from the
  selected frames' top-left, whose extent is a yellow band. Dragging out of a ruler adds a guide;
  guides drag, drop back on their ruler or Delete to remove, and undo/redo (`history.ts` `guide`
  entries). Guides live in `canvases.guides` (jsonb, per page, client-generated ids), written one
  at a time through `PUT`/`DELETE /api/canvases/:id/guides/:guideId` behind `requireCanvas` and
  broadcast as `guide` room messages; page copies and canvas copies take them along (within
  `MAX_GUIDES`), a deleted page drops its guides and page undo/redo puts them back. Writes to
  one guide run in order, and a failed one rolls back only when no newer edit follows. Visible
  guides join `snapFrame` (frame move/resize, element moves), element resize and drawing points
  at the same 8-screen-px tolerance; Alt bypasses. Tests: `rulers.test.ts`, `snapGuides.test.ts`,
  `guides.test.ts`, `guideEdits.test.ts`, `rulersBrowser.test.ts`.
- SVG import (`src/lib/svgPath.ts`, `src/lib/svgImport.ts`): an SVG pasted, dropped or pasted as
  markup lands as editable vector layers, not an `<img>`, the way Figma imports one. Every
  `path`/`rect`/`circle`/`ellipse`/`line`/`polyline`/`polygon` is baked (transforms, nested
  `viewBox`es, `<use>` and `<symbol>` expanded, the whole `d` grammar including arcs and
  quadratics turned into absolute cubics) into one `svg[data-doop-drawing="path"]` with a single
  `path` child; `<g>` nesting becomes `div[data-doop-drawing="group"]` rows; text and images stay
  as `svg[data-doop-drawing="svg"]` layers; gradients, clips, masks and filters ride in a
  `[data-doop-defs]` host with the import's id prefix, user-space gradients and clips copied with
  the shape's transform folded in. Paint comes from the browser's computed styles
  (`importSvgInBrowser` mounts the file in a closed shadow root, so `<style>` rules, classes and
  `currentColor` resolve and leak nowhere); `importSvgMarkup` reads attributes alone for tests.
  Scripts, handlers and `foreignObject` are dropped. The element's shell is the ink's box; layers
  sit in it by percentage so the shell's grips scale them. A one-shape file is a bare pen-style
  path. Entry points: `splitIncoming` / `pasteFilesCentered` / `dropFiles` in
  `src/lib/frameClipboard.ts`, wired in `CanvasPage`'s paste and drop: bitmaps and vectors brought
  together land in one row (a vector keeps its proportions, a bitmap gets at least a 40px box) and
  whatever lands is one undo step even when a sibling request fails. Shape lengths resolve their
  units and percentages (`parseLength`, against the nearest `viewBox`); transforms come from the
  style reader (a stylesheet's `transform` wins) about `transform-origin`; the root's own
  opacity, clip, mask and filter stay on the root group, a group's mask and filter on its row, and
  copied definitions (gradient stops, clip shapes) keep the styles they resolved. A clip or mask
  drawn in user units gets a copy carrying the transform baked into the shape it clips (`bakedClip`
  / `bakedMask`; a mask's content rides in a `<g>`, since `<mask>` takes no transform); one in
  bounding-box units is used as it is. A text or image layer keeps the `clip-path`, `mask` and
  `filter` its stylesheet gave it, and its own opacity goes on the layer's svg alone. Tests:
  `svgPath.test.ts`, `svgImport.test.ts`, `svgImportBrowser.test.ts`.
- PDF import (`src/lib/pdfImport.ts`, `src/lib/sfnt.ts`, proof of concept): a PDF dropped or pasted
  on the canvas lands as one frame per page at the page's printed size (points × 96/72). MuPDF's
  WebAssembly build (`mupdf`, AGPL, a lazy 10 MB chunk excluded from Vite's pre-bundling so it finds
  its `.wasm` by `import.meta.url`) reads the file in the browser. Each page is rendered to SVG in
  CSS px with its text stripped and run through `importSvgInBrowser` with `box: 'root'` (the page is
  the box, since clipped backgrounds reach past it) and a raised layer budget, so paths, gradients,
  clips and images become the same editable layers an SVG gives; a CMYK JPEG is decoded through the
  page and re-encoded as RGB, and in the browser every picture becomes an `/a/` asset. The text comes
  from MuPDF's structured text (ligatures kept), one `<p data-doop-drawing="text">` per run of one
  font, size and colour, placed by the glyph box, rotated runs turned about their first glyph.
  Fonts are keyed by font object, not name: a producer embeds several subsets under one name
  (InDesign, per page), so a page's font resources (Form XObjects included) are paired with each
  object by name and, where several programs share it, by comparing FreeType's advances for the
  glyphs shown. The program is then completed into a loadable OpenType file: `sfnt.ts` adds the
  `OS/2`, `name`, `post` and Unicode `cmap` tables a PDF subset drops (the cmap from the glyphs the
  page drew, ligature glyphs voted out of the plain letters), wraps a bare CFF program (`Type1C`,
  CID-keyed charsets inverted) with synthesised `head`/`hhea`/`hmtx`/`maxp`, and the browser's own
  `FontFace` check drops anything it still refuses. Faces ride in the frame as `@font-face` data
  URIs named `pdf-<BaseFont>`; Type1 programs and unembedded fonts fall back to the spaced family
  name over a generic from the descriptor flags, with weight and style synthesised. Not yet:
  paragraphs (every run is its own line), fonts as library assets instead of data URIs, an
  Import-picker card, a static-image fallback for scans and a progress indicator. Tests:
  `pdfImport.test.ts` (fixture `tests/fixtures/pdf/report.pdf`, a Chrome-printed page with five
  embedded subsets), the page count in `imagePaste.test.ts`.
- The path editor (`PathEditor.tsx`, `src/lib/pathEditing.ts`) edits any `d` the parser reads,
  compound paths included (`EditablePath.subpaths`; anchors are numbered flat across strokes);
  clicking the outline splits the segment there (`splitSegment`, a line stays linear in `t`);
  deleting the last-but-one anchor of a stroke removes the stroke when others remain. The runtime's
  `doop:path` probe finds a shape inside an imported group (no standalone-root collapse) and
  reports `parentBox`; `updatePathFrame` keeps a grouped shape in percentages of its group and
  grows the group (the standalone's frame, or the root's px box inside a frame) around a point
  dragged past its edge, re-placing the sibling shapes. Cursors follow Figma's (`cursor-pen*`,
  `cursor-node`, `cursor-handle` utilities in `src/styles.css`, each SVG tagged `data-cursor`): the
  Path tool wears the nib, with a ring over the first anchor (close) and a square over one it
  already placed (`penCursor` from `useCanvasDrawing`, forced over frames by `Stage`); the editor
  shows a node badge on anchors, a dot badge on handles and the pen with + on the outline.
- `tests/drawing.test.ts` covers geometry, serialization and persistence. Four browser files
  exercise the toolbar and gestures in Chromium on one shared page setup (`tests/drawingPage.ts`):
  `drawingShapesBrowser.test.ts` (the tools, Bézier paths, text, mobile input),
  `drawingMoveBrowser.test.ts` (dragging and copying layers, cancellation),
  `drawingReorderBrowser.test.ts` (groups, reparenting, reordering, delayed hit-test replies) and
  `drawingGeometryBrowser.test.ts` (transformed shapes, stacking, canvas comment pins and reply
  fields). They are separate files so CI's shards can share them out: vitest assigns a file to a
  shard by the hash of its path, and these four names land in four different shards.
  `tests/drawingMove.test.ts` covers transfer persistence, locks, failed saves and rollbacks,
  creation queued with transfers, and undo/redo. Browser regressions cover transformed shapes,
  stacking contexts, covered shapes, and delayed hit-test replies.

- Comment anchors (`shared/comments.ts`): an element comment is `frameId` + `elementId` (the
  element's `data-doop-id`) + `snippet`; a frame comment is `frameId` + design-px `x`/`y` and no
  `elementId` (a click with Mark makes one on the frame's background, or from its name, which
  outlines the whole frame on hover and pins the comment just inside its top-left corner); a canvas comment is `pageId` + world `x`/`y`. One whose element is gone keeps all
  it had, and its pin stands on its saved point, or at the corner of its frame without one (`placeOf`). The browser still sends the runtime's
  positional selector (plus `elementId` when the element already wears one, and always the
  point); the server stamps and stores the id. `FrameView` gives its frame the ids that have a
  comment (`doop:things`), and the frame answers where each is, then again when the page is edited, a font, a
  picture or a sheet arrives, the frame is resized, scrolls, or a transition ends (`doop:things-at`). The answers
  are in `useThings` (`src/lib/pinPlaces.ts`), and until the first one a pin stands on its saved point. Comments stored before element ids carry their old
  selector in the `selector` column, which `actions.backfillElementIds` resolves once after the
  server starts listening, frame by frame with awaited, ordered writes (the stamped frame, then
  the comments naming its ids); unresolvable paths become lost anchors, a row that throws or a
  frame write that fails is logged and left for the next boot. Tests: `elementIdBackfill.test.ts`.
- What a canvas keeps of its comments (`keptComments` in `shared/comments.ts`): every thread whose root is open or
  that has a message among the newest 100, and the threads of a review, each whole. An answer whose root is gone
  goes. `actions.postComment` and `addMark`, `persist.hydrate` and the browser's `upsertComment` all call it; the
  server lets the threads of a finished review go, the browser keeps them. When the server starts, a request to
  an agent that is past the newest 100 and that nobody took reads as failed (`UNTAKEN_REASON`), so that no run
  starts weeks later. That is in memory only: `writeComment` never writes it, the next start finds the row the
  same, and Retry makes it an ordinary request. While the server runs, a request goes on waiting however many
  comments follow. Tests: `comments.test.ts`, `commentWindow.test.ts`, `commentWindowBrowser.test.ts`.
- Whether the thing of a comment left its page is never stored: `hasLeft` in `shared/pageThings.ts` reads it in the
  HTML, for the server (`actions.hasThingLeft`) and the browser (`src/lib/goneThing.ts`). `readPage` reads a page once for
  each state of it, forward only, so a page cut in the middle of a tag costs no more than another (`pageThings.test.ts`).
  A page that is not loaded, or that an agent writes, says nothing. A comment on several things says it once none is left;
  an agent also reads it of each one (`actions.whichLeft`), with the 400 characters of HTML that it had.
- A page written without the ids of its things gets them back in `prepareWrite` (`keepIds` in `server/keptThings.ts`), for
  the open comments alone. The thing has the same tag, attributes and words at the same place or, failing that, is the
  only one like it. With a doubt there is no id, and no id is ever on two things. What each lost thing was is kept
  in memory (500 at most), so it is lost when the server starts again. A page deeper than 1,000 levels or with
  more than 200,000 elements is saved as it is written. Tests: `keptThings.test.ts`,
  `goneThings.test.ts`, `commentsPanel.test.tsx`, `elementCommentPositionBrowser.test.ts`, `pointAgainBrowser.test.ts`.
- Who changed the thing of a comment since (`server/changedThings.ts`): each of its `targets` keeps `was`, a short hash of
  its HTML when somebody commented on it, and `changed` (the hash since, who, when) while it is not that. The hash is made
  from the parsed page, without `data-doop-*`, spaces, quotes, the order of attributes or HTML comments. `noteHtmlChange` only
  gives the page before and who wrote; two seconds after the last write, and never while a page is drawn in pieces, the page is
  read once. Who made a thing what it is now is found by reading the pages between the turns of the writers. No name is guessed:
  without one, nothing is said. A server that stops notes what it waits for (`settleThings`); one that was killed reads the
  frames written in the last ten minutes as it starts (`catchUpThings`). A solved comment is not followed, and is read again
  when it opens again (`openedAgain`). A comment from before has no `was`, and gets it at the
  first write. `shared/changedThings.ts` says which change is told, for the browser (`src/lib/changedThing.ts`) and for the
  agents (`server/changedWords.ts`); the account in `changed` is never given to an agent. Tests: `changedThings.test.ts`,
  `comments.test.ts`, `commentsPanel.test.tsx`, `mcp-comments.test.ts`.
- Whether a comment is on the canvas now (`isOnCanvas` in `shared/comments.ts`, `commentsOnCanvas` for a list): one
  about a frame, clicked or drawn (`commentFrameId`), goes with its frame, and an answer goes with its root. Nothing is
  deleted. The server asks it in `actions.getComments` (the first message of a room, `get_comments`), `reviewMarks`
  (`get_review`), `residentRequests` (what Diazo may begin) and `isCommentShown` (an email when it leaves); what
  must see every comment reads `allComments`. The browser keeps them all in its store and asks it in `shownComments`
  and `pageThreads`. A new reader of comments goes through one of these.
- What an agent reads of the comments (`get_review`, `server/mcpReview.ts`): `chooseComments` (`commentChoice.ts`) gives one
  list of twenty at most, and the JSON (`reviewBrief.ts`), the words (`reviewWords.ts`), the code (`frameCode.ts`), the
  pictures (`reviewImages.ts`) and `claim` all take it. The first text is what `diazo wait` parses in every version
  installed: `review`, `marks`, `frames` and `reviews` keep their names and types. What was drawn is said by
  its facts (`shared/commentFacts.ts`), else by `whatWasDrawn` (`shared/markWords.ts`), for `get_review`,
  `get_comments` and Diazo. What people wrote stands on lines
  that start with ">", and code in a fence that it cannot close. The code is a piece of `compactFrameHtml`, found through
  `compactWithPlaces`; a frame is parsed once per answer (500 KB: about 25 ms).
  An id written by hand counts as much as one of six letters (`holderOf`, `elementIds.ts`). Things under the ink that
  share one, of either kind, each take their own as the drawing is saved (`tellApart`, `actions.ts`), but for an id that
  a film moves. An older drawing on one of several gives code only while its frame is unchanged and one alone looks like
  it. As a frame changes, `noteIds` writes on each drawing whether its thing had the id for itself (`idWas`): the last one
  left with a shared id may be another, so it gives no code. A drawing may come after the change: made offline, brought
  back by an undo, or kept for its author. So every write of a frame keeps which ids were on several things, and until
  which version (`sharedIds.ts`, in memory), and `tellApart` and `keepVersion` ask it. The tab says too that it saw the
  id on several things (`idWas`, `alike`), for a server that started again meanwhile and for a copy that a script of the
  page made, which the HTML does not have. For a frame that changed before that was written, the history of the frame
  says it (`withoutDoubt`, `designsAround`); it files no state inside a burst. Where a comment is comes from
  `shared/commentPlace.ts`: `commentPageId`, `inkOnFrame` and `commentBox`, in the px of the frame with its turn undone,
  as its HTML and its picture are. The page that is rendered for the pictures says where a clicked thing is now, as the
  frame does in the browser. `frameChanged` is for a new design (HTML or size): a new place, turn, page, name or status
  takes the version of the open drawings along (`keepDrawings`), and `keepVersion` does it for one that comes late or is
  brought back. That is in memory (`stampedVersions`): after a start, a drawing that comes from before such a change says
  that the frame changed. A click that came after its thing had left has no `elementId`: it keeps its point and, in
  `targets`, the words of the thing, so `isLost` is true and nothing is looked for in the code. Tests: `agentPlaces.test.ts`, `reviewTools.test.ts`, `frameCode.test.ts`, `mcp-comments.test.ts`,
  `cli/test/wait.test.ts`, which also runs the first `wait` published (`cli/test/firstWait.ts`).
- A deleted frame comes back under its id. Undo sends it (`POST /api/canvases/:id/frames`, edit role) and
  `actions.recreateFrame` takes it when it looks like one of ours, no frame has it, in memory or in the database, and no
  other canvas keeps anything under it (`isFrameIdFree`); else the frame gets a new one, nothing says why, and
  `remapId` moves the undo steps to it. No agent can ask for an id. The activity has a line for every deleted frame, so
  the id of one goes to no other canvas. A new table that keeps a frame with its canvas goes into
  `persist.frameIdIsTaken`. Its sliders keep who set them and what is asked (`givenBack` in `createFrame`), which a copy
  does not. A copied canvas gives a new id to the reference of a frame that is gone.
  `bringCommentsBack` then gives the room the frame's comments with the ordinary `comment` message: no event, no email,
  no line of activity, no run. A request that no agent had begun gives its task back when the frame is deleted
  (`giveBackWaitingTasks`, to the account that paid), and comes back stopped (`FRAME_WAS_GONE_REASON`, written in its
  row): Retry asks again and spends one. `holdTask` writes down who paid, and every way to ask a role calls it. Words
  that were not finished tell nobody while the frame is gone, and start their two minutes again when it is back
  (`startRest`). Meanwhile the words cannot be changed, and a comment in the bin cannot be undone: the answer is
  `gone: 'frame'` (`lostPlace` in `server/actions.ts`). The writes of one frame, its deletion among them, go one after the other (`inFrameTurn` in
  `server/db/persist.ts`), and undo waits for the answer to the deletion. Tests: `history.test.ts`,
  `comments.test.ts`, `frameComesBack.test.ts`, `frameComesBackBrowser.test.ts`.
- The page before each comment an agent does: `noteHtmlChange` and `createFrame` ask `commentInHand` which comment a write
  is for, `server/runFrames.ts` (`keepBefore`, `solvedByAgent`, `beforesKept`) keeps it, `server/agentSteps.ts` says whether
  the agent did anything between two comments, and `pageBefore` (`server/db/persist.ts`) reads it
  ([runs.md](runs.md#the-page-before-each-comment)). An agent's answer waits for these rows, and for no other version.
- Diazo does the comments of a run one at a time, the oldest first (`takeAgentCommentsFor` claims them in that order, each
  with a later `claimedAt`, which is saved). For each one it says in the thread what it changed (`reply_to_comment`), then
  closes it (`resolve_comment`, which refuses a comment the run took while its thread has no answer of Diazo). Nothing closes
  one for it. Before the run ends, the agent is told once which ones it left open (`leftOpenNote`); then
  `settleComments` marks what is still open as failed, with the reason, once in the thread, for a Retry. The run
  itself ends as its loop did, and costs the same. `commentInHand` (`server/actions.ts`, over `shared/agentWork.ts`)
  says which comment an agent is on, Diazo or an outside one. In a run, a resident `@mention` in the agent's words
  becomes a plain name (`replyInThread`), so it cannot queue itself. A question the agent needs answered first is
  `reply_to_comment` with `choices` ([runs.md](runs.md#a-question-about-a-comment)), and two ideas for one thing are the same with
  `ideas` ([runs.md](runs.md#two-ideas-to-choose-from)). A change that is not possible is `resolve_comment` with `not_done`
  ([runs.md](runs.md#an-ask-is-one-run)): `leftOpenNote` and `settleComments` leave that comment alone. "Say it again" writes
  the name in the field of the thread as a pick of the list does (`name` of `useMentionPicker`), so what one sends is an ask by
  a name. MCP agents have had the same two tools all along. Tests:
  `residentComments.test.ts`, `agentWork.test.ts`, `agentToolParity.test.ts`.
- People and agents are named the same way (`shared/personMentions.ts`): `@` and the whole name, matched without case,
  longest name first. `namedPieces` is the one function that says who each name is, for the page and for the server:
  a person, an outside agent, or Diazo and a role. A pick wins. Without one a person comes before an agent of that name, and an
  outside agent before a role. A name several people share goes to the ones picked, and to nobody otherwise. The picks
  go in `mentions`, beside the text: ids of people, and `agent:` with a name. The text is the whole record:
  after a reload the pick is gone.
- Typing `@` in the window for two words, a reply or the Comments panel opens the list (`src/components/MentionPicker.tsx`
  has the keys, `MentionList.tsx` draws it, `src/lib/mentionList.ts` says which lines it has). The people are those
  the canvas is shared with (`GET /api/canvases/:id/people`, `server/canvasPeople.ts`: owner, members, workspace members,
  banned accounts left out, names only). For those who may edit, the outside agents follow (`src/lib/knownNames.ts`, as in
  "Ask an agent"), then Diazo and its roles. An agent nobody saw for thirty days has no line until one types its name.
  Agents' own replies keep people's mentions (`withoutAgentMentions`). The
  server resolves mentions on every comment route, `reply_to_comment` (MCP and resident) and
  the words of a drawing, emits them on `comment.created` / `comment.replied`, and
  `server/commentNotifications.ts` emails each mentioned person at once (`mentionEmail`) and
  leaves them out of the two-minute digest. A thread, its pin and its Comments panel row copy a link to it (`src/lib/commentLink.ts`, the same
  `?frame=…&comment=` / `?page=…&comment=` shape as the email's): the canvas opens on the thread,
  on the frame the root is pinned to now, or on the page the drawing is on now. For a solved one, or one that is not here
  any more, a notice says so (below, "A solved comment opens again"). Tests:
  `personMentions.test.ts`, `mentionOptions.test.ts`, `mentionListBrowser.test.ts`, `nameAsks.test.ts`,
  `commentReplies.test.ts`, `commentLink.test.ts`, `commentsPanel.test.tsx`,
  `commentNotifications.test.ts`, `canvasCommentsRoute.test.ts`, `mcp-comments-write.test.ts`,
  `residentComments.test.ts`, `reviewTools.test.ts`.
- A drawing is a comment at once (`shared/reviewInk.ts`, `isMark`: a root comment with ink). In the browser
  `CanvasInk.tsx` takes every press of Mark before the frames do, and holds the strokes that may still be joined
  (`joinsMark`). `markPress` (`src/lib/tools.ts`) says whether a press was a click, a stroke or a dot of the last drawing.
  A click goes through `placeOfClick` (`src/lib/commentMove.ts`), which asks the frame what is there for one second at
  most, then `keepClick`; a press meanwhile, or another tool or page, drops it. The dot of a drawing takes nothing from what `readStrokes` says of its strokes.
  `src/lib/drawings.ts` says what a save holds: the page, its frames and what is under the ink are read when the
  pen is lifted. Each stroke
  keeps what it lies on (`ground` in `ink.strokes`, `src/lib/inkGround.ts`): the frame's runtime says what is
  behind the first thing under it (`doop:ink-elements`), and what is at a point (`doop:ink-ground`) for the pen
  before it goes down and for any other frame the stroke meets. The server drops a ground it does not know. On the
  server `parseMarkInput` (`server/reviewInput.ts`) reads the post, and `actions.addDrawnComment` gives
  the first thing under the ink its id (`ensureElementId`), then goes through `postWritten` like a click. The
  id is a new version of the frame and no change of its design: `carryDrawings` brings `ink.frameVersion` of
  the open drawings along, in memory and, once the frame is written, in their rows
  (`persist.moveDrawnVersion`). `writeWords` and `deleteDrawing` are behind `drawingLock`
  (`shared/comments.ts`): the author alone, until an answer or an agent. Three events stay inside the server
  (`isInternalEvent`): `comment.mentioned`, a name written after the stroke, told at once,
  `comment.deleted`, which takes the drawing out of the mail that waits, and `comment.restored`, which puts it back. `settleCommentedFrame` moves a frame
  in Changes requested to Ready for review with its last open comment. Tests: `reviewInk.test.ts`,
  `reviewTools.test.ts`, `reviewLoop.test.ts`, `drawingHttp.test.ts`, `drawBrowser.test.ts`,
  `inkPinsBrowser.test.ts`, `inkGround.test.ts`, `inkLookBrowser.test.ts`; for the click, `tools.test.ts`,
  `commentMove.test.ts` and `onePenBrowser.test.ts`.
- The words one writes on a comment, drawn or clicked (`src/components/MarkWindow.tsx`). Its author's one place to
  write; answers are written in the thread.
  - `src/lib/commentQueue.ts` saves one comment, and knows neither React nor the network. It holds what its author wants
    and what the server has, and each step is the one request between the two. So only the last words wait behind a
    request, an older save never lands last, and a comment in the bin does not come back. A refusal is not made again
    by itself. A 409 on the id takes another one.
  - `src/lib/commentLine.ts` is the one line they all leave by. New comments go one at a time, in the order they were made;
    new words and bins go beside them. No answer (15 s), a 5xx or a 401 is made again after 1, 3, 8, then every 20 s, and
    at once when the network, the room or the tab comes back. One that misses three times lets the others pass.
  - `src/lib/commentEntries.ts` keeps what the server does not have in `localStorage`, one entry each under
    `doop:comment:<account>:<canvas>:<key>`: the request as it will leave, a number for the order, a version (`v`). It is
    written as the pen is lifted, a second after the last key and on `pagehide`. **A change of its shape takes the next version
    and goes on reading the ones before.** An entry nobody can read shows in the list with its words. Nothing drops one by
    age or by number, nor when a session ends: only the server's answer, its author, "Log out" and the end of the account do.
  - One tab sends an entry, the others show it. Each tab holds a Web Lock with its name (`src/lib/tabs.ts`), so another one
    takes over when it is gone, a crash included. Where there are no locks (no https), a tab that does not answer is gone.
  - A request says whose it is (`x-doop-account`, `shared/accountHeader.ts`). The server answers 401 when another account is
    signed in, so nothing leaves under another name.
  - `src/lib/connection.ts` says whether there is a network: the browser, the last answer to a comment, and the room.
  - `src/lib/logOut.ts` empties the browser of what an account wrote, once the server has logged it out.
  - `src/lib/keptComments.ts` holds the comments one writes, with their queues, and is the only place that knows
    what is not saved: `isNotSent(id)`. They outlive the window and the canvas page. On `pagehide` what is left goes with
    `keepalive`, which a browser allows for 64 KB in all: 10,000 letters take 30 KB at most, and a drawing of more
    than 60 KB that is not sent yet makes the browser ask first. `src/lib/markWindow.ts` says which window is
    open, and `setLeaveGuard` (`src/lib/navigate.ts`) asks before one leaves with words that neither the server nor the browser has.
  - Its things are saved by the same queue, all of them each time: the last save wins, for the things and for the words apart. A
    change sends only what differs, so a word and a thing of one second never wipe each other. Before the first word of
    a click they wait in the window and leave with it. An entry that holds things for a comment that the server has is
    version 2; any other is still version 1, so an older tab reads it.
  - `hasWords` (`src/lib/commentWords.ts`) says whether anything is left once names and spaces are out. A click with
    nothing left is never saved, or is deleted when its window closes.
  - `MAX_WORDS` (`shared/comments.ts`) is the one length, 10,000 letters. Longer words are a 400 with `limit`, never cut. A
    whole comment from an older tab has no limit, as that tab cannot say it.
  - `changes: true` on a click says that its author may still change it, so the browser can ask `drawingLock`. It is only for the
    browser: `get_comments` leaves it out.
  - Undo: `deleteDrawing` keeps the comment five minutes in memory (`UNDO_MS`), with its life, its place and what it had in the
    waiting mail. `POST /api/comments/:id/restore`, for its author, brings it back and tells nobody again; a task that was given
    back is spent again. After a restart, or five minutes, it is a 410. A frame or a page that is gone is a 409 with
    `gone`, on this route and on a change of words, and nothing is saved.
  - Tests: `offlineMarks.test.ts`, `offlineMarksBrowser.test.ts`, `commentLine.test.ts`, `commentQueue.test.ts`, `commentWords.test.ts`, `windowPlace.test.ts`, `thingName.test.ts`,
    `mentionOptions.test.ts`, `markWindowBrowser.test.ts`, `drawingHttp.test.ts`, `comments.test.ts`,
    `commentNotifications.test.ts`.
- When the words of a comment are told. A comment that comes whole is told as it is posted. One whose words
  may still change is saved and shown to the room, and nothing else leaves until they are finished.
  - How the browser says it, one word for every route: `done: false` in the body of
    `POST /api/canvases/:id/comments`, `POST /api/frames/:id/comments` and `POST /api/canvases/:id/marks` says
    that they are not finished. `PATCH /api/comments/:id/mark` takes `{ note, done: false }` for each change and
    `{ done: true }`, with `note` or alone, at the end. Without `done` the words are finished, as from an older
    tab. `{ read: true, targets, snippet, sketch, refs }` says what a drawing is on, from a frame that answered
    late, and changes no word. One that has its things, or is a sketch, stays as it is, and its frame too. `mentions` holds who was picked in the list of names. An answer always comes whole.
  - `server/commentLife.ts` is the state, pure: what each step (changed, finished, interrupted) sends.
    `server/commentWords.ts` does what takes time, the names and the meter, one telling at a time for a comment.
    `actions.writeWords` and `tellWords` write it down. Names read in older words are dropped (`change`).
  - The clock is `DOOP_COMMENT_REST_MS`, two minutes after the last change; only a test sets it. It goes with
    the comment, its page and its canvas. An answer, Solve and an agent that takes the comment end the wait, and
    `comment.created` leaves before their own event (`endWait`). Solve asks no role.
  - The row remembers, in the `intent` column of `comments` (`life:{…}`), which only a mark of an old review
    used: whether the words wait, whether `comment.created` left, who was told, and the agent they asked last (`asked`):
    only another name asks again (`requestAfter`). A stop of the server tells
    nobody; the next start waits two minutes again. A comment without this note was told when it came.
  - The name of an agent is only a word when the author cannot edit, by the rights of the moment it leaves. What a name
    asks for, and whom: [runs.md](runs.md). With no
    task left the comment is saved, and the answer is a 403 `resident_limit` with `used`, `limit` and `comment`.
    `get_comments` gives `unfinished: true` while the words wait, and `at` is the moment a role was asked when
    that came after the comment (in memory; an ask has `sent_at` of its own).
  - The browser may choose the `id` of a comment, 8 to 32 letters, figures, `-` or `_`. `once`
    (`server/commentWrites.ts`) looks for it in memory and in the database. Sent again by the same person on the same
    canvas, the answer is the comment as it stands. Taken by anything else it is a 409, and deleted a 410.
    `persist.writeComment` is the second lock: it writes over a row of the same person on the same canvas only.
  - Tests: `commentLife.test.ts`, `commentNotifications.test.ts`, `comments.test.ts` (over the real server, with
    a mailbox and a webhook receiver in `post.ts`), `mcp-comments.test.ts`, `drawingHttp.test.ts`,
    `canvasCommentsRoute.test.ts`.
- When a comment is written, and what a refusal says. A browser that lost its network sends late, and may send twice.
  - Seven requests are answered once the database has done what they ask: the three that make a comment (above),
    `PATCH` and `DELETE /api/comments/:id/mark`, `POST /api/comments/:id/restore` and `POST /api/comments/:id/open-again`. The order is written, told,
    answered (`actions.postWritten`, `server/commentWrites.ts`). When the database refuses, the answer is a 503,
    nobody heard of anything, and a task that was spent is given back. A row that it would refuse every time is a 400.
    Everything else on a comment is written behind its answer, as before: an answer in the thread, Solve, a pin that
    moves, a claim.
  - A request has its answer after ten seconds at most, a 503, also when the session cannot be read (`answerInTime`,
    `server/commentAnswers.ts`). The work goes on, and the same request sent again finds it.
  - The requests about one id are served one after the other (`inOrder`), so the last one said is the last one written.
    Sent again, a request whose write was refused is written again (`persist.commentStored`), also when memory has the
    comment. Somebody who answers while new words are written wins: the words stay as they were, and the author gets a 409.
  - The database may write a comment and lose its connection before it says so. The browser hears a 503, and nobody was
    told. Sent again, the comment is made then (`isUntold`). Its author may bin it instead: the row is emptied before
    the 200 (`findUntold`, `removeUntold`), and Undo brings it back, told then for the first time. `PATCH` of its words
    is a 404 until it is sent again: a browser sends the whole comment as long as it has no answer to it.
  - `DELETE` of a comment that is not here is a 200. One that arrives after its own deletion is a 410: the row of a
    deleted comment stays, empty, as an answer to itself (`parentId` is its own `id`), which no list keeps, so a restart
    remembers it too. For an id that never came, the server remembers the newest thousand, in memory, until its author
    asks to undo.
  - `at` is the moment a comment is told. When a newer one was told while the database wrote, it takes a later moment,
    so `diazo wait`, which wakes for what is newer than the last thing it saw, never misses it.
  - `why` stands beside the sentence of a refusal (`shared/commentRefusals.ts`). The older fields stay: `gone`, `lock`.

    | `why`      | When                                                                   | Status   |
    | ---------- | ---------------------------------------------------------------------- | -------- |
    | `frame`    | The frame it is about was deleted                                      | 404, 409 |
    | `page`     | The page was deleted, and it is on no frame                            | 400, 409 |
    | `access`   | This person may not comment on this canvas, or there is no such canvas | 403, 404 |
    | `answered` | Somebody answered, so its words stay and it cannot be deleted          | 409      |
    | `agent`    | An agent has it                                                        | 409      |
    | `solved`   | It is solved                                                           | 409      |

    No `why`: words that are too long or a bad request (400), signed out (401), a deleted comment (404 or 410), an id
    that is taken (409), somebody else's comment (403 with `lock: 'author'`), no task left (403 `resident_limit`, and
    the comment is saved), too many requests (429), a database that refuses (503).

  - Strokes may come in the pixels of their frame, its turn taken out, as `ink.local` keeps them: `strokesIn: 'frame'`
    with `frameId` and `frame: { updatedAt }`, the version the pen was on. `parseMarkInput` puts them where the frame is
    now (`inkNow`), on the page it is on now. Without it the strokes are points of the canvas, as before. A frame that is
    gone refuses the first and not the second, which has a place on its page. The browser sends the first for a drawing that
    comes late (`lateBody`, `src/lib/keptComments.ts`): tried once already, kept by a page before, or two seconds behind others.
  - `ink.frameVersion` is the browser's, and never above the version of the frame. A click has none.
  - When its thing left the frame, or something else stands in its place, the comment is saved on the frame, at its
    point. `snippet` keeps the HTML the thing had, and the first of `targets` its tag and its words, for a click too,
    with no `elementId` and no `selector`. The page a comment names does not count when its frame is there.
  - Tests: `comments.test.ts` (a process that is killed, on a database that refuses), `reviewTools.test.ts`,
    `commentNotifications.test.ts`, `commentAnswers.test.ts`, `drawingHttp.test.ts`.
- A solved comment opens again: `POST /api/comments/:id/open-again`, for whoever may comment. The id of an answer stands for
  its comment. The answer is the comment, once the database has it.
  - `openAgain` (`server/actions.ts`) opens the comment and the answers that closed with it: the same person, within 250 ms
    (`closedWith`, `shared/comments.ts`). Solve writes one moment on all of them, and one that is always later than an answer
    the same person solved before. The 250 ms are for the rows of before, whose moments differ by a few.
  - It takes away `reviewId`, `forAgent`, `targetAgent`, `claimedBy`, `claimedAt`, `failedAt` and `failureReason`, so no
    agent finds it, also after a start. An agent of Diazo that still works on it says nothing there and solves nothing. An
    outside agent may still answer and solve, as on any open comment.
  - It sends no event: no webhook, no email, no run, no task. The status of the frame stays, and the activity gets one line.
    Its life keeps who was told and who was asked (`closedAt`): words changed after tell only a new name.
  - Memory has one decision for a comment, however often it is solved (`remember` in `server/actions.ts`). It has the id of the
    comment, and its text is the words that asked, then those that were added, one under the other. One from before has an id of
    its own, and is told by its words. What a button writes (`shared/buttonWords.ts`) is never kept.
  - On an open comment it changes nothing. `whyStaysSolved` says why one cannot open: `gone` is `frame` or `page` (409), or
    `comment` (404), which is also one solved so long ago that the server let it go. The browser asks through
    `src/lib/openAgain.ts`, and `OpenAgainButton` is the button.
  - A link (`src/lib/commentArrival.ts`) is read once, when the canvas and its comments arrive, in one message. A guest is sent no
    comment, so the page asks the room: `comment:standing` with an id, for whoever may look, answers `open`, `solved` or
    `gone`, and nothing else. A comment of another canvas is `gone`. Without an answer the page says nothing.
  - Tests: `openAgain.test.ts`, `comments.test.ts`, `commentLink.test.ts`, `commentsPanel.test.tsx`,
    `openAgainBrowser.test.ts`.
- `POST /api/comments/:id/once-more`, for who can edit, on what an agent solved: "Do it another way" with no `text`, or "Say one
  more thing" with `text` and `mentions` (`askOnceMore`, `server/commentAgain.ts`). In one step the comment opens again, the words
  are one's answer, and the agent that solved it is asked, or the one that the words name.
  - The database has the ask and the open comment in one write (`saveAsk` with `opens`), before anybody hears of it. With no
    task left it answers 403 `resident_limit`, and 409 when the comment is open already or a person solved it: it stays as it
    was. Sent again with the same words while the agent has not come, it is the same request, at no task.
  - It is asked as by a name: the frame keeps its status, `comment.replied` leaves, and `diazo wait` wakes.
  - Tests: `reviewLoop.test.ts`, `openAgain.test.ts`, `solvedPinBrowser.test.ts`.
- What a stroke or a click means is found in `shared/strokeWords.ts`. `readStrokes`
  and `readClick` take the ink, the zoom and the things under it (`StrokeThing`: each field says how the page
  reads it, and what is lost without it) and give facts: small JSON, with no box and no place. `personWords`
  (English, Portuguese) and `agentWords` make the words from the facts alone, and `parseFacts` reads facts
  from anybody, or from a later version. When it is not sure, the facts hold the name of the thing and no
  more. Tests: `strokeWords.test.ts`, on strokes kept in `tests/fixtures/strokeWords.json`.
  - The page is measured once, when one draws, clicks, or drags a pin to another thing
    (`src/lib/frameThingsRuntime.ts`, in the answers to `doop:ink-elements`, `doop:probe` and `doop:locate`), and
    `src/lib/frameThings.ts` reads that answer field by field. A frame that does not answer gives no facts.
  - The facts are saved on the first of `targets` (`facts`, `shared/commentFacts.ts`). A move has `goes` beside them:
    the thing it goes over or under, by id or by path, with its box, its tag and its words that day. What moves is
    the first target, so it is the one that gets the id. The whole page, or a shape alone on the canvas, is a target
    on `body` (`isWholeFrame`), which never gets one. No migration: `targets` is JSON.
  - The server keeps the fields it knows (`server/reviewInput.ts`: `parseMarkInput`, `parseClicked`), writes the
    names of the frames itself, and drops what is false. A bad fact never refuses a comment. A pin that is dragged
    loses its facts and takes those of its new thing; its answers have none.
  - Several things in one comment (`shared/commentThings.ts`, on both sides): `targets` in the order they were picked, all of
    one frame. The first has the facts of the whole (`many`, with `together`), and each keeps what was said of it (`alone`) and where
    it was clicked (`click`). `thingsOf` reads them, `toggled` adds or takes out, `gathered` writes them back.
    `PATCH /api/comments/:id/mark` takes `targets`, the whole list, from the author, under `drawingLock`; `saveThings`
    (`server/commentWrites.ts`) gives each new thing its id in one write of the frame, which stays when it is taken out. An
    agent reads each one, and they share the 2,000 characters of code that one comment gives (`sharesOf`). Tests:
    `commentThings.test.ts`, `canvasComments.test.ts`, `commentThingsHttp.test.ts`,
    `drawingHttp.test.ts`, `onePenBrowser.test.ts`.
  - Words are made each time somebody reads: `wordsOf` in the browser, `shownToAgent` for an agent (`shows` in
    `get_review` and `get_comments`). A stroke that only is on a thing (`mark`) is told to an agent by `whatWasDrawn`.
  - The line round what the open comment is about: `useOpenAbout` (`src/lib/openAbout.ts`) lists the things, frame by
    frame, from `targets`. `AboutLines` gives the list to the document of its frame (`doop:about`), which says where
    they are, and again when one moved (`doop:about-at`, `src/lib/frameAboutRuntime.ts`). It watches what
    `doop:things` watches, and nothing while no comment is open. Nothing is written in the document, so no export,
    thumbnail or screenshot has the line. `useFrameLods` prefers these frames, so that they stay documents on the
    screen. Tests: `openAbout.test.ts`, `markWindowBrowser.test.ts`.
  - Tests: `strokeWordsBrowser.test.ts`, `frameThings.test.ts`, `aboutComment.test.ts`, `reviewTools.test.ts`.
- What a sketch is made of is found the same way in `shared/sketchWords.ts`: `readSketch` counts the photos, the lines and the buttons in the largest closed stroke,
  `personSketch` and `agentSketch` say it, and `parseSketch` reads facts from anybody. When one stroke is
  something else, there are no parts. Tests: `sketchWords.test.ts`, on `tests/fixtures/sketchWords.json`.
- A sketch is a drawing with `ink.sketch` and no target (`shared/sketch.ts`; `isSketch` is the one place that says it). No
  migration: `ink` is JSON.
  - `beginsSketch` says it once, when the frame has answered what is under the first strokes. Then it stays one. Its box is in
    its strokes, never saved beside them: `sketchBox`, the largest closed stroke, in the px of the frame. So it grows only
    with a larger closed stroke, and the browser, the server and an agent have the same.
  - `sketchToJoin` (`src/lib/joinSketch.ts`) says which stroke joins the open one: less than `SKETCH_GAP_PX` (24) from the box
    on the screen. What a press that stays still does there is in `markPress`.
  - Its parts are read again with each stroke. So is what is just above and just below it (`placeOnPage`): the page is asked for
    all it has at the width of the box, whatever its height. A `fixed` thing has no place there. What was read with the last
    stroke stays when the page changes, and `frameChanged` says that it did.
  - The queue knows how many strokes its author drew and how many the server has (`draw`, in `commentQueue.ts`). A save sends
    all of them in `ink`, on `PATCH /api/comments/:id/mark`. The server keeps the saved ones as they are and puts the new ones after
    (`server/sketchInk.ts`, `saveStrokes` in `server/commentWrites.ts`), so a request that comes twice adds nothing. What it
    refuses for good begins another comment in the browser (`takeBack` in `keptComments.ts`).
  - `sketchBrief` (`server/sketchBrief.ts`) is what an agent reads of one, the same in `get_review`, in `get_comments` and in
    what the resident agent is told (`describeCommentAnchor`).
  - Tests: `sketch.test.ts`, `sketchInk.test.ts`, `commentQueue.test.ts`, `offlineMarks.test.ts`, `sketchHttp.test.ts`,
    `reviewTools.test.ts`, `markSketchBrowser.test.ts`.
- An ask (`shared/asks.ts`, `server/commentAsks.ts`): a person asks one agent for some open comments. `askAgent` makes one
  and `whoHas` reads who has a comment (`actions.standingOf` on the server); a new screen or route goes through these
  two. It is a row of `reviews`, told apart by `isAskId`, with no column of its own. `persist.saveAsk` writes it with its
  comments in one transaction, in the turn of each comment. The work and its payer are those of `requesterOf`: the person
  who asked, else the author. What agents are told of it: [runs.md, Outside agents](runs.md#outside-agents). Tests:
  `commentAsks.test.ts`, `reviewLoop.test.ts`, `externalRunsHttp.test.ts`, `cli/test/wait.test.ts`.
- "Ask an agent" (`src/components/AskAnAgent.tsx`, `src/lib/askAgent.ts`) makes one from the Comments list. `askableComments`
  says which comments, for the number, the request and the copy, and is read again at the press. `outsideAgents`
  (`shared/outsideAgents.ts`) lists the outside agents of a canvas from their runs and from who is here: name, here or
  not, when it was last at work, who connected it, whether it drew a frame. The list a card waits for uses it too. The room holds the
  latest runs alone, so `GET /api/canvases/:id/outside-agents` (editors) reads the older ones. `comments:unfinished`, and
  `unfinishedComments` in `init`, tell the room which comments are still being written, and never a guest. Tests:
  `commentsPanel.test.tsx`, `askAnAgentBrowser.test.ts`, `externalRunsHttp.test.ts`.
- Reviews are from before. `reviewMarks`, `claimMarks` and `settleReview` stay
  (`server/actions.ts`), for the ones already sent; nothing sends one. `POST …/reviews/:reviewId/send` tells a tab opened before the change to reload. The marks
  of a draft are read as open comments, and nothing is written for them when the server starts. Tests:
  `oldReviews.test.ts`.
- Where a comment is (`commentPlace` in `shared/commentPlace.ts`): its page, its point and its ink now, from the frame
  it is about. The pin, the ink, the camera, the link, the list, the count and the frames an agent draws all ask it
  (the browser through `placeOf`, which adds what the frames said of their things). Ink is kept twice: `strokes` in
  points of the canvas, as drawn, and `local` in the axes of the frame, with the frame's `turn` that day; the second
  gives where it is once the frame moved. A stroke follows the frame under its start, else the one under its end.
  A drawing from before December 2026 has no `turn`: `settledInk` gives it the one its frame has when the server
  starts, and the row is written just before that frame is turned or resized (`saveTurns` in `server/actions.ts`).
  Tests: `commentPlace.test.ts`, `oldReviews.test.ts`, `inkPinsBrowser.test.ts`.
- The pins are one layer in `.world` (`CommentPins.tsx`), and each keeps its size through `--zoom`, so the camera draws
  none of them again. The thread (`ThreadWindow.tsx`, `src/lib/openThread.ts`) and the window for two words share one
  hook for their place (`src/hooks/use-window-place.ts`). What is typed and not sent is in `src/lib/threadDrafts.ts`.
  A quarter of a second after the last move, `useWholePixels` (`src/lib/wholePixels.ts`) writes where the camera rests on
  the layer, once, and CSS moves each pin by a part of a pixel. `PinTip.tsx` asks `placeTip` (`src/lib/tipPlace.ts`) for
  the place of the tip.
  Tests: `pinLayerBrowser.test.ts`, `inkPinsBrowser.test.ts`, `aboutComment.test.ts`, `tipPlace.test.ts`.
- Comment pins move by drag (`src/lib/commentMove.ts`, gesture in `CommentPins.tsx`): anyone who may
  comment drags a thread's root pin; a ghost rides the pointer in the layer of the pins. The pin of a drawing stays on its ink.
  On release the drop point is resolved in order: the topmost visible frame under it is probed
  (`doop:probe`) for an element, else the frame as a whole at that design point, else the canvas
  at that world point, so a thread changes kind either way (element → canvas comment and back).
  `PATCH /api/comments/:id/anchor` (comment role; `CommentAnchorInput` in `shared/comments.ts`)
  re-anchors the root and its replies together and broadcasts each; a drop on the same anchor
  sends nothing, Esc mid-drag puts the pin back. A drawing is refused while its thing is there and off every frame;
  put on another thing, it has `ink` and `frameId` both (`isPointedAgain`) and is a click for whoever draws or reads it. Tests: `commentMove.test.ts`,
  `canvasCommentsRoute.test.ts`, `elementIds.test.ts`, the drag case in `drawingGeometryBrowser.test.ts`.
- Components (`.workflow/specs/components.md`): a main is an element marked `data-doop-component`; an
  instance is full markup marked `data-doop-instance`, so frame consumers need no changes. Every
  frame write passes `prepareFrameHtml` (`server/components.ts`): `<doop-use>` expands, a changed main
  becomes a revision, instances reconcile against the revision they were rendered from
  (`server/componentEngine.ts`) and upgrade. `actions.propagateComponents` carries a change across the
  canvas. The components pass runs first on every write, then `withLibraryFaces`, so an expanded
  `<doop-use>` naming a library family gets its face. Agents read and write the short form
  (`get_frame`, `edit_frame_html`); tools live once in `server/componentTools.ts` for MCP and the
  resident agent. A resident call to a component or design-library tool, or `screenshot_component`,
  is checked against that same zod shape before its handler runs, as MCP's SDK checks it
  (`checkedInput` in `server/resident.ts`): a wrong type, a missing parameter or a value past its
  bound is refused with what is wrong, null for an optional parameter counts as not given, and
  parameters the shape does not list are kept. The speech and Blender tools check their shared
  shape in their own runners, and the registry tools (`server/tools/`) theirs before the handler
  runs; the resident-only tools with a hand-written JSON Schema are not checked. Tests:
  `residentToolInput.test.ts`. `src/lib/components.ts` and `ComponentsPanel.tsx` (the Components
  part of Assets, in the left column) / `ComponentSection.tsx` are the editor's side. A component is renamed from its card's menu
  or a double-click on its name there, or from its main's Layers row (`renameComponent`; instances are
  linked by id, so they follow); an instance's row is not renamed on its own. Stored in `components`
  (migration `0052_components`). Tests: `components.test.ts`, `componentsEdgeCases.test.ts`,
  `componentTools.test.ts`, `componentsRoutes.test.ts`, `componentsBrowser.test.ts`.
- AI library curation (`shared/libraryCuration.ts`, `server/libraryCuration.ts`,
  `server/libraryCurationApply.ts`, `server/libraryCurationRoutes.ts`, spec section "AI curation"):
  several source canvases become ONE proposed library. Gathering reads frames one at a time
  (`renderableFrame`), drops section/title/index frames by the source's rules, folds duplicates
  (`htmlSignature`, or label + text across sources) and groups a family's cards. The person's own
  account (`accountTurnModels` in `server/agentModel.ts`: default connection, else the first one on;
  never the server tier) proposes the tree (`parseTree`: three levels, cleaned names, capped
  leaves; one retry, else `heuristicPlan` from the tidied page names) and its small tier files 60
  items a call, three at once (`parseAssignments`; retry, split, second pass, then unclassified;
  400 calls at most). Jobs live in `library_curations` (migration 0068, one JSON document), resumed
  at boot. Review edits are pure (`editPlan`), the view is `planView`. Apply makes a new canvas,
  pages named by category path (the page rule reads them back), shelf-packed copies, then
  `createLibrary`; recorded per copy, idempotent. REST `/api/library-curations`; tools
  `start_library_curation` / `get_library_curation`. "Start empty": `POST /api/libraries/new`,
  `POST /api/libraries/suggest-categories` (`suggestCategories`). Tests: `libraryCuration.test.ts`,
  `libraryCurationApply.test.ts`, `libraryCurationHttp.test.ts` (real server, the owner's Claude key on a
  stub Messages API via `ANTHROPIC_BASE_URL`), `libraryCurationTools.test.ts`,
  `libraryStartEmpty.test.ts`, `curateLibraryUi.test.tsx`, `newLibraryUi.test.tsx`.
- Library duplicates (`shared/libraryProvenance.ts`, `server/libraryDuplicates.ts`): items carry
  `source_key` (normalised page URL from `doop-import-source` / `data-doop-source-url`) and `origin`
  (`data-doop-origin`, written on every import and curation copy) in `library_items` (migration
  0069). `findDuplicates` checks candidates against every library the person can use: same-url,
  same-content (origin, or the family hash under that library's rules), similar (word Jaccard ≥
  0.8). `runImport` leaves matches out (`report.duplicates`) unless `force` / `asVariantOf`; `POST
/api/libraries/check` and the read-only tool `check_library` answer "do we have it?". Tests:
  `libraryDuplicates.test.ts`, `addToLibraryUi.test.tsx`.
- Design libraries (`.workflow/specs/design-libraries.md`, plan in `.workflow/archive/design-libraries/tasks.md`):
  a canvas is a library when it has a `libraries` row (migration 0066: `libraries`, the rebuildable
  projection `library_items`, the curation `library_item_meta`), mirrored on `canvas.library`
  (`LibraryInfo`) and broadcast as a `library` room message. `shared/library.ts` (types,
  `effectiveItem`), `shared/libraryIds.ts` (the id grammar, `splitFrameName`, `parentIdOf`),
  `shared/libraryRules.ts` (`LibraryRules`, presets `blank` and `sheets`, strict parser),
  `shared/librarySearch.ts` (the in-memory index: BM25 over weighted fields, prefix and one-edit
  matching, filters, facets, families). `server/libraries.ts` keeps the rows and is the one gate
  (`libraryRole`: read / curate / manage, on top of `canvasRole`, which is not changed);
  `server/libraryExtract.ts` reads one frame's items over parse5 (`server/libraryDom.ts`, a small
  selector engine for rule selectors); `server/libraryIndex.ts` keeps the projection in step
  (full runs 50 frames at a time through `store.renderableFrame`, resumed at boot; one frame 1.5 s
  after `store.onFrameWrite`; the search index built on first use, dropped after 10 idle minutes).
  Two passes: the static one reads the HTML (no browser); the rendered one (`renderedPass`, at most
  2 background pages, 1.7 s for late scripts) runs `shared/libraryCollect.ts` in the headless page
  to read a scripted sheet's variants and every item's box. Variants only the page shows carry an
  `r:` hash and are kept across static reindexes until the next rendered pass.
  Item images: `GET /api/libraries/:id/items/:itemId/thumb.jpg?v=<tag>` (`server/libraryThumbs.ts`),
  the tag a digest of `THUMB_VERSION`, the item's hash and its box, stored under
  `lt/<canvasId>/<safe id>-<id digest>-<tag>.jpg` (storage's key check admits that one folder) and
  served immutable for its tag. What it shows (`server/libraryThumbClip.ts`,
  `server/libraryThumbRender.ts`): a page probe (source string) finds the item's element (box,
  `data-doop-id` or anchor; no box pictures the frame) and walks down past text-only rows naming
  the item and short caption rows to the demo; the viewport widens when the demo lies past it (a
  card cut from a wider sheet); fonts, a settle (1.8 s background, 1.2 s interactive), a pointer
  brought to the demo's centre, CSS and Web Animations moved past their first frame; then sharp
  trims the demo's own background (corner colour, edge band ignored) and frames the rest at 4:3
  on it, 640x480 JPEG. A key being rendered is one shared promise; the items of a frame render on
  one page. The prewarm (`server/libraryThumbQueue.ts`) renders what storage lacks
  (`hasObject`) after an index run settles (`onLibraryIndexed`: full run and its rendered passes)
  and at boot: one job per library, gallery order first, at background priority across every
  library (`RENDER_BACKGROUND_CONCURRENCY`, default 2, always below `RENDER_CONCURRENCY`), a busy
  renderer waited out; progress rides on `LibraryInfo.thumbs` (`{ ready, total, running }`).
  The route's `requestThumb` awaits a render in flight or renders at interactive priority, a few
  at once, else 503 with Retry-After 2 (10 when the renderer itself is busy); 404 when the frame
  is gone. `ItemThumb` fetches only while on screen, six at a time (`src/lib/thumbLoader.ts`),
  shows a skeleton, retries a 503 after Retry-After with backoff (five tries) and crops the frame
  preview only on a real failure; the gallery polls "Preparing previews · N / M".
  `scripts/library-thumb.ts` renders one item from an HTML file, before and after. Tests:
  `libraryThumbs.test.ts`, `libraryThumbQueue.test.ts`, `libraryThumbClip.test.ts`,
  `itemThumb.test.tsx`.
  Two insert paths, one block (`shared/libraryBlock.ts`, `data-doop-ref` / `-ref-lib` / `-ref-rev`):
  ⌘F snapshots in the browser's preview iframe; the gallery and agents call
  `POST /api/libraries/:id/items/:itemId/insert` (`server/librarySnapshot.ts`), which runs the same
  preview runtime and snapshot (`shared/findPreviewRuntime.ts`, `shared/librarySnapshot.ts`) in the
  headless browser, or, without one, reads the element by parse5 and keeps the frame's `<style>`
  blocks whole under the scope (`fidelity: 'static'`). Either is one ordinary design write.
  The gallery (`/libraries`, `/l/<id>`, `/l/<id>/i/<item>`: `src/pages/Libraries.tsx`,
  `src/pages/LibraryPage.tsx`, `src/components/library/*`, view in the URL via `src/lib/libraryQuery.ts`,
  a windowed grid through `src/hooks/use-windowed-grid.ts`) and the Libraries part of Assets
  (`LibraryPanel.tsx`, shown once the person has a library; its pick is kept per browser under
  `doop:library-panel`).
  Rules live on the library row (`libraries.rules`, versioned, read through `parseLibraryRules`); only
  a manager (`canManageCanvas`) changes them, from the gallery's Settings sheet
  (`LibrarySettings.tsx`, `LibraryRulesForm.tsx`: one card per rule group, a dry run of the edited
  rules 400 ms after the last edit), and a change bumps `rules_version` and reindexes.
  Agents write to a library through `import_to_library` and `set_library_item` only while
  `AGENT_LIBRARY_WRITES` is true (the default; false answers with the same "curated by people"
  refusal as `AGENT_GUIDELINE_WRITES`), with the curate role, and a resident run only on the library
  it works on; no tool changes rules, visibility or whether a canvas is a library.
  REST under `/api/libraries` (`server/libraryRoutes.ts`, 30 searches per 10 s per account; never
  `store.load`); agent tools in `server/libraryTools.ts`, registered for MCP and the resident agent
  under the same names. ⌘F's Library scope (`src/lib/findLibrary.ts`, `src/lib/findRows.ts`,
  `src/components/find/FindResultList.tsx`) and File → Turn into a library
  (`src/components/library/ConvertToLibraryModal.tsx`). ⌘F everywhere (`GET /api/find`) and MCP
  `find_in_canvas` without `canvas_id` answer a library from its index (`findInLibrary` in
  `server/libraryQueries.ts`: its items as `name` hits carrying `item`), so a search across canvases
  never loads a library's frame HTML; other canvases are searched as before (`canvasFindEverywhere.test.ts`).
  `scripts/pull-library.ts` copies a library canvas between two instances over their `/mcp` (agent
  keys from `DOOP_FROM_KEY` / `DOOP_TO_KEY`, the source only read, `/a/` assets re-uploaded,
  resumable; `scripts/README.md`, `pullLibrary.test.ts`).
  AI descriptions (`server/libraryDescribe.ts`, migration 0067): off per library until a manager
  turns on Settings → "Describe thin items with AI" (`libraries.describe_items`; while off no model
  is called). Then each item whose description or tags a person left empty gets one vision call on
  its thumbnail, paid by the library canvas's owner as an image description is (`describerFor`:
  their connected model, else the server's; their image-description Off stops it too), at most 200
  a library per UTC day (in memory). Results sit in `library_item_meta.suggested`: searchable at
  once, shown in the inbox with Accept / Dismiss, written as the item's own only when accepted.
  Tests: `libraryDescribe.test.ts`.
  Tests: `library*.test.ts`,
  `librariesHttp.test.ts`, `findLibrary*.test.ts*`, `findRows.test.ts`, `convertLibraryUi.test.tsx`.
- Prototypes (`.workflow/specs/prototyping.md`): interactions are `data-doop-on` /
  `data-doop-action` (or the JSON `data-doop-interactions`) attributes in frame HTML, parsed by
  `shared/prototype.ts`, whose parser the frame runtime inlines by source. `PrototypePlayer.tsx`
  (Play, and the full-page `/c/<id>/proto`) runs them with Web Animations transitions, under the
  desktop tab strip (`--app-inset`), scaled by the viewer's pick (actual size, responsive, fit width,
  fit, fill; `screenLayout`, remembered under `doop:proto-scaling`); the
  Prototype tab and `PrototypeOverlay.tsx` edit and draw them; MCP has `get_prototype` and
  `set_prototype_start`. `tests/prototypeBrowser.test.ts` drives the player in Chromium.
- Motion Studio ("Rostrum", `.workflow/changes/motion-studio-backend`, backend MVP): a page carries a
  composition — duration, fps, output size and tracks (camera keyframes over the world, per-element
  properties, clips, audio, captions; `shared/motion.ts` is the wire contract, `docs/motion-api.md`
  its documentation). `shared/motionRuntime.ts` maps time → frame state as a pure function
  (frame-authored motion blocks first, element tracks override, semi-open clip windows), and
  `shared/motionLint.ts` rejects non-seek-safe markup (MO-* rules: wall clocks, free-running loops,
  unseeded random, CSS animations, GSAP, seek-time network, autoplaying media). Server side:
  `compositions`/`composition_versions`(≤20)/`render_jobs` tables (migration 0071), write-through
  in `server/db/persist.ts`, copy-with-remap on page/canvas duplication in `server/store.ts`,
  actions + broadcasts (`composition`, `composition:playhead`, `render:progress`) in
  `server/actions.ts`, REST under `/api/canvases/:id/pages/:pageId/composition` and
  `/api/renders/:id` (upload sniffs mp4/webm into `/a/` assets) behind the canvas view/edit gates.
  Render jobs are claimable records (`server/motionJobs.ts`): the browser renders via
  MediaRecorder/WebCodecs, or the desktop shell renders deterministically —
  `desktop/src-tauri/src/motion.rs` drives a hidden webview through the page's seek/capture hooks
  and encodes with an allowlisted local `ffmpeg` (`__DOOP_MOTION_RENDER__`, capability
  `motion-render.json`); `src/blender.rs` spawns the disabled-by-default (`DOOP_BLENDER_BRIDGE`)
  allowlisted blender-mcp process and relays server-queued ops behind read/write/render grants.
  MCP tools (defined once in `server/tools/motion.ts` over `server/motionTools.ts`, for MCP and
  the resident): `get_composition`, `set_composition`, `animate_storyboard`, `lint_motion`,
  `render_composition`. Phases 2 to 5 (`feat/motion-backend-next`): transitions, camera presets,
  text animators, `3d` clip sources with a scroll/pointer driver, `scene_media` (speed, cuts,
  beats, transcript, recipe, ducking, captions), `generate_video`, the speech engine
  (`server/speech*.ts`, `desktop/src-tauri/src/speech.rs` — the `diazo-speech` sidecar and the
  Pocket TTS weight mirror are designed, not yet shipped; `docs/speech-mirror.md`), the Blender
  op relay (`server/blender*.ts`, approvals in `desktop/src-tauri/src/blender.rs`), `blender` and
  `server` render targets — the server target renders on the instance's own headless Chromium at
  background priority under 60 s / 1080p / 30 fps / one-per-account caps, off with
  `SERVER_RENDER_DISABLED` (`server/motionRender.ts`) — Lottie and HyperFrames interchange
  (`shared/motionInterchange.ts`, `GET …/composition/export?format=`, `POST …/composition/import`),
  and the motion duel (`POST …/motion-duels`: one storyboard page copied per pick,
  `model_duels.kind = 'motion'`). Tests: `motion.test.ts`, `motionPhase2.test.ts`,
  `motionMedia.test.ts`, `motionHttp.test.ts`, `motionPhase5.test.ts`, `blender.test.ts`,
  `motion::tests`, `blender::tests`, `speech::tests`.
  `render_composition`. `server/storyboard.ts` is the storyboard read `animate_storyboard` adds to
  each shot — the frame's notes (elements labelled mouvement / transition / son / voix off / notes,
  or the English words, by text or by markup) and its animatable elements with `data-doop-id`s
  stamped in one pass through `server/elementIds.ts` `stampElements` and committed like a comment
  stamp (`server/actions.ts` `commitElementStamps`); `set_composition` writes back the `storyboard`
  notes check — noted shots still without an element track, over two fix passes. Tests:
  `motion.test.ts`, `motionHttp.test.ts`, `storyboard.test.ts`, `storyboardAgent.test.ts`,
  `motion::tests`, `blender::tests`.

- Motion Studio UI (`src/components/motion/`, `src/lib/motion/`, contract `docs/motion-api.md`):
  Motion, in the View menu, mounts `MotionTimeline` over the stage for the active page (transport,
  ruler, camera lane, shots, element lanes, one playhead, collaborators' playheads). The room is
  the source: `init.canvas.compositions`, `composition` and `composition:playhead` messages land
  in `src/lib/motion/store.ts` (src/lib/ws.ts); REST answers a page the room has not mentioned.
  `src/lib/motion/contract.ts` re-exports `shared/motion.ts` / `shared/motionRuntime.ts` and
  resolves `token` easings from the CSS custom properties. The player owns the clock: each tick
  calls `frameStateAt`, moves the editor's view (`stageCamera.ts`; reduced motion cuts key to key),
  and sends each page frame its element-track values (`elementCss.ts`) with `--t` and a
  `doop:seek` event through the runtime's `doop:motion` message (an adopted sheet, never saved).
  "Key the camera here" sends `set_camera`; "Animate storyboard" queues a board card asking the
  resident agent to animate every shot per the notes `animate_storyboard` extracts — element
  tracks on the reported `data-doop-id` targets, camera moves, captions, TODO marker clips. Writes
  are `PATCH …/composition`
  ops with `expectedRevision` (409 reloads). Export (`MotionExportDialog.tsx`): `POST …/renders`,
  then `renderInBrowser` (the compositor, `compositor.ts`, paints each frame from `t`: still frames
  rasterised once, frames with element tracks or seek-safe scene markup re-rasterised per frame
  from their HTML with the values and `--t` written in; MediaRecorder records in real time, so a
  slow paint stretches the browser render) or `renderOnDesktop` (`motion_render` drives
  `/c/<id>/motion-render`, `MotionRenderHarness.tsx`, through `__doopMotionSeek` /
  `__doopMotionCapture`), uploaded to `PUT /api/renders/:id/upload`. Limits: camera rotation shows
  only in renders; spring tokens written as `linear()` resolve to linear. Tests:
  `motionStudio.test.ts`, `motionElementCss.test.ts`, `motionTokens.test.ts`.

## 5. Security and Secrets

- better-auth 1.6.26 - authentication: email/password, generic OIDC/SSO, and Google / Microsoft /
  Apple sign-in (social providers, `GOOGLE_*` / `MICROSOFT_*` / `APPLE_*` client pairs; the iOS app
  signs in with Apple natively against `APPLE_APP_BUNDLE_IDENTIFIER`). Configuration and secrets
  (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, provider client IDs/secrets) come from the
  environment (`.env`, documented in `.env.example`); never committed.

- Credentials kept for users are encrypted at rest (`server/secretBox.ts`): `sealedText` columns
  in `server/db/schema.ts` (model-account keys and tokens, integration and GitHub tokens,
  Linear/Slack installs, webhook secrets) are AES-256-GCM sealed on write and opened on read, so
  call sites see plaintext. Keys come from `SECRETS_ENCRYPTION_KEYS` (`id:base64`, first one
  active; dev and tests use a built-in key, unset in production stores plaintext and warns). After
  boot `resealSecrets` (`server/secretBackfill.ts`) seals legacy plaintext and re-seals rows under
  a rotated-out key. Never filter on a sealed column; each write uses a fresh IV. better-auth seals
  social sign-in tokens itself (`account.encryptOAuthTokens`). Sync-key secrets, APNs tokens and
  MCP OAuth tokens stay plaintext (looked up by value). Tests: `secretBox.test.ts`.

- Reading a failed auth call (`src/lib/authError.ts`): only our own API sends a string
  `error.code`, so `authErrorCode` is what `AuthPage.tsx` matches on and `authErrorMessage`
  is what it shows. Railway's edge answers in its own shape whenever it cannot reach the
  container (every deploy restart) — `status`, a NUMERIC `code`, `message`, `request_id` — and
  better-fetch spreads that body into `error`, numeric code and all, so a code match that called
  a string method on it threw inside the submit handler and left the form silent. A code that is
  not a string matches nothing, and such a message (`Application failed to respond`) becomes a
  plain try-again rather than being shown. Tests: `authError.test.ts`,
  `authFormBrowser.test.ts` (the real form in Chromium, against that exact edge body).

- Account deletion: Settings → Your account ends with a Delete account card
  (`src/components/DeleteAccount.tsx`) and the iOS app has the same action; both call better-auth's
  `POST /api/auth/delete-user`, with the password when the account has one (`list-accounts` shows a
  `credential` provider), else on a fresh session. The `beforeDelete` hook
  (`server/accountDeletion.ts`) deletes canvases only that user could reach and leaves the rest.
  Tests: `accountDeletion.test.ts`, `deleteAccount.test.tsx`.

- Sign-in policy (`shared/instanceSettings.ts`, `server/instanceSettings.ts`): instance admins set,
  in Admin → Sign-in, whether visitors may sign up with email and password (off hides the form and
  the `/api/auth/*` mount refuses `sign-up/email` with `SIGNUP_DISABLED`; existing accounts still
  sign in, provider sign-ups are untouched), whether signed-out visitors go straight to the OIDC
  provider (`AuthPage` starts the round trip on mount; never after a provider error, under
  `?manual=1`, or in the desktop shell), and a default workspace every new account joins as a member
  (`joinDefaultWorkspace`, in the user-create hook, or on verification when SMTP is on, like
  invites). One row in `instance_settings` (migration 0050), read into memory at boot;
  `GET /api/oidc-config` adds the public half as `emailPasswordSignup` / `ssoAutoRedirect`;
  `GET`/`PATCH /api/admin/instance-settings` edit it (409 with a `refusal`). Auto-redirect is
  refused until an admin has signed in through SSO, so a provider nobody has proven cannot lock the
  instance out. Env keeps secrets and provider wiring only. Tests: `instanceSettings.test.ts`, the
  policy cases in `authFormBrowser.test.ts`.

- MCP OAuth (better-auth `mcp()` plugin): 1h access tokens, 30-day refresh tokens
  (`MCP_REFRESH_TOKEN_TTL_S` in `server/mcpTokens.ts`). A refresh issues a new refresh token in a
  new row, and `mcpRefreshRotation`, an after hook on `/mcp/token`, moves the old one's expiry to a
  minute later (`MCP_REFRESH_GRACE_MS`, so two processes refreshing on one token file are not
  signed out), after which a copy of it is refused. A daily prune deletes token rows whose refresh
  and access tokens have both expired, but keeps the newest per user and client, since
  `allowance.ts` reads any row as proof an agent once connected. Settings → Agent keys lists the
  clients a person approved that still hold a live token (`server/mcpConnections.ts`,
  `GET /api/mcp-connections`: name from the OAuth application, first connected, last used, the
  token row's `updated_at` touched at most once a minute by `/mcp`), and Disconnect
  (`DELETE /api/mcp-connections/:clientId`) deletes that person's token rows and consent for the
  client, so its next call is refused and reconnecting shows the consent page. Consent
  (`server/mcpConsent.ts`, `mcpConsentGuard`, before hooks ahead of `mcp()`): the plugin's
  authorize shows `/oauth/consent` only on `prompt=consent` and registration is open, so
  `/mcp/authorize` is marked `prompt=consent` unless this person already approved this client for
  every requested scope (`oauth_consent` rows, written when they press Connect), and always when
  signed out; `/mcp/token` refuses a code still awaiting approval (the pending request is stored
  under the consent page's own code), and `/oauth2/consent` approves only for the person who made
  the request. After an email sign-in that resumes an authorize, `mcpSignInRedirect` (after
  `mcp()`) answers the form's fetch with `{ redirect: true, url }` instead of a 302 it would follow
  out of sight, and the auth client navigates to the consent page. Tests: `mcpConsent.test.ts`,
  `mcpConnections.test.ts`, `mcpTokens.test.ts`.
- Auth rate limits key on the client IP. Better Auth reads a single-hop `X-Forwarded-For` by
  default; behind a proxy that adds hops, `AUTH_IP_HEADERS` names the one header the edge
  overwrites (lowercased, first present wins), or `AUTH_TRUSTED_PROXIES` lists the proxies'
  exact addresses (`loadIpAddressConfig` in `server/auth.ts`, `advanced.ipAddress`). Unset, the
  default is unchanged. Tests: `authIpResolution.test.ts`.

## 6. Build and Dependency Management

- Canvas access: `canvasRole` in `server/access.ts` gives owners, members and workspace members
  edit, and share-link visitors the link's level (`none` / `view` / `comment` / `edit`). REST,
  the WebSocket room and MCP gate reads, comments and writes on it separately; spec in
  `.workflow/specs/share-link-roles.md`. `GET /api/canvases/:id/members` gives an `email` only when
  `hasDurableCanvasAccess` says yes, never to a share link, whatever its level.
- Design libraries add their own gate beside canvas access, never inside it: `libraryRole` in
  `server/libraries.ts` (manage = `canManageCanvas`, curate = `canEditCanvas`, read =
  `canAccessCanvas`, plus every signed-in account for a `public` library while
  `DOOP_PUBLIC_LIBRARIES` is on). A library read opens the library routes and tools only, never
  `/api/canvases/:id`, the room or the frame tools. Visibility (`private` / `workspace` / `public`)
  is set from the share dialog by a manager; `workspace` needs the canvas in a workspace.

- Bun 1.3.10 - package manager; lockfile at `bun.lock`, installed with `bun install
--frozen-lockfile` in CI.
- Vite 8 (Rolldown-based) - frontend build tool (`vite build`), with `@vitejs/plugin-react` 6.
  In production the server serves `dist/assets` (only Vite writes there, every file named after
  its content hash) with `Cache-Control: public, max-age=31536000, immutable`; the rest of `dist`
  (`index.html`, favicons, `public/` files) keeps `express.static`'s revalidated default, and a
  missing asset is a 404, not the app shell. Tests: `builtAssetsCache.test.ts`.

## 7. Testing Stack

- Vitest 5 - unit/integration tests across `server/` and `src/`; run via `bun run test`
  (`vitest run`). Tests live in `tests/`.
- Browser tests drive one shared Chromium and one fixture server (`tests/browser.ts`), which
  `tests/globalSetup.ts` starts before any worker runs. The server hands out a production build:
  `tests/fixtures.vite.config.ts` is the app's own build with every `tests/fixtures/*.html` as an
  entry beside `index.html`, built once per run (about a second, as its own `vite build` process
  with `NODE_ENV=production`) into a temp directory and served by `vite preview`; there is no dev
  server and no live-reload client. A file calls `pagePerTest()` for a page per test in its own
  context (focus emulated, 30s navigation bound) and `fixtureUrl()` for its page. A fixture
  exposes what a test needs on `window`; a test cannot import `/src/...` from the page. A test of
  what the canvas page itself does mounts the real `CanvasPage` with no backend
  (`tests/canvasPageFixture.ts`: the room's socket stubbed, the session and API answered by the
  test). Only a test about what the server does starts one, and serves the same build in front of
  it with `serveBuilt(proxy)`: `pageControlsBrowser.test.ts`, whose subject is the room's broadcasts
  racing the HTTP responses and undo against the stored pages.
- A test of the server starts a real one (`startServer()`, `tests/harness.ts`). One that starts again on its
  port waits until the port is free. `crash()` kills the server without warning, then the browser it had open,
  which would outlive it. A server that a test listens on itself binds `127.0.0.1` and is called there: on a
  Mac another program can take the same port on that address from a server that listens on every address.
  Server code that a test imports may open a browser in the test's own process: `tests/setup.ts` closes it when
  that process ends. `harness.test.ts` holds these.
- CI runs the browser tests on the Chrome for Testing build named in `.chrome-version`, installed
  by the `test` job and passed as `CHROME_PATH`, so a runner image update cannot change the
  browser without a commit. `bun run test:linux [vitest args]` (`scripts/test-linux.sh`,
  `tests/linux.Dockerfile`, needs Docker) runs the suite in a two-CPU Linux container, for a
  test that fails on CI and passes on a Mac, and for the clipboard tests a Mac skips; on Apple
  Silicon the container uses Debian's Chromium, since Chrome for Testing has no Linux arm64 build.

## 8. CI/CD and Delivery

- GitHub Actions:
  - `.github/workflows/ci.yml` - gates `typecheck`, `lint` + `format:check` + `doc-lint`, `build`
    and `test` (four vitest shards) as parallel jobs on push to `dev`, `staging` and `main` and on PRs, cancelling
    superseded PR runs; a separate job lints the PR title with commitlint (PRs land on
    `main` as a squash, so the PR title becomes the commit subject).
  - `.github/workflows/desktop.yml` / `desktop-release.yml` - Tauri desktop app CI and installer
    release (tag `desktop-v*`, universal macOS DMG, Windows NSIS, Linux AppImage/.deb/.rpm,
    optional Apple signing/notarization).

## 9. Infrastructure and Deployment

- Build identity and update check (`server/buildInfo.ts`, `server/updateCheck.ts`,
  `shared/updateCheck.ts`): the image carries `DOOP_BUILD_SHA` / `DOOP_BUILD_DATE` (Dockerfile
  build args from `docker.yml`; a checkout reads `git rev-parse HEAD`), served publicly at
  `GET /api/version` and shown in Settings → General → About (`AboutCard.tsx`). The server asks
  GitHub's REST API, unauthenticated (`user-agent: diazo-update-check`), for the newest
  `DOOP_UPDATE_BRANCH` commit of `DOOP_UPDATE_REPO` whose `docker.yml` run succeeded (`GET
.../actions/workflows/docker.yml/runs?status=success`: a finished image build is the one
  signal that `:main` exists for it without a GHCR token; a repository without the workflow
  falls back to the branch head), then `compare/<running>...<latest>` for the count and titles.
  States: `current`, `behind`, `ahead`, `diverged`, `unknown` (`no-build-sha`, `not-found`,
  `rate-limited`, `unreachable`), `disabled` (`DOOP_UPDATE_CHECK=false`). Kept an hour, a
  failure 15 minutes, a spent limit until `x-ratelimit-reset`; ETags make a revalidation free;
  concurrent asks share one check; 8s timeout. `GET /api/update-status` answers instance admins
  and, on `DOOP_INSTALL=local`, everyone (404 otherwise). `ServerUpdateCard.tsx` sits in
  `UpdateCard`'s stack (browser and desktop alike), lists three titles, links the compare page
  and gives `updateCommand(install)`; dismissed per latest commit under `doop:update-dismissed`.
  `DOOP_INSTALL` is set by `install-local.sh`, compose and the k3s manifest, else guessed
  (`KUBERNETES_SERVICE_HOST`, `/.dockerenv`, a checkout). Tests: `buildInfo.test.ts`,
  `updateCheck.test.ts` (stubbed fetch), `updateStatusHttp.test.ts`, `serverUpdateCard.test.tsx`.

- Experimental Gemini cloud pilot: `server/geminiCloudRuns.ts` dispatches resident harness tasks
  to per-user workers; `server/geminiCloudMcp.ts` exposes run-scoped canvas tools. The standalone
  worker runs official Gemini CLI headlessly, with Google credentials retained in its own volume.
  `workers/gemini/Dockerfile` builds the worker. Setup and limitations: `docs/gemini-cloud-pilot.md`.
  `DOOP_GEMINI_CLOUD_WORKERS` enables operator-managed routing and BYO metering; unset by default.

- Docker - `Dockerfile` + `docker-compose.yml`; `docker compose up` runs the app container
  (port 4400) and a `postgres:16-alpine` db container for self-hosting.

## 10. Frontend Stack

- React 19.3.1 + Vite 8 - SPA, entry at `index.html`.
- Tailwind CSS 4.3.3 (`@tailwindcss/vite` 4.3.3) - styling; `tw-animate-css` 1.4.0 for animation
  utilities. Design tokens in `src/styles.css` (see `docs/DESIGN.md`).
- Tauri 2.9.0 (`@tauri-apps/cli`, `desktop/src-tauri`) - desktop app wrapper around the web build.
- Chromium shell (the macOS app): `desktop/src-tauri-chromium` builds the same sources (its
  `[[bin]]` and build script point into `desktop/src-tauri`) on Tauri 3.0.0-alpha.5 with
  `tauri-runtime-cef` 3.0.0-alpha.6 (CEF 154, Chromium 154), so frame iframes render out of the
  editor's process. Same name, bundle id and executable as the WebKit app it replaces, so the
  WebKit app updates into it. Linking the CEF runtime makes `build.rs` set `cfg(chromium)`, which
  selects the runtime in `main()`, keeps the profile in `Application Support/dev.bryann2k.diazo/cef`
  (`cef-dev` for debug builds; the app is Diazo, `dev.bryann2k.diazo`, from 0.15.0, and
  `src/identity_migration.rs` first copies the old `design.doop.desktop` folders over when the new
  ones are empty) and, on the first launch, moves the WebKit app's cookies and
  localStorage over (`src/webkit_migration.rs`, read in-process through WebKit's own API); menu
  types go through `ShellRuntime`. Run it with `bun run dev:chromium` or `build:chromium` in
  `desktop/` (Tauri 3 CLI, needs cmake + ninja); see `desktop/README.md`.
- Interface language (`src/lib/i18n/`, no library): English (`en/`, the source catalog, one
  `as const` namespace per area) and Brazilian Portuguese (`pt-BR/`, typed `Catalog`, so a missing
  key fails typecheck). Components call `useT()` and `t('namespace.key', vars)`; `{name}`
  placeholders are type-checked, `{ one, other }` values pick a plural by `{count}`, and a key kept
  in a table is a `PlainMessageKey` translated at render. The active language is this browser's pick
  (`doop-locale` in `localStorage`, Settings -> General), else the server's
  `DEFAULT_LOCALE` (`GET /api/locale-config`, asked once before React mounts), else `en`; the list
  lives in `shared/locales.ts`. `tests/i18n.test.ts` checks every catalog against English. Screens
  not yet converted still render English.
- Home (`src/pages/Home.tsx`, `src/components/HomeHero.tsx`): a 12.5px rail (canvases, workspaces,
  explore, resources, agents, an Ask Doop pill bound to ⌘/), Import + New canvas in the top bar, and
  a hero over the brand's gradient wave: a greeting, a strip of suggestion chips
  (the "on" chip wears the drifting colour beam from `src/styles.css`) and a composer. A prompt makes
  a canvas named after it (`src/lib/homePrompt.ts`), queues it as the first board card asking for N
  drafts, and opens the canvas; a card that cannot queue rides along as the draft of Ask's field.
  The hero's top-right close button asks to "Hide Prompt Box" before hiding the whole prompt area.
  `src/lib/homePreferences.ts` remembers the choice in this browser under `doop.home.prompt-box-hidden`;
  Settings → General → Show Prompt Box restores it. The preference also updates other open tabs.
  Import makes a canvas and opens it with `?import=1`, which `CanvasPage` turns into the import
  picker. `GET /api/canvases` adds `people` (owner, then members) for the tiles' avatar stacks.
  The rail is `src/components/AppRail.tsx`, mounted by Home, Automations, Integrations, Community,
  Workspace and Admin alike (a page's own group, such as the admin indexes, goes in as children;
  Settings draws its own rail from the same `ui/dash.tsx` parts); it owns
  the ⌘K search palette (`CanvasSearchModal.tsx`), the connect-an-agent modal, the collapsed
  narrow state (remembered in `localStorage` under `doop-rail`) and the account face at the bottom.
  From another page the rail sends scope picks home as `/?scope=` and new workspaces as
  `/?workspace=new`. The workspace in view opens under its row: All canvases, People, Fonts, and
  for its owner and admins Plan & billing and Settings (`workspacePanesFor`); on the Workspace page
  they switch its pane in place, elsewhere they go to `/w/<id>?pane=…`, and the page keeps the
  pane in its URL. The rail keeps the last lists it drew (`lastLists`), so a page change does not
  blink its rows out, and fades only when collapsed or expanded. Home warms the Workspace page's
  detail while a workspace's canvases are in view (`src/lib/workspaceCache.ts`), so its panes draw on
  the first frame instead of a skeleton; the page refetches on arrival.

## 11. Developer Experience Tooling

- oxlint 1.x + oxlint-tsgolint (type-aware rules) - lint, config in `.oxlintrc.json`; ESLint 10 with
  the typescript-eslint parser runs only the `process.env` ban in `eslint.config.js`.
- Prettier 3.9.6 - formatting (no semicolons, single quotes, printWidth 120), config in
  `.prettierrc.json`.
- Husky 9.1.7 + lint-staged 17.3.0 - pre-commit hook runs `lint-staged` (`.husky/pre-commit`).
- `scripts/pull-request-rules.mjs` - the rules for branch names and pull request descriptions, run by the pre-push
  hook (`.husky/pre-push`, on Node) and by `.github/workflows/pull-request.yml` (on Bun, whose `Bun.markdown.html`
  turns the description into the page that is checked). It needs no package.
- commitlint 21.2.2 (`@commitlint/config-conventional`) - conventional commit / PR title linting,
  config in `commitlint.config.js`.

## OSS integration scope

The integration registries currently register Linear only. Canvas imports offer websites, live-app
sync and GitHub repositories; frame exports offer PNG/JPG with progress feedback and desktop saving.
Figma, Canva and PSD are deferred. Migration 0019 is reserved for the deferred Figma integration;
the OSS journal skips it while retaining the shared migration tags and timestamps for 0020–0022.
Gemini cloud workers remain an operator-managed, opt-in pilot; see `docs/gemini-cloud-pilot.md`.

The shared font library serves public font assets with CORS so sandboxed frames can load them.
Migrations 0040 (agent feedback) and 0041 (custom fonts) retain their shared timestamps; their OSS
snapshots omit the deferred Figma `integrations.refresh_token` column, as does the credential
encryption backfill. Desktop downloads use the platform-neutral `https://doop.design/download` page.

## Speech backend (phase 3, partial)

`shared/speech.ts` defines the catalog, preferences, routing and validated job
request. `server/speech.ts` persists jobs and preferences, claims desktop work
atomically and adapts cloud providers and the internal sidecar protocol.
`server/speechJobs.ts` validates canvas assets, requires cloud estimate
acknowledgement, normalizes results and writes transcripts/audio media.
`server/speechRoutes.ts` exposes the authenticated REST relay;
`server/speechTools.ts` supplies the same tools to MCP and the resident agent.
Migrations 0074–0076 add speech tables, durable request parameters and a partial
unique index allowing one active job per person. Restarted jobs fail without
automatic retries. Voice accounts are excluded from runner selection.

Contract and limitations: [speech-api.md](speech-api.md). Tests:
`tests/speech.test.ts`, `tests/speechHttp.test.ts`, `tests/agentToolParity.test.ts`
and `tests/agentRunners.test.ts`. The desktop engine worker, installer, model
release manifests and actual sidecar remain pending. No speech engine is
bundled or downloaded by this change.

## Agent quality (ported from doop)

Ports of upstream doop #515, #501, #573, #716, #509, #658, #547 and the canvas thumbnail, built on
Diazo's own systems. Migration `0085_agent_quality` adds `canvases.thumbnail_frame_id`,
`webhooks.canvas_id` and `webhooks.created_by_agent` (all nullable).

- Existing style (`server/existingStyle.ts`): with two or more of the user's frames loaded (demo
  frames and the Components page left out), `get_canvas` and the resident kickoff carry the
  colours and fonts they share (only while the canvas has no tokens) and the blocks two or more
  frames repeat (`findComponentCandidates` with a frame threshold, skipped over 2 MB of HTML).
  `existingStyleBrief` tells the agent to make tokens and components from them and leave the
  frames alone. Tests: `existingStyle.test.ts`.
- Reuse notes (`server/reuseNotes.ts`): whole-frame writes (`create_frame`, `set_frame_html`, a
  finished stream, the resident's rewrites) answer with REUSE, TOKENS and COMPONENT SYSTEM notes;
  component writes with the repeats inside a main. The guide opens with `SYSTEM_FIRST` (tokens,
  then components from the design libraries first, then screens) and every whole-frame tool
  description carries `COMPOSE_CHECK`. `create_components` makes up to 12 in order and refuses an
  entry that nests a missing one before anything is made. Tests: `reuseNotes.test.ts`,
  `componentSystemGuidance.test.ts`, `componentTools.test.ts`.
- Agent webhooks (`server/mcpWebhooks.ts` over `server/webhooks.ts`): `create_webhook`,
  `list_webhooks`, `test_webhook` and `delete_webhook` reach only hooks scoped to the canvas named
  (`canvas_id`, `created_by_agent`), three per canvas, for an account with durable access (not a
  share link); the owner is emailed. Delivery reuses the signing, address screening and retries;
  `frame.updated` is debounced per frame (`FRAME_UPDATE_QUIET_MS`) and re-reads the frame, and
  `review.sent` carries an ask, its comments and the name of the agent. Tests: `mcpWebhooks.test.ts`,
  `webhooks.test.ts`, `frameUpdatedEvents.test.ts`, `reviewTools.test.ts`.
- Canvas thumbnail: `PUT /api/canvases/:id/thumbnail`, the frame menu's "Set as thumbnail" and
  `set_canvas_thumbnail` (MCP and resident) store `thumbnailFrameId`; `store.previewFrameOf` serves
  it as Home's `previewFrameId` while the frame exists, else the most recently touched frame. A
  canvas copy keeps it. Tests: `canvasThumbnail.server.test.ts`, `canvasThumbnailMcp.test.ts`.
- Follow an agent (`src/lib/follow.ts`, `Stage.tsx`): every face in the presence stack is a
  toggle. An agent is followed to the frame it works on (`agentFollowFrame`, by `locatePresence`),
  onto its page first, and again when that frame changes, moves or widens (not as a stream makes it
  taller). Idle agents leave the roster and return as the same `agent:<name>` clientId, so the
  follow outlives that (`followedAgent`) and ends on a camera move of our own, Esc, the pill's ✕ or
  another canvas. Tests: `follow.test.ts`.
- Canvas tools: `update_canvas` (MCP and resident, 1–100 characters, no broadcast when unchanged)
  and `duplicate_canvas` (MCP, durable access, the same copy as the REST route). Tests:
  `mcp-tools.test.ts`, `residentPageTools.test.ts`, `agentToolParity.test.ts`.
