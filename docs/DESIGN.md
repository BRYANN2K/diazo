# DESIGN - Diazo

Design tokens live in `src/styles.css` as CSS custom properties, mapped into Tailwind 4 via
`@theme`. shadcn is configured with style `radix-nova`, base color `neutral`, CSS variables on,
icon library `lucide` (`components.json`). Generate new shadcn components with the shadcn CLI
rather than hand-rolling primitives; it writes into `src/components/ui` per the aliases below.

## Source of truth

**The interface is being rebuilt.** The new one was approved on 2026-12-24. Its rules, colours and
measures are in [docs/design/interface.md](design/interface.md), and the lots are in
[ROADMAP.md](ROADMAP.md#the-new-interface). This page describes the app as it is today. Each issue of
a lot updates here the part it changes.

Until a screen is rebuilt, its places follow **Abyss** (December 2026): the rules, motion
and the jellyfish are in [docs/design/abyss.md](design/abyss.md). Abyss replaced the "Cyanotype bench" of
November 2026.

Seven changes of the new interface are in everywhere, and the editor has its two columns, with the agent in the right
one (DIA-92, DIA-94, DIA-98, DIA-99, [The shell of the editor](#the-shell-of-the-editor)): **every surface is opaque** (DIA-85), with no glass,
no blur, no gradient, no glow and no dots behind a canvas; **the colours are the new ones, light first**
(DIA-86); **the type is the new one** (DIA-87), with two new faces and four sizes; **what is picked has a
thin line and four squares** (DIA-89); **you are yellow, an agent is cyan, another person is pink**
(DIA-90); **a status is a shape** (DIA-91); and **the shared pieces have their new shapes** (DIA-88): two
heights, small corners, one black button per view.

## Palette

Role tokens in `src/styles.css`, light then dark (`.dark`); Tailwind classes `bg-<role>`,
`text-<role>`. The table and its rules: [interface.md, Colour](design/interface.md#colour). White, grey and
black everywhere, and a colour means that somebody is there.

- `--ground` `#f5f5f5` / `#111113` - the canvas around the frames, and a block of code (`--canvas` and
  `--code` are its aliases).
- `--paper` `#ffffff` / `#1a1a1c` - a page, a column, the bar, a menu, a dialog. `--surface`, `--glass` and
  `--glass-strong` have the same value.
- `--fill`, `--fill-2`, `--fill-3` (ink 4 / 8 / 12%; black 35%, white 7 / 12% in dark) - the three
  see-through fills: at rest (a compact field, a key cap); what is on or chosen; under the pointer on what
  already has fill 2. Words on fill 3, and on fill 2 over the ground, are ink: soft ink goes under 4.5:1
  there.
- `--line` `#e2e2e4` / `#2c2c30` - a 1px rule, the edge of a column, a menu or the bar. `--edge` `#c9c9cf` /
  `#4a4a51` - the 1px ring of a field and of an outlined button.
- `--ink` `#0b0b0c` / `#f4f4f5` - text, glyphs, the focus ring, the one main button of a view. `--ink-2`
  `#66666b` / `#a4a4ab` - soft ink: a second line, a label, a placeholder. `--ink-3` and `--ink-ghost` are the
  same. `--on-ink` `#ffffff` / `#0b0b0c` - words and marks on ink and on danger, never a white written by hand.
- `--you` `#ffff2d`, `--life` `#10cbff` (`--agent`), `--others` `#f3c4d4`, the same in both themes - **who is
  there**: you and what waits for your answer, any agent, another person. Never a decoration, never the
  colour of a text. Words on them are `--on-mark` `#0b0b0c`. They cannot be seen on white by themselves, so a
  mark in one of them has a 1px edge in `--on-mark` (`RowMark`).
- `--tag` `#0b0b0c` with `--on-tag` `#ffffff` - a black tag and its words, the same in both themes.
- `--fix` `#e0084c`, `--keep` `#00854a`, `--idea` `#2b5bff` (+ washes) - the marks of a review, the same in both
  themes. Never the colour of a text.
- `--danger` `#b4232c` / `#ff8a8f` (+ wash) - a failure, or what will be deleted. Always with words.
- `--trace` `#0b0b0c` or `#ffffff`, with `--on-trace` for the words on it - **what is drawn over the frames**:
  what is picked, pointed at, moved, measured or drawn. It follows what is behind it, not the theme: see
  [Marks over the frames](#marks-over-the-frames). The name of what is under the pointer and the size of what is
  picked are on `--tag`, black in both themes.
- `--overlay` `#2563eb` / `#4c82ff`, with `--overlay-tag` and `--on-overlay` for its labels - the points of a
  path and the links of a prototype that are not those of what is picked, and nothing else. It keeps the blue from before until lots 3 and 8 draw
  them again.
- The status of a frame has no colour of its own: its shape says it, in ink, soft ink for a draft and `--fix`
  for changes requested. See [The line over a frame](#the-line-over-a-frame).
- A run that waits for an answer is black words on yellow wherever its state is written, and a yellow
  `RowMark` where only a mark fits. Finished work that waits for a look is ink on `--fill-2`
  (`src/lib/runTone.ts`). A warning that waits for no answer is ink with its glyph, never yellow.
- A link inside a sentence is ink, underlined.
- `tests/contrast.test.ts` reads `src/styles.css` and holds the list of
  [interface.md, Contrast](design/interface.md#contrast): it fails when a pair goes under 4.5:1 in either theme,
  or a mark under 3:1.
- Aliases kept until DIA-18: `--action`, `--signal`, `--brand`, `--ok`, `--success*`, `--life-ink`, `--agent-ink`,
  `--caution*` and `--warning*` → ink; `--warn` → you; `--accent-ink` → danger; `--signal-wash` and `--ok-wash` →
  fill-2; `--well` and `--paper-deep` → fill-2; `--sub` → fill; `--ink-soft` → ink-2; `--ink-faint` → ink-3. New
  code uses the role names.

## Typography

The rules are in [interface.md, Type](design/interface.md#type).

- **Geist** (400 / 500, `--font-ui`, also `--font-display` and `--font-hero`) for everything one reads or
  clicks: also the name of a frame, a figure in a field, a size, a time, an ID, a commit, a web address, the
  name of a model, and a shortcut (`Kbd`).
- **Share Tech Mono** (400, `--font-label`, `font-label`) for two things. A tag: a name, a few words or a
  distance on yellow, cyan, pink or black. And code, with secret keys: what one would type or paste in a
  terminal, a file or a request (a command, a snippet, the HTML of a frame, the name of an event, a header).
  A `<code>`, `<pre>`, `<kbd>` or `<samp>` starts in this face, so one that is neither says `font-ui`.
- **Chivo Mono** (500, `--font-title`, `font-title`) for the title of a page, in capitals. No page wears it
  yet: lots 5 and 6 give it to them.
- **Geist Mono** is the ASCII of the jellyfish alone, and leaves with it. It has no token.
- The files are woff2 in `src/assets/fonts`, each face with its OFL licence beside it, and the app asks no
  other site for a font. Geist, Geist Mono and Chivo Mono come in latin and latin-ext. Share Tech Mono is one
  whole file: its licence reserves the name "Share", so a cut file could not keep it. A letter it does not
  have (the ř of Dvořák) is drawn by Geist, next in its stack.
- Every stack lists `'Doop Keys'` after its face: a 5 KB cut of Inter carrying only the key symbols
  (⌘ ⌥ ⇧ ⌃ ⌫ ↩ ⇥ ⎋, arrows), inlined in `src/styles.css`. A new symbol in a hint goes into its
  `unicode-range` and the subset (rebuild steps in `src/styles.css`).
- A shortcut is written for the reader's system: `chordHint` for a command of the registry, and `MOD_KEY`,
  `ALT_KEY` and `SHIFT_KEY` (`src/lib/keys.ts`) elsewhere. A sentence takes them as `{mod}` and `{shift}`.
  `tests/shortcutWords.test.tsx` refuses a ⌘, ⌥ or ⇧ written by hand.
- Rows and menu items stay 28px (30px on a phone), chips 28px, and labels never wrap (`whitespace-nowrap` +
  `truncate`). Numbers are `tabular-nums` everywhere (set on `body`), so figures have one width.
- **The scale** has four sizes. The `--text-*` role tokens resolve onto them, and each carries its line height
  and tracking, so one class sets all three. A `leading-*` or a `/n` beside one is not needed.

  | class          | size / line | used for                                                    |
  | -------------- | ----------- | ----------------------------------------------------------- |
  | `text-micro`   | 12 / 17     | key caps, a count                                           |
  | `text-caption` | 12 / 17     | timestamps, counts, hints, badges, the line under a row     |
  | `text-meta`    | 12 / 17     | the editor chrome's meta: a size, the zoom, a folded line   |
  | `text-label`   | 13 / 18     | chrome labels, field labels, small buttons                  |
  | `text-body`    | 13 / 18     | the chrome's voice: rail rows, buttons, chips, menus, lists |
  | `text-copy`    | 13 / 18     | prose inside cards and dialogs                              |
  | `text-lead`    | 16 / 24     | a dialog's lede, the composer's placeholder                 |
  | `text-heading` | 16 / 24     | card, panel and dialog titles                               |
  | `text-title`   | 32 / 36     | page titles (`DashTitle`)                                   |
  | `text-display` | 32 / 36     | the display line, the home greeting                         |

  Three things have a size of their own: the content of a frame, the letters of a face (`Avatar`) and the
  jellyfish. A field on a phone is `text-base` (16px, or iOS zooms the page) and goes back to 13px from `md`.

- **Weights**: 500 for a button, a tab, a name and a title, 400 for the rest. There is no 600, and a `<b>`
  or a `<th>` is 500 too.
- No word of the interface is ever cut. A name somebody typed may end in "…"; a word of ours beside it stays
  whole (`PersonRow`'s `tag`). `tests/cutWordsBrowser.test.ts` and, for the screens with the right column,
  `tests/cutWordsRightBrowser.test.ts` open them in English and Portuguese, each at the widths where it changes
  (`tests/cutWordsRig.ts`), and fail on a cut word or on anything that sticks out of its row or of the window. A
  new screen is one more entry of one of the two.
- Icons: `src/components/ui/icons.tsx` and nowhere else, stroke 1.6 (`ICON_STROKE`), 14 / 16 / 20px
  (18px on the editor bar's tools). The glyphs the Abyss mockups draw have their own paths there
  (`drawn`), the others come from Lucide (`icon`). No arrows in the UI (abyss.md, rule 4): no arrow icon in a button or link, no
  arrow character (`→`, `↗`, `->`…) in JSX or a catalogue string; chevrons for dropdowns, trees and
  previous / next only. ESLint holds all of `src` to it (`no-restricted-imports` on every lucide
  glyph with an arrowhead or an arrow stroke, download, upload, share, reply and sync included,
  `no-restricted-syntax` on the characters), with
  no exemption list; key symbols (`⌘ ⇧ ↵ ↑ ↓`) are not arrows. Tabs are icon + label; when a strip runs out of room (`useFitLevel`), the tabs not
  in view fold to their icon first (`PanelIconTab compact`), then the open one, each keeping its
  label as the accessible name and in a `Tooltip`. One glyph per destination: Community is `WebIcon`,
  Automations `WorkflowIcon`, Integrations `BlocksIcon`.

## Shape and depth

- Two heights, from 900px up: **28px with corners of 6** in the editor and in a row, **36px with corners of 8**
  on a page and in a dialog. `ControlScale` (`control-scale.tsx`) says which: the canvas page is `editor`, and a
  dialog or a sheet opened over it is `page` again. A piece asks `useControlScale()`; a screen never writes a
  height of its own. Under 900px a button and a field keep the height they had, with corners of 6 up to 30px and
  of 8 above, until lot 9. The bar is 44px and what it holds 36px, at every width.
- Named corners, one per kind of thing: `rounded-tick` (4px, a tick, a key cap), `rounded-tag` (6px, a badge, a
  small well), `rounded-row` (6px, a row, a line of a menu, a button or a field up to 30px), `rounded-control`
  (8px, a taller button or field, a tool, a notice, segments), `rounded-field` (8px, a callout, a box of a few
  lines), `rounded-menu` (10px, menus and popovers), `rounded-bar` (12px, the bar and the islands),
  `rounded-panel` (12px, whatever else floats over the canvas), `rounded-sheet` (16px, dialogs). Three belong to
  the pages and wait for lots 5 and 6: `rounded-card` (16px), `rounded-cover` (14px, a canvas's or a library's
  picture) and `rounded-hero` (26px, Home's composer). Use these, never a `rounded-[Npx]`; `cn()` knows them all,
  so a later one wins.
- **Nothing has round ends** except a person's face, a comment's pin, a radio and a dot. `rounded-full` is for
  these four, and there is no `rounded-pill`. A frame, and what follows its edge, has square corners.
  `tests/editorShapesBrowser.test.ts` looks for round ends on the screens.
- **One black button per view**, plus the one that sends the field beside it. A dialog is a view, and so is a
  panel one opened. What the app shows by itself (a banner, a card that starts, a new version) has none.
- Elevation, no borders on controls: 1 a fill and no ring (`shadow-ring`, a 1px ring, is for a
  picture or a preview that needs an edge; a field has `shadow-field`, a thin inner line), 2
  `shadow-panel` (a side panel, a card over a picture: the line alone), 3 `shadow-bar` (the bar, the top
  islands, the cards above the bar; `shadow-float` is its alias), 4 `shadow-pop` (menus, tips, notices),
  5 `shadow-modal` (dialogs, over `--scrim`, which does not blur). The last three float: the line plus one
  soft black shadow, `0 4px 14px` at 6%, `0 12px 32px` at 12%, `0 24px 64px` at 18% (`--drop-bar`,
  `--drop-menu`, `--drop-dialog`). Nothing else casts a shadow, and a shadow never has a colour.
  Focus is a 2px ink outline offset 2px, or for a field a 2px ink ring.
- Surfaces, all opaque: `glass` for the bar, the islands and the cards above the bar, `glass-panel` for
  the side panels, `glass-strong` for menus and popovers, and for a dialog with `shadow-modal`
  beside it, `on-black` for a tip and a notice. On a `glass` control the lifted fills are `over-fill-2`
  and `over-fill-3`, opaque too. ESLint refuses a `backdrop-` class anywhere in `src`
  (`tests/blurLint.test.ts`).
- What keeps a gradient or a shadow of its own: what people draw, the logos of other companies, the
  colour picker, the looks of a film, the squares behind a see-through picture, the fade at the end of a
  list that scrolls (`MenuScroll`) and `Skeleton`. The pixel grid at high zoom draws its lines with one.
- A frame on the canvas has square corners, a line of one screen pixel and no shadow; while it is dragged it
  has the shadow of a menu, the same size at every zoom. One found in the code and not drawn yet has a dashed
  edge in `--edge`, 3px on and 2 off, until a line takes its place: picked, held or under the pointer
  (`DashedLine` in `FrameView.tsx`, also the place of a hidden frame, and the one where an agent
  will draw next).

## The shell of the editor

The rules are in [interface.md, The editor](design/interface.md#the-editor). From 901px up:

- The canvas fills the window and the chrome lies over it. So **what is on the page never moves** when a
  column opens, closes or is dragged, or when ⌘. hides everything.
- `LeftColumn` is one column on paper from the top to the bottom of the window, 292px, dragged from 264 to
  480px and to 35% of the window. **Docked is the default**: flush, with a 1px line. Floating (Settings,
  Appearance) is the same column with 12px of air and corners of 12.
- Its head is 48px: the mark, the canvas, the page, one state ("View only", "Can comment" or
  "Reconnecting…") and the button of the column. The page is cut first, then the canvas, never the state.
  Closed, the head keeps its place with no background, and each thing in it lies on the colour of the ground.
- Under the head, `ColumnTabs` is two tabs, **Layers and Assets**, 28px tall (`TabsList variant="plain"`). The one
  used last in this browser opens next time, and so does the part of Assets (`src/lib/leftTabs.ts`). The strips
  stay in place and the lists scroll under them. Layers stays mounted while Assets is open, so its open rows, its
  scroll and its search are kept; a part of Assets starts again.
- **The "…" at the end of the row of the tabs** (`ColumnMenu`, "About this canvas") has what is about the whole canvas, in
  three groups: Memory, Usage, Everything that happened; Connect an agent, the linked folder; Copy the canvas link, Copy
  the canvas ID, with the ID whole at the end of its row. Somebody who cannot edit has Conversation, then the two copies,
  and a guest the two copies. Folded, the column has none, and neither has the sheet of a phone.
- The row of the folder has its name, cut with "…" and whole under the pointer, and a screen reader hears "Linked folder"
  before it. It opens Memory, at the top. The menu keeps what was known as it opened, so no row moves in an open menu: a
  folder linked or unlinked meanwhile shows the next time. No folder, no row. A folder of another computer has its row,
  and Memory says the rest. A server that does not answer leaves what was known.
- A row that opens something at the right gives it the keyboard. Esc gives it back to "…", and lets go of nothing.
- Layers is the pages, then the layers, each under a heading of 28px with its own actions. The pages take 40% of
  the tab at most and the layers the rest, and each list scrolls by itself, so neither hides the other. "Move
  selection…" is in the heading of the pages: nothing moves when something is picked.
- A row is 28px, on `--fill` under the pointer and fill 2 when chosen. A name starts 34px from the edge of the
  column, 14px more for each level, with the caret before it. Only a component has a glyph. The open page ends
  with the yellow square; `aria-current` says it to a screen reader.
- While a page has the focus, ⌫, Delete and the arrows are the list's, and every other key is the canvas's. A press
  anywhere else, a frame included, takes the focus from it. The arrows, Home and End on a tab change the tab and stop
  there.
- A row that one clicks or touches stays where it is on the screen, in the sheet of a phone too (`holdRow`): its layers
  open below it. What is picked on the canvas scrolls the list to its row.
- A frame that an agent draws may list a thousand rows, and each piece of HTML makes the tree anew. Only the rows that
  changed are drawn again (`sameNodeRow`), so what a row edits is read from the store at the click, never from its props.
- ⌫ and Delete in Layers do what they do on the canvas (`deleteSelection`): all that is picked goes, a locked frame
  stays, and one ⌘Z brings it back.
- Assets has three parts (`TabsList variant="line"`): Components, Tokens and Libraries. Libraries comes last, once
  the answer says that there is one, so the two others never move. A guest is not asked for (`useHasLibraries`).
- `editorShell()` (`src/lib/editorShell.ts`) is the only place for these measures: the columns, the room left, the
  bar's middle, the rulers' edges, the place of the notices. What aims at the middle of the view asks `stageMiddle()` or `stageRoom()`
  (`src/lib/stageRoom.ts`), never the middle of the window.
- **A dialog outlives the panel it was opened from.** At 900px a column becomes a sheet, or the other way round. Each
  one is inside `KeepsDialogs` (`src/components/ui/keeps-dialogs.tsx`): with a `Modal` or a `ConfirmDialog` open, the
  old panel stays built, out of sight, until the dialog closes. A new dialog has nothing to do for that; a new column
  or sheet goes inside one. After a change of side the keyboard goes back to the button that opened the dialog, or to
  the canvas if that button is gone.
- **A change of width never opens a sheet.** A sheet, a menu and a list close when the window crosses 900px, and do not
  come back with it, with a dialog open or not: `closeSheets()`, given to `KeepsDialogs` as `onLeft`, runs before the
  sheets are drawn again. A column does come back.
- Folding a column ends its dialogs. Losing the right to edit ends those of the settings, of Memory and Usage, of the
  agent and of the timeline, which leave with their place. Those of Assets stay, for a reader has Assets too: a token can
  then only be read, and the server refuses what the sync or a confirm still asks.
- The bar stands in the middle of the room between the two open columns, so it holds still when one closes. Where
  it does not fit there, it stands in the middle of the room there is, and its tools scroll. What stands
  on it is at most `--bar-room` wide, so nothing goes over a column. What it holds: [The bar](#the-bar).
- What stands above the bar on a computer is one stack, on the bar's middle and 12px apart. From the bar up: the
  line that asks while it stands there, a guest's note, the line of a tool or of a commenter, or the key of the line
  that asks until somebody has used it, then the cards of the agents. The film's timeline lifts all of it. The air
  between two things is the canvas's.
- The notices and the card of a new version keep the bottom right corner of the canvas. Where one of them would lie on
  something that stands above the bar, both go up until it is clear, 12px over it, and come back down when that is
  gone (`src/hooks/use-notice-lift.ts`). In a window about 600px high the card may then lie on the head.
- `ToolLine` says how a tool works, 32px tall, white on black: its name, its key on yellow, one sentence. When a
  tool has two keys, as Mark has M and C, it shows the first. Mark says "Click a thing, or draw on it.", then "It is saved.
  Draw the next one, or stop here." as soon as the server has what one just left, until the next one. Its
  sentence is never cut: in a small window it takes a second line, and the whole is 48px tall.
  While the list of names is open with the pen on, Mark's says the keys of the list, with @ in place of its own key.
  Mark, Frame, Rectangle, Circle, Vector path and Text have one. Select, Hand and Zoom have none.
  While a path is being drawn it ends with Finish and Cancel, the only two things in it that take the pointer. When
  the room is short the sentence of the others ends in "…", and nothing else gives way.
  It always keeps a letter: under 312px of room (`data-short`) the gaps and the ends of the
  buttons tighten, and beside a floating column its own 12px of air are enough (`--line-room`).
  `ToolLineSaid` says it to a screen reader once, when the tool changes.
- `TuneLine` is in the same place and has the same look. While one pulls a slider: its name in 500, then "Let go, it is
  kept. ⌘Z goes back.". On a picked frame that has sliders: "4 sliders", then what one can pull, until one has changed
  a slider in this browser, of any kind and in any way. For several frames it says how many follow, and how many are
  approved. While the field that asks for a slider is open (`AskSliderLine`): what one types in 500, Enter on yellow, then
  "Diazo makes the slider, and tries it from one end to the other." `TuneLineSaid` says each to a screen reader once, and never the value. Two lines never stand
  there at once: `barLine()` (`src/lib/barLine.ts`) says which goes first. A pin in the hand and the card of two ideas come before
  the line of a tool, Mark's too, which is before all the others.
  `GuideLine` comes next: what one can do with the guide in the hand.
- `AccessNote` says what one may do here, at the foot of the left column under the open tab, with no cross: a guest
  has Sign up in black and Sign in, somebody who can only look has two sentences. With the column closed a guest has
  it above the bar, and a viewer has "View only" in the head.
- `CommentLine` is for somebody who can only comment: the place and the look of a tool's line, "You can comment
  here" in 500, one sentence, and a cross that puts it away until the next visit. The sentence alone gives way.
  It leaves its place to the line of a tool. `AccessBanner` is the note of a phone.
- `RightHead` is the head at the top right, 48px tall and as wide as the column under it: the button of that column,
  who is here, the zoom and its menu, the comments with how many are open, Play, Share. It never moves, and it is
  as wide with the column folded, and for a guest, who has no column. The comments button opens the comments and closes
  them, and keeps fill 2 while they are in view. Docked it is in the corner, floating it has
  12px of air. A guest has the faces of the others, the zoom, and Play with its word.
- The button (`FoldButton`) has the glyph of the left column, turned round. It stays at the left end of the head,
  and its name is what it will do: "Fold the right column", or "Open the right column". So it has no `aria-expanded`.
  It folds a list too, and opens it again. Only a guest has no button.
- With no column under it, it has no background: each thing lies on the colour of the ground, and what is
  empty between them is the canvas's. `HeadGround.tsx` says it for both heads.
- The faces (`HeadFaces`) give way first: you, then the others, four places at most, then "+5" for the rest. One
  place of 24px never goes: your face when you are alone, else the number of people here. The number opens the list
  of everybody. The rest is never cut: the figure always keeps the room of "1600%", and over 99 comments is "99+".
- `shareFit` (`src/lib/headFaces.ts`) says how Share goes: its word, its word with 3px of air inside the buttons
  instead of 6, or a glyph with its name under the pointer. The width of the head and the language decide, never the
  zoom, the comments or who is here, so nothing slides when those change.
- `RightColumn` is the one column at the right: 320px, from the top to the bottom of the window, on paper, behind
  that head, with a 1px line at its left. Its two tabs start right under the head. Floating, it has 12px of air
  and corners of 12. It is open the first time and it stays there, also with nothing picked.
- **Design and Agent** are its two tabs, in that order, 28px tall (`TabsList variant="plain"`), as in the left column.
  Design holds the settings; its value in the code is still `settings`. **A canvas opens on Design**
  (`src/lib/rightTab.ts`): no browser keeps the tab, and the keyboard is the canvas's. Until one leaves the canvas, the
  tab stays where one put it. Nothing that is picked or let go changes it: Design shows the settings of what is picked at
  once, and the field of Agent names it. Agent is the last one, so that no tab moves when its square comes or goes.
- **The canvas that a prompt on Home has just made opens on Agent, once** (`openOnAgentOnce()`), also in the desktop app:
  the work shows there, or the error and the words when the prompt did not leave. It is kept in memory alone: after a
  reload, or when one comes back, that canvas opens on Design.
- **The agent never covers the canvas.** Under the tabs, one line holds the past conversations, Runs, with its mark when
  a run waits, and New thread at its end. The past conversations, Runs, one run and the activity open in the same tab, and
  that line then has their name and the way back (`ColumnLine`). The conversation scrolls under it, and the field stays at the foot.
- **Past conversations** (`AskPast`) is a clock before Runs. Its words are beside it where the whole line fits, with the
  mark of Runs and New thread counted in, so that nothing changes when one of them comes. Elsewhere, and always for
  somebody who cannot edit, they are its tip. It lists all that the canvas keeps, the last to speak first, with the row
  of Recent (`RecentThread`). The arrows, Home and End go from row to row, as in Runs (`moveBetweenRows`). It starts with
  the keyboard on the way back. With nothing in it, it says "Nothing asked yet" (`NothingYet`, as the empty Runs). A
  phone's sheet does not have it.
- A `RowMark` on the tab says where the agents stand, whoever asked, also while the tab is open (`agentsStand()` in
  `src/lib/runs.ts`): yellow when a run waits for an answer, else cyan while one works. The name of the tab says it to a
  screen reader. Finished work that waits for a look has its black dot on Runs, and nothing on the tab.
- **The comments, Memory and Usage take the place of the two tabs**, one at a time, with a name and a cross
  (`RightListPanel`). They have one door, `openAskView()`, which opens a folded column and brings back what ⌘. hid. The
  cross gives back what was there: the tab one had, or the folded column. No browser keeps a list (`rightList`).
- For an editor, **a pick does the same as the cross**. `pickedByHand()` (`src/lib/rightView.ts`) says so, and only
  where somebody points at one thing, on the canvas or in Layers, with the pointer or the keys: once the pointer is up
  or the menu of a right click is closed, and also for what was picked already. A new gesture that picks calls it. What
  the app picks by itself does not: a thing just drawn, copied or brought back, a link, a comment one goes to. Several
  frames, a click on the empty canvas, Esc, a comment one leaves and what others do keep the list.
- **"Ask an agent"** (`AskAnAgent.tsx`) is in the head of the comments, between the name and the cross, for an editor on a
  computer. A phone has a page for it ([Mark on a phone](#mark-on-a-phone)). It is outlined, 28px. Its menu, 300px wide, opens beside the column, over the canvas, so it covers no
  comment. Its title counts: "Who does these 3". Each agent is a row of two lines with a square, cyan when it is here and
  white when not, and at the right "here now" or when it was last here: the one that drew the page, Diazo, then the others.
  Under a line, "Copy for another agent" and "Connect an agent".
- It counts what the list shows and an agent can be asked for (`askableComments()`), and follows it live. No row moves in
  an open menu: who comes meanwhile goes last. With nothing left the button is off, soft ink on fill 2, and keeps the
  keyboard: its tip, which a screen reader hears too, says why. A menu that is open then keeps its place, and its rows are off.
- In a narrow head the air of the button goes first, then its chevron, and never a word.
- Agent and a card above the bar take the place of a list. The tabs stay built behind it, so each
  keeps its scroll.
- What one typed in a list and did not send, a rule or a skill being written and the filter of the comments are kept
  as long as the canvas is open (`useKept`, `src/hooks/use-kept.ts`).
- A list that a key opened takes the keyboard, and its cross gives it back to what opened it. After a pointer it is the
  canvas that has it. The keys are those of the tab Agent, below.
- `src/lib/askOpen.ts` is the only way in to the tab, and to the lists. `openAsk()` shows the tab, folded or hidden by ⌘. as it may be,
  `openAskField()` puts the cursor in its field too, and used twice they close nothing. `openSettings()` is the same for
  the other tab. Ask in the View menu goes back to Design the second time (`toggleAsk()`). While the agent is not in
  view, the cards above the bar tell what it does.
- In that tab ⌫, Delete, Enter, Tab, the arrows and the page keys stay there, and the keys of the tools go to the
  canvas (`keepAskKeys`). Esc closes an open menu of the field, then gives the canvas the keyboard. It closes nothing
  else, and what is picked stays picked. A menu or a dialog that opens from the tab takes `keepEscape`
  (`src/lib/keys.ts`), so that Esc closes it alone. So do the main menu, its submenus and the menu of the pages.
- The two tabs keep the same keys while the keyboard is on one. Pressed with the pointer, a tab gives the keyboard back to
  the canvas (`leaveTabAfterPress`), so that ⌫ or Enter is for what is picked.
- **"+" at the foot of the field** (`AskPlus`, "Add something") has all that goes with the words, each with its key at the
  right: Attach images, Point at a frame or a page (`@`), Use a skill (`/`), then under a line Past conversations, Compare
  models and Connect an agent. The line beside a thing has the same one, and the list of `/` the same names (`startRows()` in
  `askEntries.tsx`): a new thing to start goes there once.
- A sign that "+" writes goes where the cursor is, with a space before it when it needs one (`withSign()`), and its list
  opens. It is not written twice, and words that are selected stay before it. After any row the keyboard is in the
  field; Esc gives it back to "+".
- **The list of `/`** has a skill on two lines, `/name` then when to use it, which ends in "…" and is whole under the
  pointer. "New skill" comes after the skills, also when there is none, and opens the dialog of Memory; once it closes,
  the list is there again, whole. A letter narrows it like the other rows. Under the rows, "@ points at a frame or a
  page." stays in view while they scroll. A phone's sheet keeps its clip, its list and its words until lot 9.
- **The microphone of the field** (`data-ask-mic`) stands between the menu of the model and Send, for an editor on a
  computer whose browser can listen; anywhere else it is not there. It is the same session as Talk on a phone (`AskDictation`).
  It writes after what is there. What one types meanwhile, before the words or after
  them, stays there once; words that one corrects are left as they are, and the next ones go at the end.
- It listens while the field is in view, and no longer: `useAskFieldInView()` (`src/lib/askOpen.ts`) is the one place that
  says so. Send ends it, and a word that comes late goes nowhere. It says "Listening" in the empty field, with fill 2 and
  a glyph that pulses, or holds still for who asked for less motion. A screen reader hears "Listening" and "Dictation is off".
- Behind the other tab, each keeps its scroll and what was half typed. Design also stops following the canvas
  (`<Activity>`), so that it costs nothing while an agent draws, and catches up when it is back. A figure typed and not
  confirmed is taken, as when one leaves its field. A folded column is taken down: the words, the images and the model
  of the field are kept, and a thread opens at its end.
- **Somebody who cannot edit has no tabs.** The comments, the runs and the conversation, which is called "Conversation",
  open in this column from the doors they have, under a line with a name and a cross. The button of the head folds it
  and opens it again on what it had, the comments the first time. What one picks changes nothing in it. It is folded the
  first time, then as this browser left it, under a key of its own (`doop:reader-column`): it never mixes with what is
  kept for an editor. They have neither Memory nor Usage, nor the suggestion of Memory. A guest has none of it.
- What the conversation holds was drawn for 680px, and holds in 268. What it takes to fit the column is behind
  `in-data-right-column:`, or `AskHostContext` where a class is not enough, so the sheet of a phone stays as it is
  until lot 9. **Our words go on a second line**; only what somebody typed ends in "…", and it is whole under the
  pointer. `tests/narrowAgentBrowser.test.ts` opens every state at 320 and 268px, in both languages: a new state is one
  more entry there.
- Nothing there moves sideways but a table and a block of code in an answer (`SidewaysBox` in `AskProse.tsx`): each
  scrolls in a box of its own, which has a name and takes the keyboard. While an answer is being written, a table
  is one from its second line on, and a block of code from its first. A line with no bar ends a table: while it is
  being written it waits for its end, so that no row shows as text first.
- Side by side, the cards of a duel keep their pictures, figures and buttons level when one name takes two lines.
- The cards above the bar show while the tab Agent is not in view (`useAskInView`): on Design, over a list, or with
  the column folded. None while Mark is on. Out of sight they keep their count.
- The tab Design shows one thing at a time, and `useRightView` (`src/lib/rightView.ts`) is the only place that says which: the
  settings of the frame that is picked (`Inspector`), those of the element (`ElementPanel`), how many frames when
  several are picked, with the sliders they share, or the open page when nothing is (`PagePanel`: its name, how many
  frames it has, its background, the sliders they share). It has no cross: Esc or a click on the empty canvas lets go,
  and the page is back.
- **"Getting started"** is over the start of a conversation, under Runs, for an editor who has not
  put it away (`GettingStartedSection`). It goes as soon as a conversation is open. Its two steps tick themselves: `watchGettingStarted()`
  (`src/lib/gettingStarted.ts`) follows the canvas for as long as it is open, also while the card is out of view. Put
  away with a key, it gives the keyboard to the field. A phone keeps its button at the top left and its sheet.
- A click on the open page in Layers lets go too, and leaves the tab. The settings of the page have no other door than the tab Design, with nothing picked.
- A right click on the canvas changes what the column shows only when its menu closes. In Layers it picks at once.
- The button, and every door that opens the column on a tab, write the choice of this browser (`doop:right-column`):
  open or folded, never the tab.
- The shades of one drag in the picker of the page's background are one undo step, and ⌘Z works with the focus still
  on the swatch (`data-canvas-undo`).
- Esc in one of its fields gives the old value back, then the keyboard to the canvas, and lets go of nothing
  (`givesValueBack` in `src/lib/keys.ts`, `leaveFieldOnEscape` in `src/lib/leaveField.ts`). The next Esc lets go of what
  is picked. Esc in one of its menus closes that menu alone. What the app opens from it stands beside it, over the canvas
  (`ColumnAnchor`). A typed name that is cut shows whole under the pointer.
- While a dialog, a menu, a list or a popover is open over the canvas, Esc is that layer's, wherever it was opened
  from (`src/lib/layerEscape.ts`): the canvas does not hear it, so a new layer has nothing to add. A tooltip is not one.
- The canvas keeps 320px between the two columns down to 901px. The left one gives way first, down to 264px, then the
  right one with its head, down to 268px, and both take their width back. The width somebody chose is never written
  over. Both are worked out as if the two columns were open, so folding one never changes the other. Floating with
  the rulers needs 920px: at 901px the canvas has 301px.
- What floats at the right stays between the columns: Memory, the notices and the card of a new version
  (`memory` and `notices` in `editorShell()`), and the timeline under the canvas. The cards of the agents at work stay
  whole above the bar. With the column folded, the notices are 24px from the edge of the window.
- At 900px and under, nothing of this: an island at the top left, and Layers in a sheet, with the menu of its
  views at its head and the pages at its foot (`PagesFoot`). Ask is a sheet of its own, closed on arrival, and its
  button in the bar closes it too. It shares the open tab with the column, and starts on
  Layers. The hint of a drawing tool is under the top line, and the notes are where they were. Mark has
  a head and a foot of its own there ([Mark on a phone](#mark-on-a-phone)).

## The bar

- On a computer it holds the tools and Ask, and nothing else (`EditorBar.tsx`): Select, Hand, Mark; Frame, Rectangle,
  Circle, Vector path, Text; Prototype mode; Ask. A 1px line stands between two groups of tools, none before
  Ask, and none for somebody who cannot draw: Select, Hand and Mark for who can comment, Select and Hand for
  who can only look. It is 44px tall, 4px round tools of 36px with glyphs of 18px, 2px from one tool to the next.
- Everything else has its place elsewhere: the main menu, the "…" of the left column, the head at the right, the tabs.
  A new command goes there, never in the bar.
- One fill 2 slides behind the tool in use. **Prototype mode is a switch**: it has a fill 2 of its own, beside the tool
  in use, and no key, so its tip is its name alone.
- The Zoom tool is not in the bar, so no tool is lit while it is on. The pointer over the canvas is a magnifier, and
  its row has a tick in the menu of the zoom.
- **Ask is the black button**, with its key on a yellow `Tag`, written as the system writes it. It opens and closes the
  line beside what is picked. While Agent is in view with a black button that asks for a yes, Ask is outlined, at the
  same size and the same place. That button is a `YesButton` (`src/components/ask/YesButton.tsx`), which says by itself
  that it is there, also when it is scrolled away or busy. A new black button in Agent is one too; Send is the only one that is not.
- **Where the room is too small, the tools scroll and Ask stays** (`ToolStrip.tsx`). `src/lib/barTools.ts` says how wide
  the part that scrolls is: its right edge falls in the middle of a tool, at the start and wherever it stops, and at the
  end its left edge does. A finger and a trackpad push it sideways and it settles on a stop. A wheel over the bar goes
  from one stop to the next, and the canvas does not move. Tab goes through every tool.
- The tool in use is whole in view each time it changes, whatever changed it, and each time the room does. So is the one
  that has the keyboard, with its ring. Between two changes, one can scroll it away.
- Mark is one tool among the others: the bar stays as it is while the pen is on. It is the one tool to comment with, and
  has two keys, M and C: its tip and the list of shortcuts show both.
- At 900px and under the bar is the one from before, until lot 9: Talk, Ask, the tools without Vector path, then "…"
  with the rest. It takes the same list of tools and the same button.

## The line beside what is picked

- `/` or Ask in the bar opens it for an editor on a computer (`AskBeside.tsx`), and Ask again closes it. ⌘/ opens the
  tab Agent. Nothing opens it by itself, and it moves nothing: not the canvas, not a column, not the open tab.
- It is `glass-strong` with corners of 12, on two lines: a yellow `Tag`, the field and Send, the one black button; then
  "+" and the word "Skills" at the left, and the menu of the model at the right. "Skills" opens the list of `/` in one
  press, and the keyboard stays in the field. The field grows to 5 lines, then scrolls.
- What goes with the words stands between the two, a chip each with its cross (`ExtraChips`, as in Agent): the frames and
  pages named with `@`, then the pictures. Past three lines of chips, they scroll.
- `@` and `/` open the two lists of Agent (`useAskMenu`, `askEntries.tsx`), with the same rows, search and keys. The list
  is as wide as the line and 6px from it, on the side away from the thing, or on the other when there is no room
  (`listPlace`). It is 288px tall at most, or 40% of the window, then it scrolls. It may lie on the canvas and on what
  stands above the bar, never on the line, a column, a head or the bar. Esc closes it alone.
- Names go first within what one request carries, and the thing always goes: with 12 frames picked and one more named,
  the tag says "11 of 12 frames".
- "Past conversations", in "+" and in the list of `/`, closes the line, which keeps its words, and opens Agent on that
  list, also from a folded column or from Design.
- A picture is pasted, let go over the line, or chosen from "+". What is wrong with one is one line, in the words of
  Agent. A text pasted with a picture stays a text.
- The tag names what will change: the element as Layers names it, the frame, "3 frames", "12 of 15 frames" past what one
  request carries, or the open page. A long name ends in "…" and is whole under the pointer. The label of the field says
  it to a screen reader.
- **It is never covered.** What stands above the bar is a floor for it: with a thing low on the page it goes above the
  thing, or takes its place on the bar and lifts the rest. The notices go over it too.
- **It never hides what it is about** (`src/lib/besidePlace.ts`). It is 440px wide, or the room between the columns less
  12px on each side. It stands 12px under the thing, on its left edge; above it when there is no room; and 12px above
  the bar when there is room for neither, when the thing is out of view or when nothing is picked. The thing is the
  upright box round all that is picked. Two heads, two columns and the bar stay clear.
- It keeps its side while it fits there, and goes back to a better one once that one has 24px to spare. So it does not
  shake at a limit.
- While it is open, the small bar of an element and the size under what is picked are hidden. When it stands above the
  bar, the line of a tool, the cards of the agents and the notices go up over it. The menus of "+" and of
  the model open on the side away from the thing, one at a time.
- **A menu of the line stays 8px from it** as the camera moves, and changes side with 24px to spare, as the line does.
  Spread `useBesideMenu()` (`src/hooks/use-beside-menu.ts`) on its content, a `PopoverContent` or a
  `DropdownMenuContent` whose menu is `modal={false}`. Where no side has room for its foot and a few lines, the whole
  menu scrolls, foot included.
- Esc closes the open menu, then the line, and the canvas has the keyboard. A press anywhere else closes it and does what
  it does. A pan does not close it. A window that the line opened, Compare models, Connect an agent or New skill, leaves
  it open under it.
- Words that were not sent wait for the same thing, also after a reload, with the hour of the last letter under them,
  "Kept from 14:02", until one types. Another day has its date before the hour. Pictures do not outlive a reload, and
  the line says so. The words are one account's, and go when it signs out.
- **Until somebody has opened it in this browser**, `AskHint` stands at the place of a tool's line as soon as something is
  picked with Select: the name, `/` on yellow, "to ask for a change, right beside it." The name alone may end in "…"; our
  words take a second line. It stays while one drags or has the film open, and is away while one types.
  It comes after the line of a tool and after what `TuneLine` has to say.
- It says "Sending…" and closes once the server has the request. When it cannot be sent, one line in danger says why and
  Send is "Try again". Left meanwhile, a notice says it. The camera never moves.
- **What one asks there shows in Agent** as soon as the server has it: its words, then the agent at work
  (`showAskedBeside`, `src/lib/askField.ts`). What the column has in view stays, and the canvas keeps the keyboard. The
  last request sent wins, whichever is answered first. While the field of Agent holds words, a name or a picture that
  was not sent, Agent keeps the conversation it has.

## The small bar of an element

- It is over the top left corner of the element that is picked, 8px from it, or 30px when the element has its grips
  (`ElementBar.tsx`). It is `glass-strong`, 36px tall with corners of 10, and its buttons are 28px with glyphs of 16px
  (`SmallBar.tsx`).
- What it holds (`ElementTools.tsx`): `Ask` with its key on yellow, then Comment, Edit text, Code and Copy link to element,
  then "…", with a thin line after Ask and one before "…". Each glyph has its name in a tip and for a screen reader, and
  Comment its key. It does not name the element. Code has fill 2 while its panel is open, and "…" while its menu is.
- Edit text is there only for a text that one can edit, and that is not locked. Somebody who can only comment has Comment,
  Code and Copy link; somebody who can only look, a guest too, has Code and Copy link.
- Ask opens the line beside the element, as `/` does, and on a phone the conversation. It leaves no comment.
- "…" opens the menu of a right click on the same element, under itself. The rows are written once
  (`ElementMenuItems`), and `RowsFromButton` gives them the pieces of a dropdown. As every dropdown, it scrolls when it is
  taller than the room. Esc gives the keyboard back to "…" and keeps the pick; after a row pressed with the pointer the
  canvas has the keyboard.
- **One bar at a time.** While one writes, the bar of the text (`TextFormatToolbar.tsx`) takes its place, 8px over the
  text and with the same look: bold, italic, underline, strikethrough, a line, then the two lists. A press on it leaves the
  caret in the text.
- From 901px up it stays between the two columns (`src/lib/elementBarPlace.ts`). Where it fits it does not move. Pushed by
  a column, it takes 8px of air from it. On a frame that is turned, a push towards the element goes along its side, or
  the bar goes to its other side, so that it does not cover it. Under a head or the top of the window it goes below the element, and when the
  element fills the view it stays at the top of the view.
- The bar of the text and the code stand at the same place, by the same rule. The window of a comment stands beside
  the thing ([The window for two words](#the-window-for-two-words)).
- When the element is out of the view, all of it goes with it.
- A click with Mark opens its window also on a frame that is a picture of itself because it is tiny on the screen: the
  comment is on the frame at first, at the point one clicked, then on the thing once the frame, woken, has said what is
  there. On a frame with its document, the window opens once the
  document has said what is there. Another tool, Esc, another click or the frame deleted end the wait.

## Marks over the frames

The rules are in [interface.md, What is picked](design/interface.md#what-is-picked).

- `trace-line` is the line: 1px just outside the box it is on, at every zoom. `pick-square` is the 7px yellow
  square, its edge included, and `squareShift` (`src/lib/pickSquare.ts`) puts its middle on the line. Both divide
  by the `--zoom` of the Stage.
- `data-backdrop="light"` or `"dark"` says what is behind the marks inside it: black on light, white on dark, and
  a white line stands 1px off (`--trace-gap`). The Stage sets it for the page. A mark over an element sets its
  own, with `backdropTone` (`src/lib/backdrop.ts`).
- The background of an element is read by its frame's runtime with each pick, hover or change of the document:
  the first opaque one from its parent up. A see-through one is passed, and a picture or a filter means that it
  cannot be known, so black. An element that covers its whole frame, or goes past it on its four sides, takes
  the colour for the page: that is where its line falls.
- A line that crosses several frames (a guide, the box one drags, the magnets of a frame) takes the colour for
  the page. The magnets of an element take the colour for that element, until a copy of it leaves its frame.
- `DashedLine` is the dashed line, 4 on and 3 off: a hidden frame, the frame one measures to, the size at the start of a
  pull. That last one (`StartSize`) can lie over the thing itself, and has there the colour for the thing's own background.
- `LockedTip` is drawn in screen px in the label layer. It stays in the room between the columns when the corner of its
  frame is out of it.

- In Prototype mode what is picked has a yellow square of 9px in the middle of its right side, its 1px black edge
  included, and one can grab 14px there. The line one pulls from it is yellow, 3px, with a 1px black edge on each side and
  the same square at its end. The frame under the pointer has `trace-line`. The link of what is picked keeps that look, with
  no head of an arrow (`PrototypeOverlay.tsx`). The black is `--on-mark`, on every page.
- The square on what a slider moves (`src/components/grips/`) is the one of its row: 11px at every zoom, an edge of 1px in
  `--on-mark`, white while the value is the agent's, else the colour of who set it. It is caught from 12px on each side,
  the nearest one first. Under the pointer and in the hand it has 2px of `--trace` round it, and `GripLabel`: the name and
  the value on `on-black`, 24px tall, 6px over the ring, or under it where there is no room, never under a column. While
  somebody else pulls that slider, it goes with the thing, in the colour of its row and with the ring. Their name is on the row.
- While it is pulled, dots of 1.25px in `--trace` show where the thing can go, and a dashed line of 1px at 60% where the
  agent had left it, with its round corners. All of it turns with the frame, as the squares of the frame do; the label
  stays level.
- Where a square meets a corner or an edge of the frame, or the pin of a comment, the square is on top and is caught on
  its own 11px; all round it, the corner, the edge and the pin are. A pin that is open is over the squares. So the
  squares are drawn in the layer of the pins, which is over every frame (`src/components/PinLayer.ts`).
- With Select a press on a square pulls it. It first puts away the thread or the window for two words that is open, and
  gives the keyboard to the canvas. The tip of a pin waits while the pointer is on a square. With the pen there is no
  square, and a stroke starts there as anywhere.

- Where an agent would like it: a cyan square of the same size on its path, a dashed outline of the thing there, and the
  label "Time 16:00 ?". It cannot be pulled and lies under one's own square, which is still caught. The label goes while the one
  of one's own square shows.

- **What an open comment is about has the same line** (`AboutLines.tsx`), as long as its window or its thread is open:
  each thing, twelve at most, or the frame for the whole page, an image and a shape alone on the canvas. It has no
  squares and no tag, and takes no click. A comment off every frame, a drawing over nothing and a thing that has left
  the page have none.
- For a move, a dashed line of 1px, 4 on and 3 off, is where the thing goes: as wide as the thing beside it, in the
  middle of the space between two things, or between the first or the last one and the edge of what holds them. It is
  on the edge itself when there is no space, and gone once the thing is there.
- With the pointer on another thing, that one has its line and its black tag beside it. After a click with Mark the
  line is round the whole thing, the button and not its label.
- `useOpenAbout` (`src/lib/openAbout.ts`) makes the list from the `targets` of the comment, and it is the only thing to
  change for one more line. The document of the frame says where the things are, once and then when one has moved
  (`frameAboutRuntime.ts`): nothing that moves costs nothing. A thing without an id is found by its path as long as its
  tag and its words are its own. While the comment is open its frame stays a page, on the screen, also from afar.

## Who is there

The rules are in [interface.md, Who is here](design/interface.md#who-is-here).

- `useWhoIs()` (`src/lib/presence.ts`) says who somebody is: `you`, `agent` or `others`. It is the only thing
  that picks a colour for a person or an agent. You are your account, in every browser; a guest is the tab; a
  line of the activity has no account, so there it is the name. `useWhoWrote()` says it for a comment, which is
  an agent's when it has no account or when the canvas knows an agent of that name. The colour that the server
  sends is not read (`tests/whoIs.test.ts`).
- The three are `bg-you`, `bg-life` and `bg-others`, or `WHO_COLOR` for what cannot take a class. Words on them
  are `text-on-mark`. They are never mixed with white.
- `useFrameHolders` (`src/lib/frameHolders.ts`) says who holds a frame: the agent that draws it, you, then the
  others. Its line is `HeldLine`, and its squares take the colour of the first one. `FrameResizeHandles` are the
  squares of a frame you picked, which can be pulled; `HolderSquares` only say who.
- A name is always beside the mark or under the pointer: a `Tag` on the title line, which becomes a `RowMark` on
  a narrow frame, and a `RowMark` at the end of a row in Layers.
- `FollowFrame` is the 4px border while you follow somebody, with a black line inside it and a tab that names
  them and stops. The border goes round the canvas between the columns, and the tab hangs lower when it
  would run into an island or the head of the column.

## One tool to click and to draw

- Mark is for who can comment. Over the frames and the page its pointer is a yellow pencil (`cursor-mark` in
  `src/styles.css`), its tip at the point one marks. Over a pin, a window, a ruler or a column it is the pointer of that.
- **How far a press goes says what it is**, in px of the screen at every zoom: under 4px it is a click, from 4px a stroke,
  also when it comes back to its start. A finger has 8px, a pen has the 4px of a mouse. A press that stays still where a
  stroke would join the last drawing is a dot of it, the one of an "i". `markPress` (`src/lib/tools.ts`) is the only
  place that tells the three apart, and `joinsMark` the only one that knows the 1.4 s and the 90px.
- **A click is on what is under it** (`placeOfClick`, `src/lib/commentMove.ts`): the thing, the frame for its ground or
  its name, or the point of the page. It works on a locked frame, and on one with no document, where it is on the frame. The
  name under the pointer puts a line round the whole frame.
- **It picks nothing**: what is picked, the settings and the list at the right stay as they are. It closes the window
  that is open and opens its own. No ink shows before a press is a stroke.
- **Shift and a click adds a thing** of the same frame to the comment whose window is open, or takes it out
  (`commentToAddTo`, `src/lib/addThing.ts`, is the only place that says which comment a press adds to). The window stays, with
  its words and the keyboard. The comment's own pin lets that press through. The frame itself, by its ground or its name, is a thing like another. A card and the
  title in it are two. With no window open, on another frame, on the canvas, on the pin of another comment, or when the comment is not one's own
  to change any more, it is a plain click.
- Space, the middle button and two fingers move the page, and a right click opens its menu: none of them leaves a dot. A
  press on a button in the line over a frame, on a ruler or on the small bar of a thing is theirs.
- Mark moves no pin: a press on one opens it, and a stroke may start there. Select drags it.
- In the small bar of a thing, Comment is for who can comment and opens the same window. **Ask is for who can edit**: it
  opens the line that asks beside the thing, or Ask on a phone, and leaves no comment.

## What one draws

- With the pen on, the bar keeps its tools, with Mark pressed, from 901px up. There is no other bar. On a phone
  the pen has no bar at all: see [Mark on a phone](#mark-on-a-phone).
- Ink (`CanvasInk.tsx`) is `WHO_COLOR` of who signed it: yellow for you, pink for somebody else, whatever colour a
  mark had before. It shows while one draws it, while its thread or its window is open, and while its pin or its
  row in the list is under the pointer or has the focus of the keyboard (`src/lib/pointedComment.ts`). At any other
  time the page shows the designs and the pins alone, with the pen on too. A finger opens the thread, which shows it.
- It is 6px wide with round ends, 6 on the screen when one zooms out, and has no edge and no shadow. An arrow is
  a stroke from before: nothing draws one any more. Its head grows with its line.
- On something light it multiplies, so one reads the words under it. On something dark, or when nobody can tell (a
  picture, a gradient, a frame shown as a picture, an old mark), it is plain. Each stroke keeps what it lies on:
  `light`, `dark` or `page`, read when it is drawn (`src/lib/inkGround.ts`). `page` is the colour of the page for
  whoever looks: the theme, or the page's own.
- A stroke that meets several frames is plain as soon as one of them is dark or unknown. When all are light and it
  crosses the page, it is `page`.
- All the ink is in two elements straight in `.world`, one that multiplies and one that is plain (`InkSheets`): in
  the layer of the pins, which has a `z-index`, there is nothing to multiply with. The pins lie over both.
- It follows its frame when the frame is moved, turned, hidden or sent to another page, also while somebody drags
  it, and so does its pin (`shared/commentPlace.ts`). It is where one drew when the frame was turned already. What
  was drawn off every frame stays in its place. When the frame is deleted, the ink and the pin leave the page, the
  list and the count, and they come back with it after ⌘Z.

### A sketch

- A closed stroke where the page has nothing is a sketch: no text, picture, button or field with its middle in it. The section
  or the card that holds all of it does not count. Off every frame, on an image, or on a page that did not answer, it is a drawing.
- Its window says "Sketch", then "in" and its frame. Under the field, in 13px soft ink, what it looks like, which changes as one
  draws: "Looks like a photo, two lines and a button." When nobody can tell, there is no such line. It is about no thing, so
  no line stands round what holds it.
- **While its window is open, a stroke that starts in its box or less than 24px from it, on the screen, joins it**, however long
  one waits. A stroke that starts anywhere else closes the window and begins another comment. So does one that the server does
  not take, since somebody answered or an agent has it: it goes to a comment of its own, and nothing is lost.
- A press that stays still in the box is a dot for 1.4 s after a stroke, then nothing. A dot is no part of the sentence. Beside the box it is a click. Shift and a
  click adds no thing to a sketch.

## Pins and threads

- **One pin for every comment**, clicked or drawn (`CommentPins.tsx`): 24px, round but for its bottom left corner
  (`pin-shape`), a 1px black edge, one letter, on the colour of who wrote it. It has no number, no colour of an
  intent, and one size at every zoom. A mark from before that was green or blue says "Keep" or "Idea" before its words.
- The pin of a click is on its point, and can be dragged. With several things it is on the last one added, and goes back when that
  one is taken out. Dragged to another thing of the frame, it takes that one in place of the last. The pin of a drawing is off the top right corner of its
  ink, and moves only with its frame.
- **While one drags a pin**, what is under it has the thin line and the name of a thing under the pointer, and the line above
  the bar says "Let go to move it. Esc puts it back." (`src/lib/pinDrag.ts`). A dashed pin stays where it was,
  black with a white line round it, so that it shows on any page. Esc puts it back and does nothing else. When the server does not take it, a notice says "Could not move it. Try again." No line above the
  bar at 900px and under.
- **A comment has one menu of its own** (`CommentMenu.tsx`), on its pin and on its line in the list, with a right click, the menu key or
  Shift F10: Open, Copy the link, then Solve under a line. A solved one has Open again, Go to it and Copy the link,
  between the two lines of [the page before it](#the-page-before-a-comment) when an agent did it. Who can only look has neither
  Solve nor Open again.
- **Going to a drawn comment**, from the list or a link, shows the whole drawing with room for its thread
  (`src/lib/drawingView.ts`). The view zooms out when it has to, and never in.
- All the pins are one layer over the frames: no edge of a frame cuts one, and no frame covers one. In the page
  they come before the frames, in the order of the list; the newest is painted on top, and the one under the pointer
  or with the focus over all but the squares of the sliders. So two at one place are two stops of Tab. The columns, the bar and the head stay over them.
  The small bar of an element is drawn in that layer too, over every pin, so that no pin takes its presses
  (`OverPins`).
- They stay when Mark is put away. ⇧C hides and shows them. While Mark is on they always show.
- **A pin is a button.** With nothing picked, Tab goes from one to the next, and the view goes to one that is out
  of sight. Enter opens it. Its name is who wrote it, the words, and how many answers.
- Its tip is the shared `Tooltip`: who and when, for somebody else's; the words; how many answers. A comment without
  words gives what it is about and what the ink says of it: "Small line, goes away". `wordsOf` (`src/lib/aboutComment.ts`) is the one place that finds them, for the pin,
  the tip and the list.
- **The tip never hides what one drew.** The tip of a click is under its pin, in its middle. The tip of a drawing is
  under its ink, else beside it or over it, between the two columns, under the head and over the bar. When every side is
  too small, it goes where the least ink is under it (`placeTip`, `src/lib/tipPlace.ts`). It follows the camera.
- **The edge of a pin is one black pixel.** Each pin falls on whole pixels of the screen once the canvas is still
  (`pin-point` in `src/styles.css`, `src/lib/wholePixels.ts`). While the camera moves nothing is written for it.
- With the Hand, Space or the middle button, a press on a pin moves the view, and with the pen a stroke may start
  on one. A press that stays still opens it, but not with Space.
- **A mark that was never sent** (`OnlyYou.tsx`) is on the page of its author alone, with the pin of any comment. Its
  tip, its row in the list and its thread say "Only you see this". The row and the thread have Share, outlined, and the
  bin. It has no Solve, no field to answer and no link, its words do not open again, and "Ask an agent" does not count
  it.
- **Who is on it is one square of 10px at the top right corner of its pin** (`AgentSquare`), 3px out of it: white when an
  agent was asked, cyan when it is on it, danger when it did not finish, or did not do it. The pin keeps its letter and its
  colour. The squares are drawn after every pin, so a neighbour hides none; only an open pin covers one. The name of the pin says it in words.
- **An agent does its comments one at a time.** It is on the first one still open, in the order it took them, and the
  others are next. `agentWork()` (`shared/agentWork.ts`) is the one place that says so, for the pin, the list, the thread,
  the ink and the server. The ink of the one it is on shows for everybody, as long as it is on it and the pins are shown.
- **One line says it in the list and in the thread** (`AgentLine`): "Waiting for Claude Code", "Claude Code is on it" with
  a small cyan mark that pulses, "Next" for each one after it, or "Diazo did not finish" in danger, with why and Retry for who
  can edit. "Did not start" is for a request that nobody took. A reader hears "Next for Claude Code", there and on the pin. In the
  thread, one that waits adds "Asked 9 min ago, not picked up yet." The list adds it once ten minutes have passed. When its agent
  had begun, both say "It went quiet." or "It was disconnected." instead.
- **"Give it to Diazo"** (`GiveToDiazo`) is under that line while a comment waits for an outside agent, for who can edit: outlined,
  28px, never cut. When it goes, the keyboard goes to the thread, or to the row in the list.
- **"Claude Code did not do it"** is in danger too, when the agent said so itself. In the list its last answer is under it,
  three lines at most; in the thread that answer is among the messages, and the line does not repeat it. **"Say it again"**, for
  who can edit, is an outlined button of 28px at the place of Retry. It opens the thread with "@Claude Code " in its field, before what one
  had begun to write, and the keyboard is there. Nobody is asked until one sends.
- **A run that nobody came for** (`NobodyCame`) has a white square, then "Claude Code has not looked yet" with the name in 500 and the
  rest in soft ink, "Your 3 comments have waited 24 minutes." in ink, and "Give them to Diazo". Disconnected, it says "Claude Code
  was disconnected", "Your 3 comments are still on the page.", and "Connect it again" stands first, for the one whose agent it was.
  Who cannot edit reads the two lines alone. In the list of the runs the two sentences are the line under the title. Above the
  bar its card is taller than the others: the two sentences, whole, then "Connect it again" by the same rule, "Give them to
  Diazo" and Stop under them. Given away, the run says "Noé gave the comments to Diazo", and its card "now with Diazo".
- **A click opens its thread** (`ThreadWindow.tsx`), one at a time: 340px, the surface, the corners and the place of the
  window for two words (`useWindowPlace`), beside the pin and never over it. At its head, the thing, "in" and its
  frame, Solve, the link and a cross. Then the messages, and under them who is on it. At its foot, one field:
  Enter sends, Shift and Enter starts a line.
- What does not go stays in the field, under "Not sent. It may be solved already." and "Try again". What one typed
  and did not send waits in its thread and in its line of the list, which share it, until the tab closes.
- A Solve or a Retry that does not go through says why beside its button, in the thread and in the list (`useAskAction`), and
  the next press tries again. The thread closes only once the comment is solved.
- **What an agent solved waits to be seen.** The pin of a comment that an agent was asked for, took and solved is black
  (`bg-tag`) with a white tick, at the place it had, for its author and for whoever asked. Its edge is 1px of `--on-tag`,
  white in both themes, so that it shows on something dark. It cannot be dragged. Nobody else sees it, and a comment that
  a person solved has none. `unseenSolved` (`src/lib/solvedPins.ts`) is the one place that says which. It is not counted,
  and ⇧C hides it with the others.
  - Its tip says "Claude Code, 5 min ago", then what the agent said it did. Its thread has no field to answer: the words,
    "Solved by Claude Code, 5 min ago" (`SolvedLines.tsx`, the same in the list) and "Open again".
  - What the agent said it did is its last answer in the thread, else "Done, without a word.".
  - Once opened and closed it is gone, in every tab of this browser. What one has seen is kept for each account and
    canvas, and forgotten on log out. It goes by itself after seven days, or with the newest hundred.
  - With its thing gone it stands where one clicked, else at the top left corner of its frame, in the row of the others.
  - **For who can edit, a click on it opens a menu** (`DoneMenu.tsx`) in the place of the thread, 4px at its right: "Done by Claude
    Code" in soft ink, then lines of words alone, "Do it another way" and "Say one more thing", between the two lines of [the page
    before it](#the-page-before-a-comment). It shows once one knows whether it has these two. Closed, the pin is gone, as after a thread.
  - "Do it another way" goes at once. When it cannot, the pin stays black: the wall opens with no task left, else a notice says
    it. "Say one more thing" opens the thread with the keyboard in its field; closed with nothing written, the comment stays solved.
  - The words of that button are in the language of the reader, and in English for the agent (`shared/buttonWords.ts`).
- **The end of an ask is one notice** (`src/lib/askNotice.ts`), to the person who asked, in the tabs they have open on the
  canvas: "Claude Code solved your comment in 23 seconds", "did your sketch in 23 seconds" for a sketch, "solved 1 comment in 23 seconds" for somebody else's, "solved 3
  comments", "solved 2 comments. 1 is still open.". It stays ten seconds. None solved, no notice. "Saved to Memory" is
  not said for the comments it speaks of.
- **A solved comment has "Open again"**, for who can comment: in its thread at the place of Solve, outlined, and in its line
  of the list under its answers, outlined and 28px (`OpenAgainButton`). The keyboard then goes to the field of the thread. When it cannot
  open, a notice says why.
- **A link to a solved comment** goes to its place, opens no thread, and a notice says "This comment is solved" with "Show
  it": the list opens in the tab of the solved ones, and the line is on `bg-sub` until the next press. A link to one that is
  gone says "This comment is not here any more." A guest, who has no list, reads the notice without "Show it".
- A click on one's own first words opens the window for two words on them, until somebody answers or an agent has them.
- **Who is on it has Stop at its right** (`AskRunLine.tsx`), in a thread and in the Comments list, for who can edit. Stop ends the
  whole ask, and its tip says how many comments that is. Then a square in soft ink, "Claude Code stopped" in 500, and under it at
  12px "By Noé, after 2 min. Nothing changed." with "Ask again", outlined, 28px. It goes once somebody is asked again, or solves it.
- **A thing that left the page** (`GoneLine.tsx`): "Button, not here any more" in soft ink, then "Point at it again", outlined,
  28px, under the words of the comment in the list and in the thread. The name alone ends in "…". Who can only look has the
  sentence without the button. It says nothing while an agent writes the page or has the comment, and goes with nothing to
  press when the thing is back. A thing that is hidden has not left.
- **A thing that somebody changed since** (`ChangedLine.tsx`): "Inès changed it 5 min ago", or "You changed it 5 min ago", in soft
  ink at the same place, then "Solve", outlined, 28px. The name alone ends in "…", and the time moves by itself. Who can only look
  has the sentence without the button. It is about the HTML of the thing and what is in it: a change elsewhere in the page, a style
  written elsewhere and the place of the frame are none. It comes two seconds after the writing stops, and goes with nothing to
  press when the thing is what it was. It says nothing while an agent writes the page or has the comment, and never stands beside
  the line of a thing that left. With several things, it is about the last one that changed.
- Its pin stays where one had clicked, at its ink for a drawing, or at the top left corner of the frame without a point.
  There, the pins stand side by side. While an agent writes the page, no pin moves.
- "Point at it again" closes the thread, goes to the frame and takes the pencil. The line above the bar says "Click the thing
  this comment is about. Esc leaves it as it is." The next click on a thing moves the comment to it, and the tool one had
  comes back. A click on nothing and a press that moves do nothing. A drawing put on another thing has the pin of a
  click, and its ink shows no more.
- **A question of an agent** (`CommentQuestion.tsx`) is its answer in the thread, with the choices under its words as
  outlined buttons, 28px at least, for who can edit. A long one takes two lines, never cut. The field stays: one can always
  type. While it waits the pin has no square. In the list the question stands under the comment with a cyan `RowMark`, the
  name, the time and the same buttons. Once answered, "Noé answered: Both" stands where they were, in the list until the agent
  says more. Neither the question nor the answer is there a second time as the last answer. Its run says "needs you", and "Answer", in Runs and on the card above the bar, opens the thread of the first
  question: there is no other place to answer.
- **Two ideas** (`IdeaButtons.tsx`) are such a question, with "Use A", "Use B" and "Two others" for buttons, and "Choose" in place of
  "Answer" in Runs and on the card. When the thing was changed since, one sentence takes their place, "The title was changed
  since. Idea A takes its place.", with "Use A" and "Cancel". With the thing gone, the two "Use" are off and their tip says why.
  "Two others" goes while the agent looks for them. Then "Inès took idea B" stands there, and the thread and the list say
  "Solved by Claude Code, idea B". Who took it reads one notice, "Idea B is on the page.", with "Undo", and has no black pin.
- **The card of two ideas** (`IdeaCard.tsx`). While they wait, the pin is 40px wide and says "A B". On a computer a click on it
  opens a card of 320px in place of the thread: "A B", the thing, "two ideas from Claude Code"; then Before, Idea A and Idea B on
  a `Segmented` of 36px, where each is a stop of Tab; then "Two others" and the one black button, "Use A". It starts on idea A, and
  the page shows what is chosen, to this person alone. It comes once the page has drawn idea A, at its place, so that it never moves
  from under a press; after 3 s it comes anyway. One that takes the place of an open card comes the same way, on its own idea A, and
  the frame of the first has its page back. The card is under the thing, else beside it or over it, and never on the
  bigger of the two ideas nor on the pin. The thing has no line meanwhile. Enter on an idea takes it, on Before it does nothing, and
  "Use A" is off there. When the thing was changed since, the sentence and its two buttons take the place of the foot. The line above
  the bar says "Two ideas", Tab on yellow, "shows the next one on the page. Enter takes it." Who cannot edit has the three choices
  alone. When somebody else takes one, the thread takes the place of the card. "Open" in the menu of the pin, the list and a phone
  have the thread.
- Who can only look has no Solve, and reads "You can read here. To reply, ask …" with the owner's name in place of
  the field.
- Esc puts one thing away at a time: the slider in the hand, which goes back to its value, or the field that asks for
  one when it has the keyboard; the stroke under the pen, the list of names, then the window for two words, the
  thread or the line that asks, the tool, then what is picked. The focus goes back to the pin, or to the row the
  thread was opened from.
- **The thread, the window for two words and the line that asks are never open together**: they stand at the same
  place, and the one that opens closes the other. What was not sent is kept. Words that nobody has, neither the server nor
  the browser, keep their window, and no line opens. When a save fails after its window closed, the window comes back once the line is closed.

## The list of comments

`CommentsPanel.tsx` and `CommentRow.tsx`, the same in the right column and in the sheet of a phone.

- Two tabs, "Open 4" and "Solved 1" (`TabsList variant="line"`), count the page one looks at. They stay in place and the list
  scrolls under them.
- **An open line** has the pin of its author, 24px, then the name in 500 and when, the words in ink, and the thing and its frame in
  soft ink: "Title, Landing Hero". Without words, what was shown takes their place, and the last line has the frame alone. Words past
  three lines end in "…". A line of 1px stands between two comments. A click or Enter goes to the comment and opens its thread.
- **Once somebody answered**, the last answer is under it with a `RowMark`, "2 replies" when there are more, then the field "Reply",
  which grows to four lines, and Solve. With no answer yet, both are in the thread, and Solve in the menu.
- Under the words and before the field there is one place, `RowStanding`, for what a comment says of itself: what an agent
  asked, with its buttons, who is on it, then the thing that left, or who changed it since.
- When somebody else solves a comment while there are words in its field, its line stays with the open ones: "Solved by Noé", and Open
  again in place of Solve. It goes once the words are gone.
- **A solved line** is in soft ink: "Landing Hero, solved by Noé yesterday". A click or a key unfolds it in its place: the answers,
  Open again, and "Go to it", which goes to its place and opens nothing.
- **An empty tab says why**: "No comments yet" with "Add a comment", which takes Mark; "Nothing open"; "Nothing solved yet". Who
  cannot comment reads the first line alone.
- The list comes back where it was: its tab, how far down, the unfolded lines, and the line that had the keyboard.
- `useWhen` writes the age of a line again only when it may read otherwise. A date is slow to write, and a list has two hundred.

## The page before a comment

- `PutBackLines` (`src/components/PutBackLines.tsx`) is the two lines of a comment that an agent did, inside a menu:
  "Look at before", with "As long as you press", first, and "Put it back" last, under a line. For a sketch they are "Look at my sketch" and
  "Back to my sketch". The lines of the menu are its
  children. The menu of a comment holds it (`CommentMenu.tsx`), on the black pin and on a solved line of the list, and so does the one that a click on the black pin opens (`DoneMenu.tsx`). Who
  cannot edit has neither, and neither shows for a comment with no page from before.
- **The notice that ends an ask has "Undo"** (`UndoWord.tsx`), for who can edit and while the page from before is here: it puts
  back all that this ask did, and opens its comments again.
- A line that is off is soft ink with `aria-disabled` and stays reachable. "Look at before" is off until the version is
  here. "Put it back" and "Undo" are off while an agent is on the page or without a network, and their tip says why. At 900px
  and under the line says it itself.
- **Another page for a moment** (`src/lib/pageShown.ts`, `showPages` and `showPagesOfNow`): the frame's document is told
  another page and nothing is loaded again. Nothing on the canvas moves, the frame keeps its size, and checks, pins and
  thumbnails read the page of now. A frame that was not there is not shown. The ink of the comment is on the page.
  `useHoldToShow` holds it with the pointer, a finger, Enter or the space bar, and ends it however the press ends. A screen
  reader presses once to look and once more to come back.
- `PutBackAsk` is the window that asks before more than the comment's own work goes: one sentence for each thing that goes
  with it, then "Cancel" and "Put it back" in danger. `putBack` (`src/lib/putBack.ts`) is the one way in, from a menu or a
  notice.

## The window for two words

One window for what one drew and what one clicked: `MarkWindow.tsx`. At 900px and under it is in the foot
([Mark on a phone](#mark-on-a-phone)); what follows about its place is for a computer.

- It is 304px wide, `glass-strong` with corners of 12 and the shadow of a menu, in the px of the screen. At its head, on one line,
  the name of the thing in 500, then what the ink says of it in soft ink ("Small line goes away", `ThingLine.tsx`), and
  the bin. When the ink says nothing of it, "in" and its frame come instead, if there is room for the whole of it. When
  the line is too long the name is cut first, down to four letters, and "goes away" never. A thing whose frame did not
  answer has its name in Layers (`src/lib/thingName.ts`). Under it, one field of 36px that grows to six lines. At its foot, in 13px, whether the server has
  the words.
- It stands beside its thing, so it may lie on the next one to add. When the pointer moves over it with Shift held, or is pressed there, it is out
  of sight and lets the click through (`useStepAside`). It keeps the keyboard, and is back as soon as Shift is let go or the
  pointer has left. Over a field that has words it stays, since Shift and a click selects there.
- With several things, its head counts them, "2 buttons" then "one comment for both", or "3 things" then "one comment for all"
  when they are not of one kind. Each has its line. The last one cannot be taken out: the bin is for that. After twelve, the
  foot says "Twelve things at most." until the next key or the next change.
- It stands beside the thing, then under it, then over it (`src/lib/windowPlace.ts`), 12px away: never on what was drawn or on
  its pin, and whole in the room between the columns and over the bar. It keeps its side while it grows, and
  follows its thing when the view moves. It goes over the cards of the agents, never under one, unless
  it would then hide its thing. When nothing is free it takes the corner that hides the least ink.
- "Saved" with a tick is the answer of the server, never the click. It goes at the first key. **"Saved on this computer"**
  has the same tick and the same soft ink: the browser has it and the server does not. It says "Saved on this phone" at
  900px and under. With a network it waits two seconds, so that a normal save never shows it; without one it comes at once.
- What the server refuses has a danger edge, "Not saved" in danger with the reason, and "Try again" in black where that can
  help. It holds nobody: the window closes, and one draws on. Only when the browser itself cannot keep it (its room is full,
  or off) does the window wait: no other thing can be drawn or clicked, and a press brings the keyboard back to the field.
  Its foot says both reasons then: "Not saved. The server does not answer, and this browser cannot keep it.", or "The server
  did not take it, …" when it answers and cannot save.
- Enter, Esc, ⌘↵ and a press elsewhere close it, and the tool stays. Tab goes round the field, the bin and "Try again".
  Esc closes the list of names first. After it, the keyboard is the canvas's.
- **@ opens one list of names** (`MentionList.tsx`), the same in this window, in a thread and in the Comments list:
  "People", "Your agents", then "Diazo and its roles". A group with nobody in it is not there, and somebody who can only
  comment has the people alone. It is 320px wide, 402px tall at most, then it scrolls. It stands under its field, or
  under this whole window, else over it, whole on the screen, and clear of the bar and of the line over it.
- A person has a round and "here now" or "away". An agent has a square, cyan when it is here and white when not, and
  "drew this page", "connected" or when it was last here. Diazo has its square, and each role says what it does. A long name ends in "…",
  and what is said of it stays whole.
- **A name in a comment is a tag** (`NameTags.tsx`): black words on `--you` for whoever reads, `--others` for somebody else,
  `--life` for an agent, in the face, the size and the weight of the words around it. So one comment has two looks for two
  readers. It is so in the window, a thread, the list and the fields of the three. The tip of a pin keeps plain words.
- A name has its colour when whoever wrote it can call the one it names (`src/lib/nameTags.ts`, over `namedPieces`). An
  agent's name stays plain in the words of somebody who can only comment, and an outside agent's in the words of an agent.
  So does a name that two people share, once it is sent, and a name inside an e-mail address.
- The ground takes no room. It goes 2px past the letters on a side where there is a space, and a name on two lines has it on both.
- In a field the tags are a layer behind it (`NamedTextarea`, `NamedInput`), hidden from a screen reader. The layer draws all the
  letters, since those of a name are black in the dark too, and those of the field are see-through (`letters-behind`).
  It scrolls with the field. While one composes letters, the field shows its own, and in the dark no tag.
- The letters narrow the three groups at once. The first line is on fill 2. Up and Down move it, Enter and Tab pick it, and Esc
  closes the list alone. A mouse at rest does not take the line from the keys, one that moves does. The
  keyboard stays in the field. The agent that drew the page comes first, and one that nobody saw for thirty days has no line until
  one types its name.
- For 1.4 s after a stroke the pen goes through it, except on its field and its bin, so that a second stroke can join.
- While a comment is on its way, the layer of the pins draws its pin (`data-click-pin`, `data-drawn-pin`).

### What the server does not have yet

- Its pin is a pin like the others, and a button (`data-unsent`): its name ends with "Saved on this computer", it opens the
  window, and it cannot be dragged. Refused, it is "!" on danger: nothing else has that mark. When its frame is gone it stays
  where it was put on the page.
- In the list it has its row (`UnsentRow`), with the author, the words, and under them `UnsentLine`: the same words as the
  window, or "Not saved." and why. New words on a comment that the server has show in its own row and in its thread.
- `OnlineButton` is a `Button` that needs the network: Solve, Send of an answer, Send of a request to an agent. Without
  it, it is off and its tip says "No connection". It keeps the focus (`aria-disabled`), so the keyboard and a reader hear why.
- "Log out" with comments that are only here asks with a `ConfirmDialog`: how many, "Stay", which has the focus, and "Log
  out" with its words in danger. Home shows a `Callout`, once, for a canvas that is closed since (`ClosedCanvases`), with
  the words to copy.

## Mark on a phone

At 900px and under, while the pen is on (`PhoneHead.tsx`, `PhoneFoot.tsx`), and what one then asks of an agent.

- **The head** is as wide as the screen, 56px, on paper with a 1px line, in the place of the two islands: a cross of
  44px that puts Mark away, "Mark", one line under it ("Draw with one finger", "Comment only" or "Reconnecting…"), and,
  when there is one, the number of open comments, which opens the list. `PhoneHead` is one component for whatever one
  does and then leaves: the page of agents has it too.
- **The foot** is paper with top corners of 16, as wide as the screen up to 640px, then 560px in the middle. It has no
  tools. It holds the window for two words, else the open thread (half the screen at most), else one sentence: "Draw
  on the page. Two fingers move it.", "You can draw and comment.", or "Tap the thing this comment is about." A thread
  opens in it too with Mark away, in the place of the bar. Who is on it, with its buttons, scrolls with the messages, so
  that the field always has its place.
- **Nothing else floats over the page** while the pen is on: no bar, zoom figure, first steps, note of access, card or suggestion. A notice
  stands above the foot.
- **What one touches is 44px**, the foot's buttons and fields and the touch area of a pin. Where two pins are closer,
  the nearest opens (`meantPin`, `src/lib/pinTouch.ts`).
- **The keyboard comes only when one touches the field.** The window is there at once after a tap, and after a stroke
  once no other can join, never under the finger.
- **The page goes up by what is missing** for the foot not to cover what one writes about, also above the keyboard, and
  comes back by as much; the zoom never changes, and nothing moves under a finger (`use-page-lift.ts`). What is taller
  than the room shows its top and its pin. Held sideways, with a keyboard that leaves less than 320px, the head gives
  way while one types. The keyboard is read in one place, `visibleWindow()`.
- **Two fingers** move and zoom. The stroke under way is dropped, and nothing is drawn or clicked until every finger is
  up.
- **"Ask an agent"** is there for an editor, 44px tall and as wide as the list, over its two tabs (`AskAgentPage.tsx`). It opens a page as
  large as the screen, which comes and goes as a sheet does: `PhoneHead` with a cross, "Ask an agent" and "3 comments on Record", or
  "3 comments" when they are on several frames. Under it, the choices of the menu of a computer in the same order (`useAgentChoices`),
  each with its square and what it is under its name: "Drew this page, here now". "Copy for another agent" and "Connect an agent, By
  MCP" come last. Choosing an agent asks, and closes the page and the list. The cross asks nobody and gives the list back. With nothing
  to ask for, the button is in soft ink on fill 2, and a notice says why.
- **A run on comments is one black line there, and no card** (`AskStrip.tsx`): 56px tall at least, 12px from each side of the screen, up to
  536px. "Waiting for Claude Code", then "Claude Code is on 1 of 3" (`stripWords`), and once it is over or waits for somebody, the title
  of its card and where it stands. Its one button, "See them", black on yellow, 44px, opens the list, where Stop is. There is one at a
  time, for the run that would have the first card. The other runs keep their cards, over it. It stands on the bar, and the zoom figure
  and the notices go up by its height (`--strip-room`). With the pen on it is in the foot, over the sentence. It is not there while the
  list, a window or a thread is open.
- **The microphone** of the field writes after what is there, once (`use-heard-words.ts`). It is not there where the
  browser cannot listen, and hears nothing more once the window closes, another opens or Mark is put away.

## The line over a frame

The rules are in [interface.md, Statuses](design/interface.md#statuses).

- `FrameTitle` draws it all, in this order: the name, the lock, the marks of a synced and of a GitHub frame, LIVE,
  the words of an agent, who is in the frame, what the checks found, then the status.
- `StatusShape` is the shape, 12px: `ring`, `disc`, `half`, `tick` or `square`. `statusLook()`
  (`FrameApproval.tsx`) picks it: the five default statuses keep theirs, a status that a workspace made has the
  one of its category in its own colour. `FrameStatusMark` adds the name for a screen reader, and who and when
  under the pointer. Changed after its approval, it is a clock and "Look again"; in Layers, the clock alone.
- While an agent draws, its `Tag` stands in place of the shape: "Diazo, 3 of 5". In Layers the shape stays, after
  the name of the agent.
- On a page with its own colour (`data-page-colour`, set by the Stage), the words and the shapes take `--trace`,
  the colours of a workspace and `--fix` too. Tags keep theirs.
- On a frame that is small on the screen, things leave in one order (`TITLE_LEVEL`, `src/lib/titleFit.ts`): the
  name is cut, each word becomes its `RowMark`, then the marks of the source go, and the lock.
  The shape never goes. A new thing on the line takes its place there with `titlePart()`.
- Under 8%, a frame that shows less than 26px wide or 22px tall has no line at all (`hasTitleLine()`), so that no name
  lies on another frame. Layers has its name.
- What the checks found shows while the pointer or the focus is on the frame, and only in the room that is left. A
  screen reader has it at rest too, once, whatever the room. It announces nothing by itself.
- In dark, the disc of "Changes requested" on the picked row of Layers takes `--danger`: `--fix` on fill 2 is under 3:1
  there.
- In Layers the shape and the squares hold fixed places at the end of the row. The lock and the eye come before
  them.
- The mark of GitHub is the full one, 13px (`BrandMark`): in ink once the frame is drawn, in soft ink while it waits.

## Motion

Tokens in `src/styles.css` and mirrored for script in `src/lib/motion.ts` (`DURATION`, `EASE`,
`SPRING`, `staggerDelay`, `useReducedMotion`, `animate`); `tests/motion.test.ts` keeps the two in
step.

- Durations: `--dur-instant` 80ms (hover in), `--dur-fast` 140ms (hover out), `--dur-press` 160ms
  (press), `--dur-base` 200ms (enters, tab glide), `--dur-slow` 280ms (panels, shared expand),
  `--dur-slower` 420ms (number roll). Tailwind: `duration-instant|fast|normal|slow|slower`.
- Curves: `ease-abyss` (`cubic-bezier(.23,1,.32,1)`, every chrome move; `ease-out`, the enter
  curve, is the same), `ease-in-out` (between two states), `ease-exit` (leave), and three
  springs as CSS `linear()`: `ease-spring-soft` (400ms: dialogs, toasts, shared expand),
  `ease-spring-snap` (320ms: the sheet under a segment, the thumb of a switch), `ease-spring-pop` (450ms:
  something landing).
- Enter: opacity 0→1, 6px up, .98→1 (`animate-enter`). Exit at 70% of the time on `ease-exit`, 4px
  down, no overshoot (`animate-exit`). Stagger 30ms over the first eight items
  (`stagger-children`). Hover is colour only, 80ms in / 140ms out. Press scales to .97 over 160ms
  (`press`).
- AI states have a cyan mark (life) beside ink words: the status label rolls through steps beside a
  square that pulses, and folds to "Thought for 12s"; streamed words fade in (`word-in`); a frame being written has a
  still line and four cyan squares.
- Never animate zoom, pan, arrow nudges, undo/redo, typing or Tab selection.
- Reduced motion: transforms become 120ms opacity fades; the pulse holds still. A
  global rule in `src/styles.css` enforces it; script animation goes through `animate()`.

## Theme

- **Light is the default**: a browser where nobody chose a theme opens in light. A choice already made
  is kept, and only "system" follows the OS. `.dark` on `<html>` switches every token above. The shadcn semantic set
  resolves through `--paper` / `--ink`, so `.dark` redefines only the primitives and shadows.
- The preference (`light` / `dark` / `system`) lives in `localStorage` under `doop-theme`, per
  browser. `index.html` paints it before the bundle loads; `src/lib/theme.ts` owns it after that
  (`initTheme()` in `main.tsx`, `useTheme()` in components), and `tests/theme.test.tsx` keeps the two in
  step. Controls: Settings -> Appearance and
  the account menu.
- Words and marks on an ink or a danger fill are `text-on-ink`, never `text-white`, so they flip with the
  theme. Words on yellow, cyan or pink are `text-on-mark`, black in both themes. Words on a tag are
  `text-on-tag`, words on a distance `text-on-trace`, and words
  on the blue labels of a prototype `text-on-overlay`. `text-white` is
  for dark overlays, which stay dark in both themes.
- `Switch`, `Checkbox` and the dot of a live frame hold 3:1 on their fill in both themes, in the contrast test.

## Marks (Diazo)

The product is **Diazo** (a non-commercial fork of doop; doop's name and Disc-D logo are its
owner's trademarks and are not used). The mark is the ring of six ellipses that Marlay Traoré drew for
[Diazo's identity](https://www.marlaytraore.com/work/diazo). Its numbers are in `src/lib/diazoMark.ts` and
nowhere else: the components draw from there, and `scripts/brand-images.ts` makes every icon and SVG file from
there.

- **In our pages** the mark has one colour, that of the text: ink on light, white on dark. It is never red there,
  and it has no tile. **16px at least**: smaller, the ring cannot be read.
- `DiazoMark` is the ring in the colour of what is around it, and `Logo` the ring in ink (`src/components/Logo.tsx`).
  Neither says anything to a screen reader: the button or the link around it has the name.
- `Wordmark` (`src/components/ui/wordmark.tsx`) is the ring with the word, 22px tall (`sm`) or 28px: the head of the
  sign-in, of a page that is not there, and of the pages on a phone. The word is Roboto Mono, outlined, so no font
  loads. A screen reader reads "Diazo" once. Prose writes "Diazo" too.
- **Outside our pages** it is white on a red tile (`TILE`): `#F10953`, which fades to `#FE5C8E` over the last 28%.
  The size on the screen decides, not the size of the file:

  | Tile                                       | Shape                                            | Images                                                                                                     |
  | ------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
  | small, a ring of 76%, seen at 48px or less | edge to edge, corners of 4.5 out of 24           | the three favicons, the four `logo.png` (one and the same image), `icon-16`, `-32`, `-48` of the extension |
  | small                                      | square, the app cuts the corners                 | `AppMark` of the iOS app                                                                                   |
  | large, a ring of 54%                       | a rounded square with a margin, 100 out of 1024  | `desktop/app-icon.png`, `desktop/src-tauri/icons/*`, `icon-128` of the extension                           |
  | large                                      | square, no transparent pixel, the system cuts it | `apple-touch-icon.png`, `AppIcon` of the iOS app                                                           |

- The README has the three SVG files of `.github/assets/diazo`: ink, and white for a dark page.
- After a change to the numbers, run `npx tsx scripts/brand-images.ts`. Never edit an icon by hand:
  `tests/brandImages.test.ts` draws them again and compares.
- **The Diazo Agent** (the built-in agent; mention `@diazo`, `@doop` still routes) has no mark of its own: at the top
  of a canvas, in Agent, on a run or on a role (`RoleMark`), it has the face of every agent (`Avatar`). An outside agent
  has that face too, and keeps its `BrandMark` where one connects it.
- **The jellyfish** (`src/components/abyss/`): `AsciiJellyfish` is the agent's living signature, an
  ASCII field for the Sign in and Home heroes (`variant="hero"`) or one pulsing jelly of dots
  (`variant="mini"`); `JellyGlyph` is the agent's working indicator (18 / 20 / 24 / 28 / 32 / 44px).
  Usage and rules: [abyss.md, The jellyfish](design/abyss.md#the-jellyfish).

## Component catalogue (Storybook)

- `bun run storybook` serves the catalogue on :6006; `bun run build-storybook` writes
  `storybook-static/`. Config in `.storybook/`, stories in `src/stories/` (CSF3, `*.stories.tsx`).
  It rides on the app's own `vite.config.ts`, so Tailwind, the `@` alias and the fonts need no second
  setup, and the toolbar's theme switch flips `.dark` the way `src/lib/theme.ts` does.
- Foundations (colours, the type scale, radii, shadows, every icon) render from the live tokens;
  Primitives cover `src/components/ui`; Marks is the one page every logo and avatar comes from
  (Diazo, the faces of the agents, the brands);
  Shell shows the rail and the search palette with sample data; Agent shows a run, in Ask (the seven
  states, the steps, the words, the chips) and step by step in the tasks view. A new primitive is not done until it
  has a story, and a new screen starts from this catalogue rather than from a blank file.

## Component index (`src/components/ui`)

Screens compose these; they do not draw their own buttons, fields, sizes, weights or colours (an
ESLint `no-restricted-syntax` rule in `eslint.config.js` holds `src/pages/**`, `src/components/**`
and `src/integrations/**` to it, banning raw elements and `role="button"` divs, arbitrary and
stock Tailwind type sizes and radii, `leading-[…]` / `tracking-[…]` and hex colours; the type rules, with
`font-mono` and the weights past 500, hold all of `src`, and for the rest only the not-yet-migrated editor chrome, listed in `LEGACY_CHROME`, is exempt).
Each has a story.

- `Button` - three looks. The black one, once in a view: `primary`, `action` and `solid` (an older name each).
  Outlined, paper with 1px of `--edge` that turns to ink under the pointer: `default`, `clear`, `glass`, and
  `agent`, which has a cyan square before its words. Plain, nothing behind it until the pointer is there:
  `ghost`, `bare`. What deletes has its words in danger: `danger` and `danger-solid` outlined, `bare-danger`
  plain. `link` is ink, underlined. Off, a button is soft ink on `bg-fill-2`. Sizes: `sm` and `pill` 28px; `md`,
  `lg`, `bar` and `icon` 36px, or 28px in the editor; `icon-sm` 28px; `inset`, a glyph in something shorter than
  a button, sized by its caller; `inline`, a text action with no box at the caption step (`bare` in a selection
  bar, `link` in a card or a callout); `auto`, which grows with its lines.
  `IconButton` - a glyph alone, 28px with corners of 6, plain (`on` keeps fill 2, for a toggle or an open menu;
  `aria-label` required; `variant="primary"` the ink send button, `frosted` the opaque chip over a preview
  image, `danger` a row's remove ✕, and `frostedSurface` is that chip's surface for static marks beside it). **A
  glyph alone that is off has no fill**, only soft ink: on a glyph alone, fill 2 is what "on" looks like. The
  same holds for a plain `Button` of a size with no words (`icon`, `icon-sm`, `inset`), for `ToolbarButton` and
  for `inline`. **At rest a glyph alone is ink**, so one sees the difference: a screen writes no softer colour
  on it. The words of a plain button stay in soft ink, and so does a chevron beside words.
  `Pressable` - the chrome-less button a card tile, list row or inline text action is made of (focus line only);
  `MenuButton` - a dropdown trigger with a trailing chevron (`ring` in a header, outlined, `size="sm"` for 28px;
  `quiet` inside a composer, plain); `Chip` - a 28px suggestion on fill 2 with a 16px glyph (`ChipIcon`);
  `ToggleChip` - the chosen-one-of-many choices, 28px.
- `Input` / `Textarea` / `Field` / `Checkbox` / `Radio` / `Segmented` - form controls. A field is paper with a
  1px `--edge` ring, 2px of ink while one types and 2px of danger when it is wrong: 36px, or 28px in the editor
  and with `inputSize="sm"`. `Field` has a label in 500, 6px above, and `error`, **the reason a value is
  refused**: it shows in danger 6px under the control, and the `Input`, `Textarea` or `SelectTrigger` inside
  takes `aria-invalid` and `aria-describedby` by itself (`useFieldError`), so a screen reader reads both. Never
  draw the red line without the words. `Textarea variant="code"` is the HTML editor, ink on the ground colour,
  `hero` the borderless 32px composer line of Home, whose type `heroTextClass` repeats for the ghost suggestion
  over it. `Checkbox` is an 18px square with corners of 4, ink with an on-ink tick once on; `Radio` is 18px and
  round, a 5px ring of ink once chosen (`RadioMark` is the drawing alone, for a row that is itself the radio);
  `Switch`, an on/off that applies at once, is 36 by 22px with a 16px thumb, paper with soft ink while off, ink
  once on. `Segmented` lies on fill 2, 2px inside, with choices of 32px and 14px of air (24px and 10px in the
  editor), in 500 chosen or not, the chosen one on paper with a 1px line. `Select` - one value from a short list
  (`SelectTrigger` `size` sm 28px / md 36px or 28px in the editor / auto, `variant` ring, a field whose edge
  turns to ink under the pointer, or quiet, the bare soft-ink label and chevron of a row's detail line;
  `value=""` shows the placeholder and no `SelectItem` may use the empty string, so a real "none" needs a
  sentinel); `SearchField` - the leading-glyph search (`ring` a field, `bar` the palette's 48px top line;
  `size="header"` puts it on its own 40px row on a phone and caps it at 320px from md) wrapping a bare Input,
  with a `trailing` slot for a `Kbd`; `Kbd` - an 18px key cap, 12px Geist on a quiet fill, corners of 4, no
  edge.
  `StepSlider` - one pick from a short ordered scale (reasoning effort): the level named above a track filled to a
  square thumb, a dot per step, a native range input underneath. `variant="rail"` is a section of a menu: the
  label and the level on one line, a 4px rail, a word at each end (`ends`), a line on what the level changes
  (`hint`) or why there is none (`note`), as tall at every level, and ↑ ↓ left to the menu.
- `NumberRow` (`src/components/tune/`) - a number of a frame that is pulled, in "Tune", the first group of a frame's
  settings. 42px: the name and its value at 13px, then a line of 2px, ink up to the value and `--edge` after it.
  `SliderSquare` is 11px with an edge of 1px in `--on-mark`: white while the value is the agent's, `--you`, `--others` or
  `--life` for who set it. It is whole inside the line at both ends. Under the pointer and while it is pulled it has 2px of
  ink around it, with the focus a ring of 2px, 2px away. `SliderTick` is 1px by 10, where the agent had left the value,
  and is caught from 6px on each side. The square lies over a tick that is closer than its own width: a press on the
  square is the square's, one beside it goes back, and Tab still reaches the tick. The square says who set the value
  in words, never by its colour alone. A name gives way before a value.
  While somebody else pulls it (`hand`), the square has their colour and the 2px of ink, and `SliderHand` puts their name
  in a `Tag` on the line, 6px from the square, on the side with more room. It takes no room and no click, ends in "…" when
  it is long, and a screen reader hears it once.
  Where the layout breaks, `SliderBreaks.tsx` adds two things. `BreakLine` is the part of the line past the last value
  that holds, in `--danger`, over the ink and the grey and under the tick and the square. `BreakSentence` is one sentence
  in danger, 13px, on as many lines as it needs, 44px under the top of the row while the value is in the red; the number
  is in danger then too. The name, the number, the line, the tick and the square never move for it: only the rows below
  do, and while the hand is down its room stays. Nothing holds the hand back.
- `ColourRow`, `ChoiceRow`, `SwitchRow`, `WordRow` (`src/components/tune/`) - the four other kinds, 36px each, among the
  numbers. They have no line and no tick: a `RowMark` beside the name says who set the value, once it is not the agent's.
  It is caught from 22 by 28px, goes back to what the agent had left and says so under the pointer; in cyan it only says
  who. Its place is kept, so the name never moves. A swatch is 16px with corners of 4 and an edge of 1px, ink at 25%, one every 24px;
  the chosen one has a ring of 1.5px of ink, 2px away, and the focus is one more ring outside it. A choice is `Segmented`,
  a word a field of 132 by 28px on `--fill`, with 1px of ink while one types. The options of a colour or a choice go under
  a name that leaves them no room, as wide as the group: four are two by two when they do not fit on one line, three are
  two and one, and a word longer than half the group ends in "…". CSS alone decides (`SliderRow`, a container).
- `SliderQuestion` (`src/components/tune/`) - what an agent asks under a row: a cyan `RowMark` and its name in 500, "asks
  you" as a yellow `Tag` ("asks Noé" in soft ink for the others), the time at the right, then the value of now with
  the reason, and two outlined buttons of 28px, "Move it" and "Keep mine". The line of a number has a cyan square of 11px,
  under one's own (`SliderWish`). The other kinds have one more sentence, with a swatch of 16px for a colour. A frame that asks you
  something has a yellow `RowMark` after its name, on the canvas and in Layers. It stands under the sentence in danger, when
  there is one. While somebody else pulls that slider the two buttons are off, and a row of several frames has no question.
  One that comes or goes while one pulls a slider of the frame waits until the hand lets go (`use-still.ts`), as a new
  row does. The requests of `TuneAsks` stand under all of them, so the question on a value comes first.
- `SharedTune` (`src/components/tune/`) - the same rows for several frames: "Tune" under how many are picked, "Tune the
  whole app" after the background of the page. When they do not agree, a number says "12 to 20px" with its square on the
  highest, in the colour of who set that one. A colour and a choice have nothing chosen, a switch is off and a word is
  empty, each with "mixed" in soft ink. A square and a tick to go back stand there only when all of them agree, or when
  the agent had left them all at one value. The group comes once, whole, and never row by row. Its lines have no red.
  While somebody else pulls some of its frames, the row stands where those frames are now, and the square is theirs, with
  their name, when the frame it stands for is in their hand.
- `TuneAsks` (`src/components/tune/`) - what one asks for, in both groups. `AskPlus` is a 14px "+" at the right of the
  title, off with its reason under the pointer. Under the last row: the requests, then the field, 28px, "Enter" at its
  end and "Say what you want to pull." under it. A click elsewhere closes it when it is empty and leaves it with its
  words. A request that waits is about 62px: the words, a dashed line in `--edge`, then "Diazo makes it" beside a cyan
  `RowMark` that pulses, or "Diazo makes it next" beside a white one that does not. One that did not come has a danger
  square and "No slider for birds" in danger, then why in soft ink, two lines at most and whole under the pointer, and a
  cross. The rows over it never move; what is under it goes up when the slider, which is lower, takes its place.
  `NoSliders` is a group without a row: one sentence and "Give me some", outlined.
- `Card` (`tone` default/flat/raised/dashed, `shape` hero for the 18px empty-state corner),
  `SettingsCard` - one section of a settings pane (Settings, Workspace, Admin): no box, a 16px
  title and a line of description, its rows on hairlines, separated from the next section by
  space (`tone` is accepted and ignored); `CardRow` - its labelled row, which leaves no gap on a
  phone when it holds only an action, and whose
  `control` slot holds the field at one width (`controlWidth` md 280px, lg 420px) so a card's
  fields line up, full width on phones; `EmptyState` (`card` hero on a list page, `dashed` with an `illustration` row on a table page:
  title, description, one `action`), `Tile` (the cover-and-meta grid tile on Home, Community and
  Admin: `tone` frosted/solid, `TileCover aspect="5/3|16/10|4/3"` the well with a line that darkens under the pointer, `TileBody`,
  and `MetaLine`, which joins its parts with the quiet `·` and takes a separator-free `trailing`
  badge), `Callout`, `Note`, `Badge` (`tone` default/accent/outline/
  admin/banned, `brand` for the one highlighted option, `success` for a confirmed state; `shape`
  `pill` is the truncating source tag in a review header), `Dot`, `StatusLabel` (a `Dot` plus
  caption, `tone` done/muted: the "connected / not connected" line), `Progress`, `Skeleton` (`shape="tile"` takes the
  Tile's `aspect` and matches its footprint, `row` a 56px list row, `card` a 150px card),
  `CodeBlock`, `List` (`PersonRow` is one person on a line: `avatar`, `name`, `detail`,
  `trailing`), `ChoiceList` / `ChoiceRow` (a ringed panel of rows to go to, as Settings → Doop Agent lists its connections: `icon` an `AppIcon`, `title`, `description`, a chevron unless `trailing`; the import picker's sources, a frame's export formats), `SelectionBar` (`count`, `total`, `actions` of `SelectionBarAction`s: the "N of M
  selected · Clear" line over a checklist), `Steps` / `Step` (a numbered how-to, numbered by a CSS
  counter), `Tabs` (`TabsList variant="card"` is the phone's full-width pane
  switcher, `plain` the 28px tabs of the left column, on fill 2 when open, `line` the parts of a tab, with 1px of
  ink under the open one), `Dash*` (the dashboard frame; on a phone `DashHeader` draws the
  brand row itself, a rail toggle plus wordmark, whenever an `AppRail` is mounted, and the rail
  opens as a left drawer that closes on any pick) - surfaces and content. `AppRail` is a slim
  icon column, `DashSidebar variant="slim"` (64px, transparent): the mark, then Home, Search,
  Shared with me, Libraries, Automations and Community as 40px `IconButton`s with a `Tooltip`,
  Settings and the account face at the foot; the account menu carries Integrations and the
  agents. On a phone it opens as the labelled drawer. `WorkspaceSwitcher` is the quiet label and
  chevron over Home that picks All canvases or a workspace and opens its panes. Settings and
  Admin draw the wide rail from the same parts: `DashSidebar variant="rail"` (borderless, `bg-sub`, 236px), `DashSidebarBrand`
  (the Diazo mark as the home button, with the rail's own controls as children), `DashSectionLabel
density="rail"` (the group caption with its chevron) and `DashNavItem density="rail"` (the 31px
  row; `as="div"` for a static row such as an agent, `count` for a number, `trailing` for
  anything else). `DashHeader variant="bare"` drops the fill and the rule on the rail pages, and
  `brand="mark"` leaves the word out of the phone's brand row, for a header that needs the room (Home).
  Home, Libraries, Automations, Integrations, Community and Workspace mount `AppRail`, passing
  their own group of glyphs as children.
  `src/components/FramePreview.tsx` is the one frame-image-with-fallbacks (empty / failed, failure
  keyed per frame id) every thumbnail, card cover and gallery figure renders through. Its
  `src/components/library/ItemThumb.tsx` is a library item's image (its own thumbnail, else the
  frame preview cropped to the item's box, else `FramePreview`), and `LibraryTile.tsx` a library on
  the Libraries page (four item thumbnails as the `TileCover`, families · variants · role).
  `FrameThumb` is the boxed well a row or menu item leads with (`rounded-row`, `shadow-ring`,
  paper-deep fill): `size` xs 34x22 (table rows, menu items), sm 64x40 (list rows, the search
  palette, the export checklist), md 96px tall at its column's width (frame strips).
- What went wrong, went well or is worth knowing: `Callout` (a wash of its role, no border, the glyph
  on its first line; `action` is the one button that answers it, at its end or under it),
  `Note tone="error|success"` (a line under a field) and `FailureLine` (a list that did not load, a
  change that was not saved, with `onRetry`). All three lead with the same glyph, `AlertIcon` for a
  failure, and a failure is announced. A list that did not load never reads as an empty one, and a
  refused value says what is expected.
- `List` rows (`ListRow`, `ListItem`, `ListTitle`, `ListSummary`, `ListMeta`) carry the side panels'
  look themselves: no rule between them, a fill under the pointer, one line each. `CodeBlock` brings
  its own ground fill, edge and Copy button, ink on the ground colour in both themes; `Checkbox` takes a click on its square with or without a
  label. Add none of these from outside.
- `Modal`, `Sheet`, `AlertDialog`, `DropdownMenu`, `ContextMenu`, `Tooltip`, `Toast` - overlays.
  Every dialog speaks one language (interface.md, The shared pieces; Share is the reference):
  `glass-strong shadow-modal` over the `--scrim`, `rounded-sheet` (16px), 20px of padding, four widths
  (`ConfirmDialog` 400px, `size` sm and md 520px, lg and xl 720px, code 980px), a 16px `ModalTitle` (its
  `context` prop sets the quiet ink-3 words after it: the canvas name, a repo, a price, never an eyebrow), 13px
  `ModalLede` and body in ink-2, the × at the right, level with the title, after the content in focus order (the
  title is a line of 24px, 20px from the top; the glyph of the × ends 20px from the edge, where the content
  ends), and `ModalActions` right-aligned with at most one `variant="action"` button, the last one; Cancel and
  Close stay plain or outlined. What it holds has the sizes of a page, also over the editor. It enters 6px up
  from .98 over 280ms on the Abyss curve and leaves in 200ms. `ConfirmDialog` confirms with the black button, or,
  when it deletes (`destructive`), with an outlined one whose words are in danger. `Sheet` is the same surface on
  its side's two corners; a plain width or height from its caller wins over its own. On a phone the actions share
  the foot, but one placed before a `ModalSpacer` keeps its size at the left. A `Tooltip` is white on black in
  both themes, 24px tall, with its key in grey and no cap. It never takes the pointer: a click goes to what is
  under it, so nothing in a tip can be pressed. A `Toast` is white on black too, 36px tall, with a dot
  (`tone`: white for done, cyan for an agent, light red for a failure) and at most one word to click, in 500,
  underlined in white (`ToastAction`). `pushNotice(words, { action })` gives it that word: such a notice stays ten
  seconds, and as long as the pointer or the keyboard is on it, and the first Tab on the page goes to the word. Both take their colours from the `on-black` utility, which turns the ink
  tokens over for what is inside. A `Toast` shows over an open sheet or dialog, and pressing it does not close
  them. What a phone's sheet opens with a field in it unfolds inside the sheet (`PagesFoot`, `CodeLinkSection`):
  a `Popover` would sit outside it, and could not be typed in. The command palette is a `Modal` around `Command`:
  a 56px search line at 16px, ink-3 group captions, 32px rows and each chord as a `Kbd` (`CommandShortcut`).
  A dropdown is one menu everywhere: `DropdownMenuContent width="sm|md|lg"` (160 / 220 / 260px, and up to
  280px for a label its key leaves no room for; unset is the 340px reading width) instead of a `w-[…]` or a
  re-skin, `DropdownMenuCaption` over a group, `DropdownMenuRadioGroup` / `DropdownMenuRadioItem` for pick-one
  rows (the check is drawn for you), and `description` on an item or radio item for the caption sub-line under
  its label. A menu with no key keeps its width, and a `description` never widens one.
  **Whatever floats stays whole under the strip at the top of the window**, the tabs of the desktop app or the banner of a
  borrowed session: `UnderStrip` (`app-inset.tsx`) says its height once, to the page and to the five pieces that float
  (`useStripPadding`). A menu of a right click is no taller than the room, and scrolls, only where there is a strip
  (`useStripHeight`).
  The model menu (`ModelMenu.tsx`, `ModelRows.tsx`) is the one menu that picks a model: a `Popover` of
  the same 28px rows, each a star then a name, with a second panel beside it for a connection's
  models, a sheet on a phone. A connection goes by its own name with its logo before it, in the
  column of the stars (`ProviderMark`; a server for an endpoint the person added). Where it runs is
  said in Settings, never in brackets after the name. Its lists hold still while a search runs, and
  fade where they go on (`MenuScroll`). A popover that must not cover its own field takes a
  `PopoverAnchor` over that field.
  **The bare keys pressed in an open menu are the menu's** (`keepMenuKeys`, in the two pieces that draw a menu): the
  arrows, Home, End and the letters never reach the canvas. Esc in the main menu closes it and keeps what is picked.
  A row that is off and has a `reason` (`ActionRow`) can be reached with the pointer and with the arrows. It is in soft
  ink with `aria-disabled`, its tip says why, and choosing it does nothing. A command that is not for this person, or for
  this window, has no row at all (`there`, in `src/lib/actions/registry.ts`).
  A right-click menu is 220px wide, or up to 280px, by the same rule: `menu-grow` in `src/styles.css`. In both,
  a label that needs more goes on a second line, and its key stays whole at the right, level with its middle. Off a
  Mac, ⌘ is written Ctrl+, so `tests/menuWidthsBrowser.test.ts` reads the dropdowns that carry keys as on both.
  The rows of a right-click menu are `ContextMenuRow`s: the glyph, the label, the chord, and `blocked`, the
  reason a command cannot run, told in a tooltip. On a phone, where a finger opens no tooltip, the reason is in the
  row, under its label (`MenuReason`, also for the `reason` of an `ActionRow`), and a menu taller than the screen
  scrolls. A submenu there goes over its parent by the room that it lacks (`overParentOnPhone`), so that it is whole.
  `Disclosure` (`collapsible.tsx`) - the fold-away aside in place of a `<details>`: a label with a
  turning chevron, the body kept mounted while folded.
- `RunRow`, `RunDetail`, `RunStateMark` (`src/components/runs/`) - an agent's work, told one way
  everywhere. A run in a list is a 48px row on two lines: the agent on a 28px tile, the title over
  who asked and where, then the state over the time. The state is a mark and its word, never a mark
  alone: cyan only while an agent works, yellow only for a run that waits for an answer, danger for a
  failure. `RunMark` draws the mark and `runTone` gives the words their fill. A run opens in the list's place, not in a dialog over it, and its commands stay at the
  foot. A long list uses pages and `content-visibility`, not a virtual list. Above the bar a run is
  a `RunCardView` (`src/components/editor/RunCardStack.tsx`): one line of title, one of meta, one
  action. In a small window the title gives way, then the name of the agent, then the time, never the state or the action. Its time
  runs while an agent works, and any other age is told to the minute.
- `RunTitle` (`src/components/runs/`) - the title of a run on one line, in a row and on a card. In the title of an ask the
  names give way, and our words stay whole.
- `RunComments` (`src/components/runs/`) - the comments of an ask, under the title of its run: a tick, a cyan `RowMark` or a white one,
  then its words on one line, whole under the pointer. The one its agent is on is in ink, the others in soft ink. Past eight
  lines they scroll.
- `StatusShape` (`status-shape.tsx`) - where a frame stands, a 12px shape (`kind` ring, disc, half, tick or square,
  `color` a CSS colour). It says nothing to a screen reader: its caller gives the name of the status.
- `RowMark` (`row-mark.tsx`) - who is there where only a mark fits: an 8px square with a 1px black edge (10px in all),
  `who` you (yellow, also what waits for your answer), agent (cyan) or others (pink). Always beside a name or
  words.
- `Tag` (`tag.tsx`) - a name, a few words or a distance on a colour: 18px tall, 5px of air, no corners, Share
  Tech Mono. `tone` you, agent, others, black (the name of what is under the pointer) or trace (a distance).
- `SizeTag` (`size-tag.tsx`) - the size under what is picked, a frame or an element: 18px tall, 6px of air, corners
  of 4, 12px Geist in white on `--tag`.
- `PageHeader`, `PageBody`, `PageTabs` / `PageTab`, `PageSectionHeading`, `PageState`,
  `PageStateScreen`, `StillJelly` (`page.tsx`) - the secondary pages' language on the slim rail
  (Settings, Workspace, Libraries, Automations, Integrations, Community, Admin): a quiet 16px title
  with the page's actions at the right edge (one `action` button at most), quiet text tabs for
  panes (the lit one on `bg-fill-3`, brought into view when the row is wider than a phone), and one calm full-page state for not found, no access and
  nothing yet: a still jellyfish, a 16px title, one sentence, one action (`PageStateScreen` adds
  the wordmark when there is no rail, as for a canvas or an address nobody knows).
- `AuthScreen` + `AuthCard` (`screen.tsx`) - every signed-out screen (sign-in, OAuth consent, the
  desktop hand-offs): the wordmark and a `DashTitle` on one card, with
  `AuthCardText` for its prose and `align="center"` for a centred card. `InstallBlock` - an agent's
  one-click install in Connect AI (Codex, Claude Desktop, Cursor): `action`, a `status` line, an
  `error`, and the `manual` steps in a `Disclosure`.
- `Avatar` - the one face, any px `size` (24 at the top of a canvas, 18 on a canvas card, 28-32 in menus and
  rows), its colour from `who`: you are yellow, an agent cyan, another person pink, with black letters in both
  themes. A person is a disc with their initials (one letter for a single name), or their photo. An agent is a square with corners of 4 and
  one letter; `working` gives it a cyan ring edged in black. `stacked` to overlap, `children` replaces the
  letters. Without `who` it stands for nobody (the "+N" disc). `faceLetters` gives a pin the same letters.
  `PresenceFace` in `PeerAvatars.tsx` is the same component under the name a phone's islands use; a computer has `HeadFaces`. `AvatarStack` (the first `max` people plus a "+N"
  disc), `tone="ink"` (the account's own face: initials on an ink disc, no collar), `initials()`
  (the one first-and-last-letter rule), `BrandMark` - every third-party logo (`<BrandMark brand="figma" size={16} />`; figma, github,
  canva, photoshop, meta, claude, openai, cursor, gemini, google, apple, microsoft, slack, linear, openrouter,
  deepseek, kimi, opencode);
  `AppIcon` is a model provider, import source or export format as doop.design's "Works with" row draws it:
  the brand tile (23% corners, an inset edge) with its glyph at 56% (`claude`, `claude-code`, `openai`,
  `gemini`, `openrouter`, `opencode`, `deepseek`, `kimi`, `seedream`, `codex`, `cursor`, `mcp`, `headless`, `github`, `figma`, `photoshop`, `canva`, `website`, `live-app`, `pdf`, `png`, `svg`,
  `jpg`), 32px in a list row and 40px beside a modal title,
  `Wordmark`, `Logo` / `DiazoMark` (`src/components/Logo.tsx`,
  rules under Marks below), `icons.tsx` - identity. Feature tiles (`FigmaTile`, `MetaTile`, the
  integrations' `Tile`s, `AgentIcon`, `ProviderMark`) compose a `BrandMark`; nothing else inlines a logo path.
- Editor chrome (`PropertyField`, `Toolbar`, `Panel`, `Menu`) - the canvas page's own set, still on
  exact pixel sizes until its pass. `Panel` has three surfaces: `floating` (a `glass-panel`
  island over the board), `docked` (a flush column with a hairline on its canvas side, the Appearance setting's
  docked layout) and `inline` (filling a phone sheet, whose paper and corners show). On a computer the
  settings have theirs from `RightColumn`, and draw none.
- Sizing a primitive: a named step (`text-body`) where the box height is fixed or a `leading-*` sits
  beside it; a step with a leading modifier (`text-body/4`) where the box came from padding plus the
  browser's default leading, so putting it on the scale did not grow it.

## Aliases (`components.json`)

- `@/components` -> `src/components`, `@/components/ui` -> `src/components/ui`,
  `@/lib` -> `src/lib`, `@/hooks` -> `src/hooks`, `@/lib/utils` -> `src/lib/utils`.

## Breakpoints

- `--breakpoint-xs`: `30rem`, `--breakpoint-md`: `56.25rem` - custom additions on top of
  Tailwind's defaults.
