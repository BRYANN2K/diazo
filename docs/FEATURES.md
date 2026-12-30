# Diazo features

Status: current, updated 2026-12-27

What this fork adds on top of [kgoedecke/doop](https://github.com/kgoedecke/doop), and the
upstream pull requests it merged ahead of upstream. Resync notes are in
[runbooks/upstream-resync.md](runbooks/upstream-resync.md) and the deploy recipe in
[runbooks/k3s-deploy.md](runbooks/k3s-deploy.md). The README sums them up in
[What it does today](../README.md#what-it-does-today).

## Features added in this fork

- **Diazo's own identity** — doop's name and logo are trademarks, so the fork is Diazo: its mark
  (a ring of six ellipses), alone or with the word beside it, Diazo in every interface string, email and agent guide,
  `@diazo` mentions (`@doop` still routes), the desktop app `Diazo.app` (`dev.bryann2k.diazo`,
  data copied over from the doop shell on first launch) and the install scripts. Internal
  identifiers (`data-doop-*`, `DOOP_*`, tables, MCP tool names) are unchanged
  ([DESIGN.md, Marks](DESIGN.md#marks-diazo)).
- **The look** — white, grey and black, light first with a real dark theme, Geist for
  everything one reads and Share Tech Mono for tags and code, both self-hosted, in four sizes, the radius scale 6 / 10 / 16 / 22 / 999, opaque surfaces (`glass`, `glass-strong`: a line, and a
  soft shadow under what floats), the slow Abyss easing. The main
  button is ink, and a colour means somebody: yellow you, cyan an agent, pink another person
  ([design/interface.md](design/interface.md#colour)), on cursors, faces, comments and what each one holds. The agent's living signature is an ASCII
  jellyfish (`AsciiJellyfish`, `JellyGlyph`): 30 fps at most, paused when hidden, still under
  reduced motion ([design/abyss.md](design/abyss.md)).
- **Abyss Home and sign-in** — signed-out screens (sign in, sign up, password reset, OAuth consent,
  the desktop hand-offs) are one card over the jellyfish. Home's composer is the hero: a
  rotating suggestion as ghost text (Tab takes it, Esc clears it, still under reduced motion), the
  suggestions and slash commands in a menu under it, and Import in
  its "+" menu. Below it, Recent with All / Owned by me / Shared with me. The app rail is a slim
  icon column; workspaces moved into a switcher over the page, Integrations and the agents list
  into the account menu. An address nobody knows says that there is nothing there, signed in or not, with a
  button back to one's canvases; Help & docs opens the README until Diazo has a help page.
- **Editor shell** — one column at the left has two tabs, Layers (the pages, then the layers) and Assets
  (components, tokens, libraries), and at its head the Diazo mark's menu (Home, Settings, help and shortcuts), the canvas name, the page switcher and the button
  that closes it. The head stays when the column closes, and nothing on the page moves. An island at the top
  right has presence, Play and Share, and one 44px bar at the bottom centre holds the tools and nothing else: Select, Hand,
  Mark, then Frame, Rectangle, Circle, Vector path, Text, then Prototype mode, then Ask, the
  one black button. Where the room is too small the tools scroll sideways and Ask stays. What acts on the canvas as a
  whole is in the main menu, and the Zoom tool in the menu of the zoom. On a phone the bar also has Talk and "…".
  The chrome is 13px, its meta 12px. The field of the tab Agent has a microphone: dictation through the browser's
  speech recognition (`useDictation`, hidden where there is none), and Talk on a phone is the same. A "…" beside the tabs of the left
  column has Memory, Usage, everything that happened, Connect an agent, the linked folder, and the link and the ID of
  the canvas. Agents' runs are cards above the bar (two, then
  "n more"); L closes and opens the column, and the one at the right has two tabs, until its button
  folds it: Design, open each time a canvas opens, with the settings of what is picked or of the page when nothing is, and
  Agent, with a yellow or a cyan square when a run waits or works. A canvas made by a prompt on Home opens once on Agent. Both lie on the window's edges, or float (Settings, Appearance). The line over a frame ends with the shape of its status; what the checks found shows on hover, and a screen reader always has it; the zoom level is a small
  pill in the corner. With Mark on, the bar keeps its tools ([design/abyss.md](design/abyss.md)).
- **The small bar over what is picked**: Ask with its key, then a comment, the words, the code and the link, then "…", which
  is the menu of a right click. While one writes, the bar of the text takes its place. In Prototype mode a yellow square
  pulls the link to another frame.
- **Pins and threads** — every comment, clicked or drawn, is one round pin with the letter of its author, in one
  layer over the frames (`CommentPins.tsx`). What was drawn shows when one points at its pin or its row, or opens it,
  and follows its frame (`shared/commentPlace.ts`). A click opens the thread beside the pin (`ThreadWindow.tsx`).
- **One clean list of comments** — the open ones and the solved ones in two tabs, with a menu on each line and each pin
  (`CommentsPanel.tsx`, `CommentRow.tsx`, `CommentMenu.tsx`). One answers and solves there or in the thread, with the same words.
- **The thing of a comment left** — the list and the thread say it, and "Point at it again" puts the comment on another
  thing (`GoneLine.tsx`, `src/lib/pointAgain.ts`). A page an agent writes whole keeps the ids of the things that have an
  open comment (`server/keptThings.ts`).
- **Who changed the thing of a comment** — "Inès changed it 5 min ago", with Solve, in the list and in the thread, and
  `changedSince` for an agent (`server/changedThings.ts`, `ChangedLine.tsx`).
- **Comments without a network** — what one draws or writes is kept in the browser, per account and canvas, until the
  server has it (`src/lib/commentEntries.ts`, `src/lib/commentLine.ts`). It leaves once, in order, when the network is back.
- **Abyss dialogs** — every dialog, sheet and confirm shares one language: a 15px title with
  quiet context after it, right-aligned actions with one blue action at most, the × last in focus
  order. Share follows mockup 09 (invite line, people with their access, link access and workspace
  as rows, the community gallery as a switch). The owner, the people invited and the members of the
  workspace read the addresses there; somebody who came by the link reads names. The command palette
  has a big quiet search line and
  key caps. Arrows are gone from the UI and ESLint keeps them out. Home's composer has a mic before
  Create that dictates into the field where the browser has speech recognition
  ([design/abyss.md, Dialogs](design/abyss.md#dialogs)).

- **⌘F across every page** — a palette: This canvas (this page or all pages), Library or All as
  one segmented control, results in sections (canvas matches, then library items with their
  thumbnail, kind, category and variants), a large side preview with variant chips and Insert /
  Go to, and the keys in the footer (↩, ⇧↩, ⌥↩ variants, ⌘C). The preview runs the item live:
  its animations, transitions and scripts play and hover demos react under the pointer, paused
  while off screen. Agents get the same search with the `find_in_canvas` MCP tool.
- **Insert from ⌘F** — hovering a result moves the live preview onto that variant without
  reloading it. Clicking a library item (a row the library index answered) while a frame is selected inserts a
  copy: its HTML plus only the CSS that matches it, scoped with `@scope`, with fresh
  `data-doop-id`s, the SVG symbols and gradients it points at (ids prefixed per insert), nothing
  that runs (no scripts, handlers or `javascript:` URLs), and `data-doop-ref` /
  `data-doop-ref-lib` / `data-doop-ref-rev` keeping the item, its library and its revision. You can also drag the
  row onto any frame; a line shows the drop slot between elements. A notice says that the copy is on the page, in
  which frame and how to undo it; for an item lost in its sheet, that the whole sheet was copied. ⇧ click goes to the item,
  ↩ / ⇧↩ / ⌘C do the same from the keyboard. A box beside the copy sends an instruction to the
  chat (**Adapt**, through the plan → Go flow) or removes the copy (**Undo**).
- **Sliders in a frame** — a frame says in its own HTML which of its values a hand may change: a number, a colour, a
  small choice, on or off, or a word, twelve at most ([sliders.md](sliders.md)). Editing, tokens, fonts, copies and
  older versions keep them. "Export HTML", "Copy HTML" and the SVG export, of a frame or of an element, give it as it
  looks, without what is only for Diazo. A value shows live while the hand moves, with no request, and is saved once when
  it is let go, in the HTML as it is then: nobody's work is lost, and what a script has drawn stays. ⌘Z gives back the
  value from before. An agent leaves three to five in each new frame it draws, without being asked, and one that comes
  later reads their values and who set them. A component follows the slider of the frame it is in, and a pull writes no
  other frame. Everybody who has the frame open sees it move while somebody pulls, from the row, from the thing itself or
  on several frames.
- **Tune** — with one frame picked, its sliders are the first group of its settings, a row for each number: its name,
  its value, a line and a square. Pull the row sideways (⇧ ten steps at a time, ⌥ ten times slower, Esc back), type the
  number ("18:45", "31 %"), or use the arrows, Home and End. The square has the colour of who set the value and says it
  in words; a tick stays where the agent had left it, and goes back there. A colour has swatches, a small choice
  segments, on or off a switch and a word a field: kept as soon as one chooses, a word with Enter or when one leaves it.
  A square beside their name says who set them, and goes back. While somebody else pulls, the row follows, pink, with
  their name beside the square. Off while an agent draws, and in a locked frame. On a
  computer only.
- **One slider for several frames** — with several frames picked, "Tune" has what two of them or more share: the same
  variable, kind and unit. With none picked, "Tune the whole app" has what the frames of the page share. A row says "12
  to 20px" when they differ, and "mixed" for a colour, a choice, a switch or a word. Its ends are those that suit all.
  A pull gives all of them one value, the hidden ones too, never a locked one nor one that an agent draws. It is one
  step of ⌘Z, and each gets its own value back. One notice names the frames that could not be saved.
- **Ask for one more slider** — "+" beside "Tune" opens a field for a few words, sixty letters at most, and Enter sends
  them to Diazo with the frame, the frames picked or the page. The conversation is one of its own, and nothing on the
  screen moves. A dashed row says that Diazo makes it, or makes it next, for whoever asked and in their browser alone,
  after a reload too. The slider then takes its place. A question of Diazo is answered there with one press, or in Agent;
  a request that ends without a slider says why, until one puts it away. A frame without sliders, or a page whose frames
  share none, has "Give me some". Not in a locked frame nor past twelve frames, and on a computer only.
- **Where a slider breaks the layout** — Diazo tries both ends of each number, at 375px and at the size of the frame, once
  its rows show or when an agent calls `check_frame`. Past the last value that holds, the line is red; there, the number is
  red too and one sentence says what happens ("Past 72, the title is cut on a phone."). A value in the red is kept like
  any other ([sliders.md](sliders.md#how-far-a-number-may-go)).
- **Pull the thing itself** — a number that names what it moves has the same square on that thing, on the frame one has
  picked. Pull the sun along its arc, the water, the round of a corner: the value is the one that brings it under the
  hand, a dotted line shows where it can go and a dashed one where the agent had left it. What hardly moves is pulled
  right or up. Keys, save and ⌘Z are those of the row, and one line above the bar says that letting go keeps it.
- **An agent asks before it moves your slider** — a value set by hand stays, whatever an agent writes, with any tool. With
  a reason, its question waits under the row: whom it asks, its reason, "Move it" and "Keep mine", with the value it
  would like as a cyan square on the line and on the thing itself. Pulling the slider answers too, the first answer
  counts, and ⌘Z brings the question back. The person asked has a yellow square beside the name of the frame, on the
  canvas and in Layers. The tool tells the agent, which goes on with the rest. On a computer only
  ([sliders.md](sliders.md)).
- **Design libraries** — a canvas becomes a library (File → Turn into a library…): its frames are
  indexed as items, a family with its variants, each with a kind, a category and tags, read from
  the frame names (`<id> — <label>`), `§` section frames and the sheets' cells, or from
  `data-doop-item` / `data-doop-variant` markers. Converting changes no frame. ⌘F has a Library
  scope answered by the index: one row per family, its variants under it, kind chips, and insert
  as before. The Libraries page (rail → Libraries, `/libraries`) lists them as tiles; a library's gallery
  (`/l/<id>`) filters by kind, category and search and opens an item with every variant side by side;
  "Use" inserts it into the frame the gallery was opened from (⌘F → Open in gallery), or into a
  canvas and frame picked there, and the canvas opens with the block picked.
  A frame's menu has "Add to library…": the library's rules give each copy an id, its variants'
  markers, the SVG definitions it points at, a category, a page and a status (a low lint score can
  keep it a draft), shown as a dry run first; the frames themselves are not changed.
  Who can use a library is set in its share dialog: the people with access, its workspace, or —
  only with `DOOP_PUBLIC_LIBRARIES=true`, off by default — every account on the instance, after a
  warning that library content is often a vendor's. A public library is searched, browsed and
  inserted from (Community has a Libraries shelf: Use, Copy), never opened as a canvas.
  A block inserted from a library shows "From library" in the element panel, with Update when its
  item has a newer revision (a fresh copy in its place, one undo step, after a confirmation).
  Agents call `list_libraries`, `get_library`, `search_library`, `get_library_item` (with the item as
  a scoped block) and `insert_library_item`, which places the copy for them; `import_to_library` and
  `set_library_item` write to one while `AGENT_LIBRARY_WRITES` is on (the default).
  An item whose frame holds a component goes in as a linked instance ("Promote to component" makes
  one). ⌘F everywhere answers libraries from their index, without loading them. Search knows common
  UI synonyms ("login" finds "sign in") and ranks what is used most first. A library can let a
  model describe and tag its thin items (off by default, 200 a day, suggestions wait in the inbox).
  `scripts/pull-library.ts` copies a library from another doop or Diazo instance
  ([runbooks/design-library-migration.md](runbooks/design-library-migration.md)).
  The category tree the convert wizard proposes drops page numbers ("16 "), alphabetical splits
  ("· A–L") and continuations, and folds the categories that then collide.
- **Organise a library with AI** — Libraries → Organise with AI (also offered by the convert
  wizard): tick several canvases, and a model on your own connected account reads their items,
  folds the duplicates (same markup, or the same name and text across canvases; the first canvas
  ticked wins), proposes ONE category tree of up to three levels from the items themselves (no
  numbers, no A–L splits) and files every item, a family's cards together. You review it: counts and
  thumbnails per category, rename, merge, move, remove, add, move items, see what stayed
  unclassified and what is already in another of your libraries. Create library then makes a new
  canvas with one page per category, the frames copied there in a tidy grid, and turns it into a
  library with that tree; the canvases you picked are never changed. About one model call per 60
  frames (7,000 frames ≈ 120 calls), resumable after a restart, retry from where a failed run
  stopped. Agents can start one (`start_library_curation`) and read it (`get_library_curation`);
  the human applies it.
- **Start a library from scratch** — New library → Start empty: a name, what it is for, and starting
  categories typed one per line (`Components/Buttons`) or suggested by your model from one line.
  The gallery of an empty library says how to fill it: Add to library… on any frame (now with a
  category), a website import then Add to library…, or an agent with `import_to_library`.
- **"We already have it"** — every import into a library is checked against all your libraries
  first: the same page (a website import's address, normalised: no tracking, scheme or `www`), a
  copy of the same frame (every copy records where it came from) or the same content, or a near
  copy (name and text sharing 80% of their words). Add to library… then shows "Already in
  <library> → <category>: <item>" with Open, Import anyway and Add as a variant. Agents get the
  match back from `import_to_library` instead of a second copy (with `force` / `as_variant_of` once
  the human decides) and can ask first with `check_library`.
- **Library previews that are ready** — after a library is indexed, and at boot, the server renders
  the item thumbnails it does not have yet in the background (gallery order first, a few at a time,
  never in the way of a person or an agent), and the gallery says "Preparing previews · N / M"
  meanwhile. A thumbnail shows the item's demo, not its sheet card: the label strip and caption are
  left out, scripted and animated demos are given time, a pointer over them and their animations
  moved past the first frame, and the result is trimmed and framed at the tile's 4:3 on the demo's
  own background. A tile loads only on screen, shows a skeleton, and waits out a busy renderer
  instead of breaking. `RENDER_BACKGROUND_CONCURRENCY` sets how many pages that work may hold.
- **Reference library** — store design-library items as references, find them with
  `find_references`, and attach them to plan cards (thumbnails, remove button, Settings card). Up to
  20 canvases; the workspace's design libraries come along without being picked. On a design
  library `find_references` answers from its index (families, with `item_id`), and a plan may name
  the item, which is checked and shown with its own image.
- **Ask** — one conversation with the agent and one field, in the tab Agent of the right column (on
  a phone, a sheet from the bottom). It never covers the canvas: what you select attaches itself to the
  next ask, `@` points at a frame or a page, `/` names a skill or runs an action (new thread, attach
  images, past conversations, compare models, connect an agent), and images come by the "+", a paste or a drop. On a computer the "+" of the
  field has all of it, and the list of `/` makes a new skill. Everyone
  on the canvas follows the agent's turn live: where it stands and for how long, its steps, its words
  as they come, then what it leaves you to settle. That is a question with answers to pick from, a
  plan (Go design, Revise, Edit, Cancel) whose screens you then follow in place, or frames to keep or
  revert. An ask that failed says why, with a Retry. A press that does not go through says so beside
  its button. New thread starts another conversation, with a
  few asks tied to the canvas to start from and the recent conversations to go back to. On a computer, a clock before
  Runs lists all the past conversations that the canvas keeps, also for who can only comment or read. New frames
  land beside the sheet, not under it. The thread follows new lines while you read at its end;
  scrolled up, "Jump to latest" (or "New messages") brings you back. The agents' tasks are a view of
  the same tab, behind Runs under the tabs. The activity, called "Everything that happened", Memory and the usage are in
  the "…" of the left column, and the comments behind their button at the top right. These four open in
  the place of the two tabs of the right column, and give it back when you pick something or press their cross. On a
  phone all of them are views of one sheet, from the "…" of its bar.
  See [runs.md, The thread](runs.md#the-thread).
- **Ask beside what is picked** — `/`, or Ask in the bar, opens one line beside the frame, the frames or the element you
  picked, or for the whole page when nothing is. It names what will change, never hides it, and starts a conversation of
  its own. `/` lists the skills and the actions, `@` names a frame or a page, and a picture is pasted, dropped or chosen,
  as in Agent. It has the same "+", "Skills" opens the list of `/`, and its menus stay with it while you pan or zoom.
  "Past conversations" there opens them in Agent, and the line keeps its words.
  Words you did not send wait for the same thing, for thirty days, in your browser and for your account alone. A request
  tried again is never sent twice. Until you have opened it once, a line above the bar says its key. For an editor on a
  computer.
- **Canvas skills** (upstream issue #380) — named know-how per canvas: a saved brief, or "how we
  do a pricing page here". Agents see each skill's "when to use it" line and load the matching
  one on their own (`list_skills`, `get_skill`, `set_skill` over MCP, and the same tools for the
  resident agent). Typing `/name` in an ask, or picking it from the field's `/` list, loads it
  for sure. You manage skills in the Memory panel, and make one from that list too.
- **Link a local project** (desktop app) — link a canvas to a folder on your Mac. The agent can
  only list, read and search it (`repo_list`, `repo_read`, `repo_search`); the path stays on the
  machine.
- **Anti-slop lint** — a rules engine checks every frame (client iframe or server renderer), a
  badge on the frame and a Quality section in the Inspector show the result. The resident agent
  reads it after each of its changes and fixes what it can. What is left never fails a run: its
  frames still go to your review. Agents call `lint_frame`.
- **Frame checks** — the server renderer lays each frame out at 375, 768 and 1440px (horizontal
  overflow, clipped text, tap targets under 44px) and walks it with the Tab key (WCAG AA text
  contrast, visible focus, tab order). An A11y badge on the frame and the Inspector's Quality
  section show the result, stored on the frame. Agents call `check_frame`. A first pass at the
  frame's own size reports layout problems with the element and a short message: content past the
  frame's right or bottom edge (`FC-OFF-FRAME`), text cut off by an ellipsis or its box (`FC-CLIP`)
  and text or controls overlapping by more than 4px (`FC-OVERLAP`).
- **Send to Orca** (not usable yet) — the server and the desktop app each have their part of
  sending a ready-for-dev frame to an Orca worktree, on this Mac or a paired environment (the
  `vps` target). The editor has no button for it yet, and the web app does not pass the job to the
  desktop app. The server builds the brief, keeps the task and broadcasts its state; the desktop
  app creates the worktree and starts a coding agent in it after a native confirmation. The agent
  reads its brief — the frame's PNG export, the canvas's design tokens and code links — over MCP
  (`get_handoff`) and reports with `update_dev_task`; nothing writes into the worktree and no
  absolute path ever reaches the server ([docs/orca.md](orca.md)).
- **Zoomed-out frame pictures** — frames too small for live documents show stored previews at
  their on-screen width. Edits keep the previous picture until its replacement loads. Unchanged
  previews survive a server restart, and moving a frame does not render it again. A neutral
  placeholder and bounded retries cover cold or busy renderers. Preview work starts on demand.
- **Live frames** (desktop app) — a frame that shows a local dev server (`localhost` only) with a
  LIVE badge, created from the import picker or with `create_live_frame`, and snapshotted at the
  frame's size.
- **Drift review** — compare a frame with a live URL: pixel score, drift cards, a compare modal
  and a CI webhook. Agents call `compare_with_url`; the desktop app fetches local URLs
  (loopback GET/HEAD only).
- **Built page** — a signed preview-deploy webhook per canvas (Import → Preview deploys, secret
  shown once). Each route the deploy lists is captured onto a "Built" page beside a snapshot of
  its designed frame (matched by route mapping or name), scored as a drift comparison, and
  rewritten in place on the next delivery. Payload and CI recipe in
  [docs/built-page.md](built-page.md).
- **All-in-one install, local or remote** — `scripts/install.sh` (`curl … | sh`) detects the
  system and offers two modes. Local (the default, or a one-question prompt) sets up the server
  on this machine — Apple's `container` on macOS (a LaunchAgent starts it at login), Docker or
  Podman on Linux (a systemd user unit instead) — and the app pointed at
  `http://127.0.0.1:4400`. `--remote <url>` installs only the app and writes its `server.json`
  after checking the address the way the app does (https, or http on this computer) and that
  `/api/locale-config` answers; nothing runs on the machine. Both install the `diazo` command
  (start, stop, restart, status, logs, update, open, uninstall); `--app-only`, `--server-only`,
  `--use-local`, `--dry-run`. The app's Diazo → Local Server menu (macOS, desktop 0.16) shows the
  server's status and starts, stops or restarts it, opens its logs and switches the app to it;
  Settings → About shows the same status ([Install](../README.md#install)).
- **Local install on a Mac or Linux box** — one `curl … | sh` runs Diazo in a single container on
  `127.0.0.1:4400`, with PGlite and uploads in `~/.diazo/data` (an older `~/.doop` is kept in
  place) and secrets generated on the machine; Apple's `container` on macOS, Docker or Podman on
  Linux ([Install](../README.md#install)).
- **Desktop app from this repo** — `scripts/install-desktop.sh` (`curl … | sh`) installs the app
  from a `desktop-v*` release of this repo, checked against its SHA-256: `Diazo.app` on macOS
  with no Apple signing needed, the `.deb` or `.rpm` package on Debian/Fedora-family Linux, the
  AppImage elsewhere (`--appimage` forces it); on Windows
  `scripts/install-desktop.ps1` (`irm … | iex`) runs the setup silently and can write the server
  choice (`-Server`, or `DOOP_DESKTOP_SERVER`). The app then updates itself from the same
  releases, signed with this fork's own updater key ([Desktop app](../README.md#desktop-app)).
- **Usage meter** — every model transport reports its tokens, each resident run lands in an
  `agent_runs` ledger with its time and cost (the provider's figure, else a per-model price
  table), and a Usage tab shows the totals per run and per model. Agents call `get_usage`.
- **Runs and live events** — every card, chat ask, review sweep, duel side and automation step
  is a run (`runs`, `run_events`, migration 0086) with a state machine in `shared/runs.ts`
  (queued, running, needs_input, needs_review, done, failed, stopped), its model, effort, tokens
  and cost, and an ordered event list: state changes, tool steps, frames touched, plans,
  questions, usage, errors and the model's text streamed in ~100 ms deltas by every transport.
  The canvas room sends `run` and `run:event`; `GET /api/runs/:id?after=` pages the events by
  seq for a client that joins mid-run; Stop is its own state. Ask shows it as the agent's turn, and
  line by line in Runs. See [runs.md](runs.md).
- **Outside agents as runs** — an MCP agent's `set_status` lines open an `external` run (each
  status a step, each frame it touches a `frame_touched`), ended by `set_status("")`, by Stop or
  when its presence expires. With edit access it lists queued cards (`list_queued_cards`), claims
  one atomically (`claim_card`, which returns the card's brief and keeps the resident off it) and
  closes it with `finish_card`. Stop reaches it in its next tool result; a claimer silent for ten
  minutes hands the card back to the queue as a new attempt. See
  [runs.md, Outside agents](runs.md#outside-agents).
- **An ask on comments is one run** — the comments a person asks an agent to do, or that an outside agent takes, are one
  `review` run that knows each of them (`Run.asked`). Stop in the run, the list and the thread leaves what is solved and frees
  the rest; ten minutes of silence put them back to waiting for the same agent. See
  [runs.md, An ask is one run](runs.md#an-ask-is-one-run).
- **Durable agent queue** — the resident's runs are leased by a runner (migration 0087: a
  compare-and-set lease renewed every 15 s), capped at two executions and 20 minutes each by
  default. A run whose runner stopped is queued again with `attempt + 1` and a note of what the
  cut-off attempt did, twice at most, then fails; outside-agent claims survive a restart.
  `/healthz` reports the runner. See [runs.md, The queue](runs.md#the-queue).
- **Agent workers** — `DOOP_AGENT_RUNNER=separate` moves the agent's model loop out of the web server,
  into one or more `bun run worker` processes on the same Postgres. A restart of the web server no
  longer cuts a card or an ask in progress, a worker that dies has its run started again with every
  frame kept (comments fail with a Retry in both cases), and two workers never take the same run. Inline stays the default. The contract between the two is
  JSON over HTTP, tools over MCP, with an access that opens one run and ends with it (`agent_jobs`,
  migration 0091). See [runs.md, Modes](runs.md#modes).
- **A run that waits for you** — a card or an ask can put a question (two to four options, one
  suggested, a line of why) or a plan to the person, and the same run carries on after the answer
  (`needs_input`, `POST /api/runs/:id/answer`). A run that changed frames ends on a review
  (`needs_review`): Keep or Revert per frame or for all, with a conflict check, an undo in the version
  history and an outcome on the run (migration 0089, `run_frames`). Cards finished by an outside
  agent go through the same review, and the frames of a stopped or failed run can still be reverted.
  Both are settled in the thread of Ask, or in its tasks view, which opens on what waits. Each frame
  says on the line over it what a run is doing with it: who draws it (with the step), waiting for an answer,
  new or changed until somebody decides. The frame being drawn has four cyan squares with its agent beside it, and while it is empty the sketch of
  a page with two small jellyfish; an agent that has no frame yet gets a placeholder with a dashed line, its
  name and "Works here next" ([runs.md, On a frame](runs.md#on-a-frame)). See
  [runs.md, Questions and plans](runs.md#questions-and-plans) and [Review](runs.md#review).
- **An ask with a context** — an ask, an answer or a reply can point at frames, one element, pages
  and attached images. The server checks them against the canvas, keeps them with the line
  (migration 0090) and gives the agent their names, sizes, page, HTML and images. In Ask's field
  each is a chip, and on a line already sent a way back to it. See
  [runs.md, What an ask carries](runs.md#what-an-ask-carries).
- **An ask that draws** — the chat agent answers a question in words and starts a clear change at
  once (`start_design`): the same run goes on in the design loop, then waits for its review. Larger
  work still gets a plan card, whose cards know their thread. Only the ask of someone who may edit
  draws. See [runs.md, An ask that draws](runs.md#an-ask-that-draws).
- **Steps an agent says** — the design loop can name its two to six steps once and say which one it
  is on; the run's row carries "3 of 5" to the room, REST and the runs list. See
  [runs.md, Steps](runs.md#steps).
- **Runs list** — `GET /api/canvases/:id/run-list` pages a canvas's runs by cursor with filters
  (needs me, working, settled, agent, kind, chat thread), a count per filter, the runs and cost since a given
  time and each queued run's place in line. What a run cost now reaches editors only, over REST
  and in the room. See [runs.md, The runs list](runs.md#the-runs-list).
- **Runs in Ask** — every run of every agent on the canvas, the Diazo Agent, Claude Code or Codex
  alike, one word away from the conversation. Filters (All, Needs me, Working, Done) with their
  counts, an agent filter, "Needs you" and "Working" first and then a group per day, older runs on
  scroll. A run opens in the list's place: its model, time, tokens, cost (editors only) and effort,
  a timeline in plain words that leads to each frame, the question to answer or the frames to keep or
  revert, and Stop, Cancel, Retry or Open. See [runs.md, Runs in Ask](runs.md#runs-in-ask).
- **Run cards** — the same runs above the bar while the tab Agent is not in view, one card each: queued, working with
  its step and its time, a question, a plan, frames to review, done, failed and why, stopped and by
  whom, with the one action that fits. What waits on a person comes first; two show, then "n more",
  which opens Runs. A finished one leaves after 8 seconds, a failed one stays until it is retried or
  put away. See [runs.md, The cards above the bar](runs.md#the-cards-above-the-bar).
- **Leave a card for an outside agent** — a waiting card can be for anyone (the default) or left
  for an outside agent, any or one by name: the resident never takes it, it spends no resident
  task, `list_queued_cards` shows it first to the agent it names and `claim_card` refuses it to the
  others. A queued run's page has the control. See [runs.md, Who takes a card](runs.md#who-takes-a-card).
- **One effort scale** — Low, Medium, High and Max on every connection, each mapped to the
  provider's own levels per model (`shared/effort.ts`), Medium when nobody chose. A model without
  an effort control says so, and the run records what the model really ran at. See
  [effort.md](effort.md).
- **Model preferences per person** — starred models in their order and the last pick are kept on the
  account (`agent_preferences`, migration 0088), so they follow the person to another browser; a
  starred model that is gone stays, marked unavailable.
- **Run replay** — every frame version and activity line a resident run writes carries its run
  id: open a run from the Usage tab to see its timeline and each frame before and after, then roll
  the whole run back in one undo step (frames edited since need a confirmation).
- **Component ↔ file mapping** — map a component or a frame to its file and export in the linked
  repo (`code_links`). The Inspector's Code row suggests the file from `repo_search` /
  `repo_list`; `get_component`, `get_frame` and a dev task's brief carry the
  mapping. Agents call `set_code_link` and `suggest_code_links`. Read-only on the repo.
- **Token sync with the repo** — the Tokens panel reads the linked repo's CSS variables
  (`:root`, `@theme`, dark blocks as a theme) and Tailwind v3 theme, parsed without running them,
  shows the diff, and applies the ticked values in doop. The other way, doop's values become a
  unified patch against the repo's style files, written by the desktop app's `repo_apply_patch`
  only after its native dialog lists every file and the diff (needs a desktop release).
- **Frame → code** — the Inspector exports a frame as a React (`.tsx` + `.css`) or Astro component:
  raw values equal to a token become `var(--token)`, mapped components are imported from their
  files. A diff preview against the repo comes first; the write goes through `repo_apply_patch`
  and then maps the frame to its new file. Agents call `export_frame_code` (returns the files).
- **`doop` CLI** — `bun run doop`, code in `cli/` ([usage](cli.md)): link a project folder to a
  canvas with `.doop.json`, `open` it, `find` frames, `pull` / `push` a frame as an HTML file
  (a push is refused when the frame changed on the canvas since the pull), `doop wait` (blocks
  until a review is sent or a comment for an agent arrives, then prints its id and a one-line
  summary), and `doop mcp install` for Claude Code, Codex and Devin. It authenticates with an
  agent key.
- **Model menu** — one quiet word in the foot of Ask's field and of Home's composer, "GPT-6.3 Astra ·
  Medium": what the next ask runs on. Its menu opens above the field, on the person's favourite models
  (one click picks, a click on the star adds or removes), then on every connection, each with its
  logo and its own name. A connection opens beside it on its newest models, with what each is for
  ("complex work", "quick edits"); the rest is under "More models (N)", and a long list has a search
  field that takes what is typed anywhere in it. Under them, one effort slider over the levels the model has,
  Compare two models on a canvas, and Model settings. On a phone it is a sheet. Favourites and the
  last pick follow the person from one browser to the next. The models are the ones the connection has
  today, by name and version: asked of the provider with the person's own key, or of Claude Code,
  Devin and Grok on their computer. A list that cannot be read says why. OpenRouter has hundreds: its
  menu opens on the current model of a few makers, and the search finds the others, in Settings too.
- **Model duel** — Compare two models, in the model menu or in the `/` list of Ask, sends one brief to
  2-3 models, each picked from what the connection can actually run. The dialog is just the brief,
  with three compact slots in its foot (Model 1, Model 2, an optional Model 3); each opens the same
  model menu and can be cleared. One effort slider serves every model of the duel, and the same model
  twice is refused with the reason before Start.
  Each designs into its own sibling frame. A comparison card
  shows each render with its cost, time, effort and lint score, and the one you keep is saved as
  a canvas decision while the others are archived (hidden, not deleted).
- **Devin and Grok on the desktop (ACP)** — Settings → Diazo Agent lists **Devin** and
  **Grok** when the desktop app can run them: the shell starts the CLI already installed
  and signed in on the computer (`devin acp`, `grok agent stdio`) and drives it over the Agent
  Client Protocol, with the run's Diazo MCP server, the way the Claude Plan runs Claude Code. Each
  is a connection of its own, in the model menu and the model duel, with its models (what
  `devin models` / `grok models` list) and effort (Grok's `--reasoning-effort`; Devin's effort
  picks the model variant, `swe-2` + Max → `swe-2-max`).
  Permission requests are granted for Diazo's canvas tools only. Needs a desktop release.
- **Self-hosting** — Docker image `ghcr.io/bryann2k/diazo:main` (also `:latest` and
  `:sha-<commit>`; amd64 + arm64) built on every push to `main`, k3s manifests in `deploy/k3s/`
  with a persistent volume for uploads, exposed through Tailscale Serve only (no ingress, no
  Funnel).
- **Update check against this fork** — every image knows its commit and build date
  (`GET /api/version`, Settings → General → About). The server asks GitHub, at most hourly and
  without a token, for the newest `main` commit whose image build succeeded and compares it with
  the running one; instance admins (and a local install's user) get an "Update available · N new
  commits" card, in the browser and the desktop app, with the commit titles, a link to the compare
  page and the command for their install (`diazo-local update`, `docker compose pull && docker
compose up -d`, `kubectl -n doop rollout restart deploy`). Dismissed per build;
  `DOOP_UPDATE_CHECK=false` turns it off.
- **Agents add fonts** — the `upload_font` MCP tool adds a TTF/OTF/WOFF/WOFF2 file (10 MB, one
  face) to a font library, as Settings → Fonts does: the canvas's (its workspace's, else its
  owner's) or a named workspace's, for whoever may change that library. The file comes by URL,
  as a one-time `curl` upload or as base64; the answer names the family, weight and style read
  from the file and the CSS to write, and Diazo adds the `@font-face` to the frames.
- **Demo and README screenshots** — `scripts/seed-demo.ts` boots a local instance seeded with an
  invented product (Fieldnote), with a scripted stand-in for the model API and a fake desktop
  device serving a demo repo, so the agent, usage, duel, curation and repo features run without a
  provider. `scripts/readme-shots.ts` takes the README screenshots from it.
- **Redesign 2026-11 (Cyanotype bench)** — the interface follows the redesign frames of the canvas
  "redoop — Redesign 2026-11": a graphite palette with signal blue for people and selection and
  agent orange for anything an agent does, Atkinson Hyperlegible Next / Mono with Familjen Grotesk
  for headings (self-hosted), named motion tokens (durations, three `linear()` springs, a 30 ms
  stagger) with a reduced-motion fallback, restyled primitives (gliding tabs and segmented
  controls, number roll, agent thinking line), the floating editor shell (title and presence in
  one island, Import / Export / Motion / Play / Share in another, Connect AI in the agent panel),
  the orange beam round a frame an agent is writing, the new composer and the dotted home hero
  ([DESIGN.md](DESIGN.md)).
- **Motion Studio (timeline UI)** — Motion, in the View menu, opens a timeline under the stage for
  the page: transport and timecode, a ruler, the camera lane with its keys, the shots between them
  and any element lanes, one playhead to scrub. Playing or scrubbing moves the editor's own view
  through the camera's shots (cuts instead of glides under reduced motion). "Key the camera here"
  keyframes the current view at the playhead; "Animate storyboard" asks the Diazo Agent to turn
  the page's frames into shots and camera moves. Export renders MP4 or WebM in the browser
  (MediaRecorder over a compositor that draws every frame from the time alone) or, in a desktop
  shell that offers it, frame by frame with ffmpeg through the `/c/<id>/motion-render` harness.
  Built against the contract in `docs/motion-api.md` (`feat/motion-backend`); the client types in
  `src/lib/motion/contract.ts` are an adapter until that branch merges.
- **Motion Studio pro — the director kit and the effect stack (backend)** — on top of the MVP
  contract: a `Direction` on the composition (treatment, beats with per-shot seconds and handovers,
  look, pass budget) that `animate_storyboard` consumes; preset tools writing editable keyframes
  (`apply_camera_preset`, `apply_transition`, `apply_text_animation`); agent-visible render checks
  (`get_scene_snapshot` contact sheets, `check_scene`, `critique_scene` with a bounded rubric loop);
  and a P1 effect stack — 43 registered effects on tracks with `fx:<id>.<param>` keyframe lanes,
  blend modes, adjustment layers gating stacks over clip windows, named looks as adjustment tracks,
  a deterministic filmic shutter (`motionBlur`), and a WebGL2 pass in the compositor with a GLSL
  body for every registered effect (lint rule MO-14 still guards anything unregistered). Same
  tools on MCP and the resident agent through `execMotionPro`.
- **Motion Studio ("Rostrum") — a page can be a film (backend, MVP)** — an ordinary page gains a
  seekable, deterministic timeline: duration/fps/size, camera tracks over the page's world,
  per-element property tracks, clips, audio and captions (contract in `shared/motion.ts`, API in
  `docs/motion-api.md`). `shared/motionRuntime.ts` evaluates the frame state at time t as a pure
  function — the player seeks, never runs clocks — and `shared/motionLint.ts` flags non-seek-safe
  markup (wall clocks, free-running loops, unseeded random, CSS animations, GSAP, autoplaying
  media). Compositions persist per page with bounded version history, copy with page/canvas
  duplication and broadcast live over the canvas room (`composition`, `composition:playhead`,
  `render:progress`). REST under `/api/canvases/:id/pages/:pageId/composition` (+ `/renders`,
  `/api/renders/:id` upload into `/a/` assets) behind the view/edit gates; agents get
  `get_composition`, `set_composition` (whole body or ops), `animate_storyboard`, `lint_motion`
  and `render_composition`, resident-agent included. `animate_storyboard` reads each shot's
  frame for its notes (mouvement / transition / son / voix off / notes labels, FR and EN) and
  its animatable elements — `data-doop-id` targets stamped the way comments stamp theirs — and
  every `set_composition` reports the noted shots still without an element track, so the film
  gets animated elements, not just camera cuts. Renders are queued jobs: the browser renders
  them (MediaRecorder/WebCodecs) or the desktop shell does deterministically — a hidden webview
  seeks the page frame by frame and a local, allowlisted `ffmpeg` encodes, all behind
  `__DOOP_MOTION_RENDER__`. Phases 2 to 5 add transitions, camera presets and text animators,
  `3d` clips (a glTF asset with a fallback image, driven by time, scroll or pointer), media rows
  (speed, cuts, beats, transcript, recipe, ducking, captions), `generate_video` on OpenRouter and
  Gemini keys, a speech engine (installed models in the desktop shell, cloud providers on the
  user's own key, custom models and cloned voices), a Blender op relay whose write and render
  tools need a grant in the shell, `blender` and `server` render targets — the server one under
  60 s / 1080p / 30 fps / one-per-account caps on the instance's headless Chromium — Lottie and
  HyperFrames import/export of the transform subset, and the motion duel (each pick animates its
  own copy of the storyboard page).

- **Speech job backend (phase 3, partial)** — persisted jobs and preferences,
  explicit cloud estimates on connected user keys, owner-scoped desktop relay,
  word-timed media transcripts and voice-over audio clips with their recipes.
  REST, MCP and resident tools share one service. Installers and real local engines
  are pending; unpinned catalog downloads are blocked. Contract: [speech-api.md](speech-api.md).

- **One tool to click and to draw** — Mark (the bar, key M or C) comments on what one clicks and draws where one
  drags: under 4px of the screen, 8 with a finger, a press is a click on the thing, on the frame for its ground or its
  name, or on the page. It picks nothing. The pointer is a yellow pencil. Ask over a thing that is picked opens
  the line that asks beside it, and leaves no comment.
- **Drawing on the page** — Mark draws over the frames with a smoothed pen. What one draws is a comment at once: strokes close together in time and
  space (1.4 s, 90px, forty at most) are one open comment, saved as soon as the pen rests or its person
  does anything else. There is nothing to send, and no agent starts. Ink sits above the frames in canvas
  space and never changes how they look; the first thing under it takes its `data-doop-id`, as under a click.
  It is yellow for who drew it and pink for everybody else, and on something light one reads the words under
  it. Its words come after, in the window for two words.
- **Mark on a phone** — at 900px and under, the pen has a head ("Mark", a cross, the count of open comments) and a
  foot in the place of the bar, with no tools. One finger draws, a tap is a click, two fingers move and zoom; a stroke
  under way is dropped when the second lands. The window for two words and the thread are in the foot, which stands on the
  keyboard while the page goes up to keep what was drawn in sight. The field has a microphone and takes the keyboard only
  when touched. A pin is touched on 44px. A frame shown as a picture is woken to name what was tapped. "Ask an agent", at the head
  of the list, opens a page with the agents, and a black line over the bar, or in the foot while the pen is on, says where
  the one that was asked is. Files: `src/components/AskAgentPage.tsx`, `src/components/editor/AskStrip.tsx`.
- **The window for two words** — it opens beside what one drew, or clicked with Mark: one field and a
  bin, no Save and no Send. Words are saved one second after the last key and when the window closes, also when one
  leaves for another page, Home or another site. A person or an agent they name with @ is told once, when the
  window closes or two minutes after the last key. What the server does not take stays in the window, which says why.
  A click without words leaves nothing. The bin has an Undo that brings the same comment back.
  The name of an agent is only a word from somebody who cannot edit, and so is a role's when no task is left. Its author may change
  the words or delete the comment until somebody answers or an agent has it.
- **A sketch** — draw a box where the page has nothing, then what goes in it. It is one comment, however long you wait
  between two strokes while its window is open, and each stroke is saved as it comes. The window says "Looks like a photo, two
  lines and a button.", and an agent reads that, with the size of the box and what is just above and just below it.
- **One comment on several things** — while its window is open, Shift and a click adds a thing of the same frame, and a
  second one takes it out, twelve at most. It is still one comment, with a line round each thing, and an agent reads
  them all.
- **What a drawing tells an agent** — the hit-test records the elements the ink encloses, crosses or points
  at (`data-doop-id` or a selector, tag, text, box in frame px), an image region on a pasted screenshot, and
  the frame a stroke ran on to. `get_comments` gives agents an `ink` summary with what was drawn in words, and `reply_to_comment` and
  `resolve_comment` work on a drawing as on any thread. A **review**, marks in three colours sent together,
  is from before: those already sent stay, and `get_review` still reads one by its id.
- **A mark that was never sent** — what was drawn in a review and not sent is its author's alone: the server sends it
  to their own tabs and to nobody else, no tool gives it to an agent, and it counts in no status. It says "Only you
  see this" on the page and in the list, with Share and the bin. Shared, it is an open comment under their name, and
  nobody is told. Deleted, Undo brings it back, still private. One with no known account is shown to nobody and stays
  in the database.
- **Open a solved comment again** — in its line of the Comments list and in its thread, for whoever can comment. The
  comment comes back for everybody with its pin and the answers that closed with it. Nobody is asked, nobody is told, and
  the status of its frame stays. A link to a solved comment goes to its place and says so, with "Show it" for its line in
  the list; a link to one that is gone says that too.
- **What an agent did waits to be seen** — the pin of a comment an agent solved is black with a tick for its author and
  for whoever asked, with what was done under the pointer and in its thread. It goes once opened, or after seven days.
  The one who asked reads one notice when the run ends, and `resolve_comment` takes the sentence (`done`).
- **The page before a comment** — in the menu of a comment that an agent did, on its black pin and on its line in Solved,
  "Look at before" shows its frames as they were for as long as one presses, to that person alone, and "Put it back" puts
  them back for everybody and opens the comment again. The notice has "Undo" for all of an ask. It says first who changed the
  page since, which other comments go too, and which comments go with a frame. For who can edit
  ([runs.md](runs.md#putting-a-comment-back)).
- **An agent reads the open comments** — "take my comments on Landing Hero", said to an agent in its own window.
  `get_review` gives them oldest first, twenty at most, drawn or left by a click: as JSON, in words that say
  what the ink means ("struck: take it away") with the code each one touches (the HTML of `get_frame`, ready for
  `edit_frame_html`), and as pictures. A frame, a page, an
  author ("me") or a list narrows it. Reading takes nothing. `claim` takes the comments of that answer when the
  person named them, `claim_all` every open one. What another agent has is listed apart. A taken comment has its
  square on the canvas, goes to Memory once solved, and Retry asks the same agent again.
- **Ask one agent for some comments** — a person who can edit asks Diazo, or an outside agent by its name, to do some
  open comments, and that one alone is told. The server saves the whole ask or none of it, and answers which comments
  were no longer free. For Diazo it is one task, however many comments; for an outside agent it is free, and the agent
  reads it in the result of its next tool, or wakes from `diazo wait --agent`. Their frames go to Changes requested.
  "Ask an agent", at the head of the Comments list, makes one for the open comments of the list that nobody has. Its menu
  gives the agent that drew the page, Diazo, then the others that have worked on the canvas, each with when it was last
  here. It also copies a text for any other agent, and opens Connect AI.
- **Call an agent by its name** — @ in a comment, in an answer or in the list opens one list: the people, the outside
  agents of the canvas, then Diazo and its roles. An outside agent that is named has the comment once the words are finished, as
  with "Ask an agent", but no frame moves and `review.sent` does not leave. A name in an answer asks for the
  comment with its whole thread, on the task of whoever wrote the name. Naming another agent moves the comment. Only a
  person asks: in the words of an agent, the name of an outside agent is a word. Somebody who can only comment sees the
  people alone.
- **See who is on a comment** — a square at the corner of the pin: white when an agent was asked, cyan when it is on it, danger
  when it did not finish. The list and the thread say it in one line, and the thread how long a request has waited. An agent does its
  comments one at a time, in the order it took them, and the drawing of the one it is on shows for everybody. Diazo takes the
  oldest first, says in each thread what it changed, then solves that comment. One it leaves open can be retried.
- **Give a comment that waits to Diazo** — a comment asked of an outside agent has "Give it to Diazo" under it while it waits, in
  the list and in the thread, for who can edit. Diazo starts at once, for one task of the person who presses, and the other
  agent reads who has it when it comes back. After ten minutes the run says that the agent has not looked yet and for how long
  the comments have waited, or at once that it was disconnected when its connection is taken away, with "Connect it again".
- **An agent asks a question about a comment** — with two to four answers to press, or none (`choices` of
  `reply_to_comment`). The comment waits and nobody is on it, while the agent goes on with its others. A person who can edit
  answers with one press or in words, at no task, and the same agent does the comment, in the same run.
- **Two ideas to choose from** — asked for ideas or for a choice on one thing, an agent gives two (`ideas` of `reply_to_comment`)
  and changes nothing. A person who can edit takes A or B, which goes on the page and solves the comment, or asks the same agent
  for two others. When the thing changed since, the page asks first. "Put it back" brings the choice back. On a computer the pin
  is wider, "A B", and opens a card that puts each idea on the page for one person alone, with the pointer or with Tab.
- **An agent says that it did not do a comment** — when the change is not possible here, Diazo or an outside agent ends the
  comment with a reason (`not_done` of `resolve_comment`). The reason is its answer in the thread, and the comment stays
  open, out of its ask. The list says "Claude Code did not do it" with the last answer of that agent, and "Say it again"
  opens the thread with its name in the field, for who can edit.
- **Ask again for what an agent did** — a click on a black pin opens a menu for who can edit: "Do it another way" and "Say one
  more thing". The comment opens again and the same agent is asked, in one press, with one task when it is Diazo. A comment
  that is solved several times is one decision in Memory, with what one added.
- **Frame statuses and the review loop** — a workspace lists its own frame statuses, each in a
  fixed category (draft, review, approved, done); the defaults are Draft, Changes requested,
  Ready for review, Approved and Implemented, and old `ready_for_dev` / `needs_review` data reads
  as Approved / Ready for review (`workspaces.frame_statuses`, migration 0084). The Inspector's
  status chip picks one; its shape is over the frame and in Layers, with who set it and when under the pointer.
  A frame changed after its approval says "Look again". Drawing and writing never move a frame.
  Solving the last open comment of a frame in Changes requested, drawn or left by a click, moves
  it to Ready for review; nothing reaches Approved on its own. Agents see the status in
  `get_canvas`, `get_frame` and `get_review`, and set one with `set_frame_approval` only when a
  person asks. The loop: `doop wait`, `get_review`, fix, `check_frame`, `resolve_comment`.

## Merged upstream PRs

| PR   | What it brings                                                                          |
| ---- | --------------------------------------------------------------------------------------- |
| #412 | Off-screen frames are culled and show their preview render instead of a blank box.      |
| #314 | Level of detail: a budget of live frames, the rest render as server images.             |
| #434 | The stage no longer re-renders on every zoom frame.                                     |
| #435 | The stage box is read once per wheel flush.                                             |
| #436 | The layout zoom is kept across small zoom changes.                                      |
| #437 | Camera CSS variables are written only where they are read.                              |
| #439 | Panel resize keeps its mark until the last dragged edge is released.                    |
| #399 | A wedged Chromium renderer is relaunched instead of hanging every render.               |
| #456 | Hardened renderer (leases, queues, pixel limits, `/healthz/renderer`), `.ico` favicons. |
| #277 | `edit_frame_html` inserts the replacement text literally.                               |
| #390 | No more ghost presences when two joins overlap.                                         |
| #505 | Security: frame CSP, non-root container, gated agent style-guide writes.                |
| #462 | Cut (⌘X) frames and layers through a shared canvas clipboard.                           |
| #476 | Image placement at native size, HTTP upload-and-place endpoint.                         |
| #457 | OpenCode in the Connect AI picker.                                                      |
| #506 | External stylesheets synced into frames, with their `url()`s and fonts resolved.        |
| #688 | Security: MCP OAuth asks for consent before the first code for a client.                |
| #690 | An MCP connection finishes after an email sign-in.                                      |
| #719 | Connected agents in Settings, and refresh-token rotation (from the PR's own commits).   |
| #784 | The Diazo Agent's component and library tool calls are checked against MCP's shapes.    |
| #449 | Auth rate limits read the client IP from a configured header.                           |
| #280 | Security: the GitHub frame base href escapes the branch and directory.                  |
| #871 | Hashed assets are cached as immutable.                                                  |
| #515 | `get_canvas` and the resident kickoff carry `existingStyle` (colours, fonts, repeats).  |
| #501 | Whole-frame writes answer with the blocks and colours to reuse as components or tokens. |
| #573 | Guide order tokens, components, screens (libraries first) and `create_components`.      |
| #716 | Canvas-scoped webhooks over MCP, and the `frame.updated` and `review.sent` events.      |
| #509 | `export_layer` (PNG, JPG, SVG) over MCP, in the resident and in the Design panel.       |
| —    | Set as thumbnail (frame menu, `set_canvas_thumbnail`): Home previews that frame.        |
| #658 | Following an agent tracks the frame it works on, through its idle spells.               |
| #547 | `update_canvas` renames a canvas; `duplicate_canvas` copies one over MCP.               |
| #612 | ⌥ held shows distances from the selection to what the pointer is over.                  |
| #707 | ⌥-drag duplicates live (was ⌥⇧); Ctrl mid-drag skips snapping.                          |
| #741 | Pasted images resize in proportion; ⌃ squishes (Mac), ⌘/Ctrl crops; ⌥ from the centre.  |
| #857 | The Text tool edits the text layer under the pointer.                                   |
| #594 | @mention people in comments and Review Ink notes (emailed); copy a link to a thread.    |
| #543 | Number fields double as sliders; their icon or unit scrubs the value.                   |

Dropped: **#299** (older component library). Merging it would add a second component system next
to upstream's.

Partial: **#707** copies one layer per ⌥-drag; a multi-pick of layers moves instead, since Diazo
lacks upstream's multi-layer copy.
**#748** (interactive crop mode) is not merged: it targets every image and CSS background inside
a frame through runtime messages Diazo's single-file frame runtime does not have yet.

Partial: **#784** checks only the resident tools that already share a zod shape with MCP. Upstream
also checks the 36 tools that **#782** moved into `server/agentToolShapes.ts`; Diazo has not taken
that refactor, so its other resident tools keep their hand-written JSON Schema and are not checked.
