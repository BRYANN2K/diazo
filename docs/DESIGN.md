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

Until a screen is rebuilt, its places and its shapes follow **Abyss** (December 2026): the rules, motion
and the jellyfish are in [docs/design/abyss.md](design/abyss.md). Abyss replaced the "Cyanotype bench" of
November 2026.

Six changes of the new interface are in, everywhere: **every surface is opaque** (DIA-85), with no glass,
no blur, no gradient, no glow and no dots behind a canvas; **the colours are the new ones, light first**
(DIA-86); **the type is the new one** (DIA-87), with two new faces and four sizes; **what is picked has a
thin line and four squares** (DIA-89); **you are yellow, an agent is cyan, another person is pink**
(DIA-90); and **a status is a shape** (DIA-91).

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
  themes, under white figures (`--on-review`). Never the colour of a text.
- `--danger` `#b4232c` / `#ff8a8f` (+ wash) - a failure, or what will be deleted. Always with words.
- `--trace` `#0b0b0c` or `#ffffff`, with `--on-trace` for the words on it - **what is drawn over the frames**:
  what is picked, pointed at, moved, measured or drawn. It follows what is behind it, not the theme: see
  [Marks over the frames](#marks-over-the-frames). The name of what is under the pointer and the size of what is
  picked are on `--tag`, black in both themes.
- `--overlay` `#2563eb` / `#4c82ff`, with `--overlay-tag` and `--on-overlay` for its labels - the points of a
  path and the links of a prototype, and nothing else. It keeps the blue from before until lots 3 and 8 draw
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
- Rows and menu items stay 30px, chips 26px, and labels never wrap (`whitespace-nowrap` +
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
  whole (`PersonRow`'s `tag`). `tests/cutWordsBrowser.test.ts` opens the screens in English and Portuguese at
  1440, 1024 and 375px, and fails on a cut word or on anything that sticks out of its row or of the window. A
  new screen is one more entry of its `SCREENS`.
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

- Named corners, one per kind of thing: `rounded-pill` (fully round: every button, the bar, the
  islands, chips), `rounded-tag` (6px, badges, checkbox squares, key caps), `rounded-row` (8px,
  list, menu and rail rows), `rounded-control` (10px, compact fields, a button of several lines),
  `rounded-field` (12px, a 40px field and the wide button that goes with it, the rail's tiles),
  `rounded-menu` (14px, menus, popovers, notes), `rounded-cover` (14px, a canvas's or a library's
  picture), `rounded-card` (16px, cards), `rounded-panel` (18px, the editor's side panels),
  `rounded-sheet` (22px, dialogs), `rounded-hero` (26px, Home's composer),
  `rounded-frame` (3 screen pixels, a frame on the canvas). Use these, never a `rounded-[Npx]`; `cn()` knows them all, so a later one wins.
- Elevation, no borders on controls: 1 a fill and no ring (`shadow-ring`, a 1px ring, is for a
  picture or a preview that needs an edge; a field has `shadow-field`, a thin inner line), 2
  `shadow-panel` (a side panel, a card over a picture: the line alone), 3 `shadow-bar` (the bar, the top
  islands, the cards above the bar; `shadow-float` is its alias), 4 `shadow-pop` (menus, tips, notices),
  5 `shadow-modal` (dialogs, over `--scrim`, which does not blur). The last three float: the line plus one
  soft black shadow, `0 4px 14px` at 6%, `0 12px 32px` at 12%, `0 24px 64px` at 18% (`--drop-bar`,
  `--drop-menu`, `--drop-dialog`). Nothing else casts a shadow, and a shadow never has a colour.
  Focus is a 2px ink outline offset 2px, or for a field a 2px ink ring.
- Surfaces, all opaque: `glass` for the bar, the islands and the cards above the bar, `glass-panel` for
  the side panels, `glass-strong` for menus, tips and popovers, and for a dialog with `shadow-modal`
  beside it. On a `glass` control the lifted fills are `over-fill-2` and `over-fill-3`, opaque too. ESLint
  refuses a `backdrop-` class anywhere in `src` (`tests/blurLint.test.ts`).
- What keeps a gradient or a shadow of its own: what people draw, the logos of other companies, the
  colour picker, the looks of a film, the squares behind a see-through picture, the fade at the end of a
  list that scrolls (`MenuScroll`) and `Skeleton`. The pixel grid at high zoom draws its lines with one.
- A frame on the canvas has a line of one screen pixel and no shadow; while it is dragged it has the
  shadow of a menu, the same size at every zoom. One found in the code and not drawn yet has a dashed edge in
  `--edge`, 3px on and 2 off, until a line takes its place: picked, held or under the pointer (`DashedLine` in
  `FrameView.tsx`, also the place of a hidden frame).
- The editor is a **floating shell** by default: islands on elevation 2, a 12px gutter.
  Docked is an option (Settings → Appearance).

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
  them and stops. The tab hangs lower when it would run into the top line.

## The line over a frame

The rules are in [interface.md, Statuses](design/interface.md#statuses).

- `FrameTitle` draws it all, in this order: the name, the lock, the marks of a synced and of a GitHub frame, LIVE,
  the words of an agent, the counts of a review, who is in the frame, what the checks found, then the status.
- `StatusShape` is the shape, 12px: `ring`, `disc`, `half`, `tick` or `square`. `statusLook()`
  (`FrameApproval.tsx`) picks it: the five default statuses keep theirs, a status that a workspace made has the
  one of its category in its own colour. `FrameStatusMark` adds the name for a screen reader, and who and when
  under the pointer. Changed after its approval, it is a clock and "Look again"; in Layers, the clock alone.
- While an agent draws, its `Tag` stands in place of the shape: "Diazo, 3 of 5". In Layers the shape stays, after
  the name of the agent.
- On a page with its own colour (`data-page-colour`, set by the Stage), the words and the shapes take `--trace`,
  the colours of a workspace and `--fix` too. Tags and counts keep theirs.
- On a frame that is small on the screen, things leave in one order (`TITLE_LEVEL`, `src/lib/titleFit.ts`): the
  name is cut, each word becomes its `RowMark`, then the marks of the source go, the lock, the count to keep and
  the count of ideas. The shape never goes. A new thing on the line takes its place there with `titlePart()`.
- What the checks found shows while the pointer or the focus is on the frame, and only in the room that is left.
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
  `ease-spring-snap` (320ms: segmented pill, chips), `ease-spring-pop` (450ms: something landing).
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
  theme. Words on yellow, cyan or pink are `text-on-mark`, black in both themes. Figures on the three marks
  of a review are `text-on-review`, words on a tag `text-on-tag`, words on a distance `text-on-trace`, and words
  on the blue labels of a prototype `text-on-overlay`. `text-white` is
  for dark overlays, which stay dark in both themes.
- `Switch`, `Checkbox` and the dot of a live frame hold 3:1 on their fill in both themes, in the contrast test.

## Marks (Diazo)

The product is **Diazo** (a non-commercial fork of doop; doop's name and Disc-D logo are its
owner's trademarks and are not used). The brand sheet is the canvas page "00 Brand — Diazo"; the
source SVGs are in `.github/assets/diazo/`. Everything is drawn inline from
`src/components/Logo.tsx`, never from an image.

- **The mark ("02 Contact")**: an ink-outline D, the original, and offset bottom-right of it a
  solid D, the print, which knocks a gap out of the outline where they overlap. One
  48-unit box. `Logo` is the mark (outline in the text colour, print in `--diazo-signal`,
  which is ink until the new logo of lot 5); `DiazoMark` is the inline glyph, one colour by default
  (`tone="color"` takes the print's token, `color` is for a pill). No tile, no container: the mark sits on the surface.
- **The wordmark**: "diazo", lowercase, Familjen Grotesk outlined into paths (no font loads), the
  i's dot a small print D. `DiazoWordmark` alone, `Wordmark` the mark + word lockup (headers,
  the auth card). It reads as "Diazo" to assistive tech; prose writes "Diazo" capitalised.
- **The reveal** (`DiazoMark animated`, the home greeting): the original draws its outline, then the
  print lands on it from the top left. Once, never looped; a plain fade under reduced motion.
- **The Diazo Agent** (the built-in agent; mention `@diazo`, `@doop` still routes) has a mark of its own,
  `DiazoAgentMark`: the two Ds, smaller and black, on a disc of the agent's cyan (`--diazo-agent`) with a thin
  black ring, the same in both themes, and an animated `working` state. No screen draws it since DIA-90: where
  the agent is somebody, at the top of a canvas, in Ask, on a run or on a role (`RoleMark`), it has the face of
  every agent (`Avatar`). An outside agent has that face too, and keeps its `BrandMark` where one connects it.
- **Colours**: the print is `--diazo-signal` (ink), the agent `--diazo-agent` (life).
- **The jellyfish** (`src/components/abyss/`): `AsciiJellyfish` is the agent's living signature, an
  ASCII field for the Sign in and Home heroes (`variant="hero"`) or one pulsing jelly of dots
  (`variant="mini"`); `JellyGlyph` is the agent's working indicator (18 / 20 / 24 / 28 / 32 / 44px).
  Usage and rules: [abyss.md, The jellyfish](design/abyss.md#the-jellyfish). The app icon (`desktop/app-icon.png`, from `app-icon-1024.svg`) is the colour mark on a
  pale gridded tile; favicons are `public/favicon.svg` (follows the OS theme) plus PNG/ICO
  fallbacks in the light colours.

## Component catalogue (Storybook)

- `bun run storybook` serves the catalogue on :6006; `bun run build-storybook` writes
  `storybook-static/`. Config in `.storybook/`, stories in `src/stories/` (CSF3, `*.stories.tsx`).
  It rides on the app's own `vite.config.ts`, so Tailwind, the `@` alias and the fonts need no second
  setup, and the toolbar's theme switch flips `.dark` the way `src/lib/theme.ts` does.
- Foundations (colours, the type scale, radii, shadows, every icon) render from the live tokens;
  Primitives cover `src/components/ui`; Marks is the one page every logo and avatar comes from
  (Diazo, its reveal, the Diazo Agent at rest and at work, the brands);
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

- `Button` - a pill with a fill and no edge (`bg-fill-2`): `sm` 28px, `md` 32px, `lg` 36px for a
  page's header, `bar` 32px in a toolbar; `size="inline"` is a boxless text action at the caption
  step (`bare` in a selection bar, `link` in a card or callout) and `size="auto"` grows with its
  lines, on `rounded-control`. One ink `primary` per screen; `variant="action"` is the same
  ink fill, the one action of a screen such as Sign in or Connect; `clear` the quiet
  button beside a hero or a page title (Import, a second action), opaque with a line; `glass` the
  same with the bar's shadow, for a button that floats over a picture, a frame or running text;
  `IconButton` - a glyph on a disc (sm 24px / md 30px / lg 32px, `shape="square"` in a field or a
  tiled row, `on` keeps the fill of an open panel's toggle, `aria-label` required;
  `variant="primary"` is the ink send button, `frosted` the opaque chip over a preview image, `danger` a
  row's remove ✕, and `frostedSurface` is that chip's surface for static marks beside it, which
  bring their own corner); `Pressable` - the
  chrome-less button a card tile, list row or inline text action is made of (focus ring only);
  `MenuButton` - a dropdown trigger with a trailing chevron (`ring` in a header, `quiet` inside a
  composer); `Chip` - the 32px suggestion pill with an 18px icon tile
  (`ChipIcon`), faded until hovered, focused or `on`; `ToggleChip` - the chosen-one-of-many pills
  (`ToggleChipItem size="sm"` for the compact shelf filters).
- `Input` / `Textarea` / `Field` / `Checkbox` / `Segmented` - form controls (a field is
  paper with a 1px `--edge` ring, 2px of ink once focused;
  `Textarea variant="code"` is the HTML editor, ink on the ground colour, `hero` the borderless 32px composer
  line of Home, whose type `heroTextClass` repeats for the ghost suggestion over it); `Switch` - an on/off that applies at once
  (ink track once on, with an `--on-ink` thumb; `size` sm 26x16 / md 34x20); `Select` - one value from a short list
  (`SelectTrigger` `size` sm 32px / md 36px / auto, `variant` ring, a ring control like `Input`, or
  quiet, the bare ink-2 label and chevron of a row's detail line, as Share sets its link access;
  `value=""` shows the
  placeholder and no `SelectItem` may use the empty string, so a real "none" needs a sentinel);
  `SearchField` - the leading-glyph search
  (`ring` 30px pill, `bar` the palette's 48px top line; `size="header"` puts the ring on its own
  40px row on a phone and caps it at 320px from md) wrapping a bare Input, with a `trailing` slot
  for a `Kbd`; `Kbd` - an 18px key cap, 12px Geist on a quiet fill, no edge.
  `StepSlider` - one pick from a short ordered scale (reasoning effort): the level named above a
  pill track filled to a round thumb, a dot per step, a native range input underneath.
  `variant="rail"` is a section of a menu: the label and the level on one line, a 4px rail, a word
  at each end (`ends`), a line on what the level changes (`hint`) or why there is none (`note`), as
  tall at every level, and ↑ ↓ left to the menu.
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
  switcher), `Dash*` (the dashboard frame; on a phone `DashHeader` draws the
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
  Every dialog speaks one language (abyss.md, Dialogs; Share is the reference, mockup 09):
  `glass-strong shadow-modal` over the `--scrim`, `rounded-sheet` (22px), 22 / 24px padding, a 16px
  `ModalTitle` (its `context` prop sets the quiet ink-3 words after it: the canvas name, a repo, a
  price, never an eyebrow pill), 13px `ModalLede` and body in ink-2, the round × in the corner after
  the content in focus order, and `ModalActions` right-aligned with at most one
  `variant="action"` button; Cancel and Close stay ghost or ring. It enters 6px up from .98 over
  280ms on the Abyss curve and leaves in 200ms. `ConfirmDialog` confirms with the ink action, also
  for a destructive one (Delete is ink + confirm, not red). `Sheet` is the same surface on its
  side's two corners; a plain width or height from its caller wins over its own. On a phone the
  actions share the foot, but one placed before a `ModalSpacer` keeps its size at the left. A
  `Toast` shows over an open sheet or dialog, and pressing it does not close them. What a phone's
  sheet opens with a field in it unfolds inside the sheet (`PagesFoot`, `CodeLinkSection`): a
  `Popover` would sit outside it, and could not be typed in. The command palette is a `Modal` around
  `Command`: a 56px search line at 16px, ink-3 group captions, 32px rows and each chord as a `Kbd`
  (`CommandShortcut`).
  A dropdown is one menu everywhere: `DropdownMenuContent width="sm|md|lg"` (160 / 220 / 260px;
  unset is the 340px reading width) instead of a `w-[…]` or a re-skin, `DropdownMenuCaption` over a
  group, `DropdownMenuRadioGroup` / `DropdownMenuRadioItem` for pick-one rows (the check is drawn
  for you), and `description` on an item or radio item for the caption sub-line under its label.
  The model menu (`ModelMenu.tsx`, `ModelRows.tsx`) is the one menu that picks a model: a `Popover` of
  the same 30px rows, each a star then a name, with a second panel beside it for a connection's
  models, a sheet on a phone. A connection goes by its own name with its logo before it, in the
  column of the stars (`ProviderMark`; a server for an endpoint the person added). Where it runs is
  said in Settings, never in brackets after the name. Its lists hold still while a search runs, and
  fade where they go on (`MenuScroll`). A popover that must not cover its own field takes a
  `PopoverAnchor` over that field.
  A right-click menu is 220px wide, or up to 280px for a label its chord leaves no room for (off a
  Mac, ⌘ is written Ctrl+). `ContextMenuContent` sets that. Its rows are `ContextMenuRow`s: the glyph,
  the label, the chord, and `blocked`, the reason a command cannot run, told in a tooltip.
  `Disclosure` (`collapsible.tsx`) - the fold-away aside in place of a `<details>`: a label with a
  turning chevron, the body kept mounted while folded.
- `RunRow`, `RunDetail`, `RunStateMark` (`src/components/runs/`) - an agent's work, told one way
  everywhere. A run in a list is a 48px row on two lines: the agent on a 28px tile, the title over
  who asked and where, then the state over the time. The state is a mark and its word, never a mark
  alone: cyan only while an agent works, yellow only for a run that waits for an answer, danger for a
  failure. `RunMark` draws the mark and `runTone` gives the words their fill. A run opens in the list's place, not in a dialog over it, and its commands stay at the
  foot. A long list uses pages and `content-visibility`, not a virtual list. Above the bar a run is
  a `RunCardView` (`src/components/editor/RunCardStack.tsx`): one line of title, one of meta, one
  action. Its time runs while an agent works, and any other age is told to the minute.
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
  the wordmark when there is no rail, as for a canvas).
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
  `PresenceFace` in `PeerAvatars.tsx` is the same component under the canvas chrome's name. `AvatarStack` (the first `max` people plus a "+N"
  disc), `tone="ink"` (the account's own face: initials on an ink disc, no collar), `initials()`
  (the one first-and-last-letter rule), `BrandMark` - every third-party logo (`<BrandMark brand="figma" size={16} />`; figma, github,
  canva, photoshop, meta, claude, openai, cursor, gemini, google, apple, microsoft, slack, linear, openrouter,
  deepseek, kimi, opencode);
  `AppIcon` is a model provider, import source or export format as doop.design's "Works with" row draws it:
  the brand tile (23% corners, an inset edge) with its glyph at 56% (`claude`, `claude-code`, `openai`,
  `gemini`, `openrouter`, `opencode`, `deepseek`, `kimi`, `seedream`, `codex`, `cursor`, `mcp`, `headless`, `github`, `figma`, `photoshop`, `canva`, `website`, `live-app`, `pdf`, `png`, `svg`,
  `jpg`), 32px in a list row and 40px beside a modal title,
  `Wordmark`, `Logo` / `DiazoMark` / `DiazoWordmark` / `DiazoAgentMark` (`src/components/Logo.tsx`,
  rules under Marks below), `icons.tsx` - identity. Feature tiles (`FigmaTile`, `MetaTile`, the
  integrations' `Tile`s, `AgentIcon`, `ProviderMark`) compose a `BrandMark`; nothing else inlines a logo path.
- Editor chrome (`PropertyField`, `Toolbar`, `Panel`, `Menu`) - the canvas page's own set, still on
  exact pixel sizes until its pass. `Panel` has three surfaces: `floating` (a `glass-panel`
  island over the board), `docked` (a flush column with a hairline on its canvas side, the Appearance setting's
  docked layout) and `inline` (filling a phone sheet, whose paper and corners show).
- Sizing a primitive: a named step (`text-body`) where the box height is fixed or a `leading-*` sits
  beside it; a step with a leading modifier (`text-body/4`) where the box came from padding plus the
  browser's default leading, so putting it on the scale did not grow it.

## Aliases (`components.json`)

- `@/components` -> `src/components`, `@/components/ui` -> `src/components/ui`,
  `@/lib` -> `src/lib`, `@/hooks` -> `src/hooks`, `@/lib/utils` -> `src/lib/utils`.

## Breakpoints

- `--breakpoint-xs`: `30rem`, `--breakpoint-md`: `56.25rem` - custom additions on top of
  Tailwind's defaults.
