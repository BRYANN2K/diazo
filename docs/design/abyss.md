# Abyss: Diazo's design rules

The design system of Diazo since December 2026, for people and agents who build its UI. Read it before you touch a screen, a token or a component.
Status: current, updated 2026-12-22 (lot A: tokens, type, glass, jellyfish; lot C: the editor bar; lot D1: dialogs, the no-arrow lint rule; lot C2: the compact editor chrome; lot D3: no arrow strokes in any glyph).

Abyss makes Diazo calm, light and canvas-first. The canvas is deep water. The chrome is thin glass that shows up when you need it. The agent is the only thing that moves on its own: a bioluminescent ASCII jellyfish.

The tokens live in [`src/styles.css`](../../src/styles.css), and the Storybook pages Foundations and Marks/Jellyfish show them live. [DESIGN.md](../DESIGN.md) lists the components that use them.

## The rules

These eight rules are Bryan's. They are not open to debate in a pull request; change them with him first.

1. **Canvas first.** The editor has no permanent side panels. People summon Layers, and the inspector shows up with a selection.
2. **One bar**, at the bottom centre of the editor. It holds Talk and Ask, then Select, Hand and Mark, then Frame, Rectangle, Ellipse and Text, then Comment, then "…" (the approved light editor, 08). Undo and redo are not in the bar: they are ⌘Z, ⇧⌘Z and an entry in "…", with the tools the bar does not show (the vector path, zoom) and the canvas's other commands.
3. **Agent tasks stack just above the bar.** Show two at most, then "n more". They never go in a side panel.
4. **No arrows.** Buttons and links carry no ↗ or → icons. The visible chrome has no undo or redo arrows, and nothing has decorative or hand-drawn arrows. No glyph carries an arrowhead or an arrow stroke either, even one that only holds an arrow inside it (download, upload, share, reply, sync). Say it in words, or use a glyph without an arrow: export and download are Save (the disk), upload an image is Image plus, add a font is File plus, reload, refresh and retry are the open ring, sign out is the open door, reply is the speech bubble, restart a prototype is Skip back. Chevrons on dropdowns and trees are allowed, and so are the pointer of the Select tool and the key caps (⌘ ⇧ ↵ ↩ ↑ ↓). Prototype connectors on the canvas keep their arrowheads: they show a link's direction in the user's design, not chrome. ESLint enforces it across `src` (arrow characters, and every lucide glyph with an arrow; see [CODESTYLE.md](../CODESTYLE.md)). The banned lucide names, checked against each SVG:
   - Families (any name that starts so, or contains Arrow or Sync): `*Arrow*`, `*Sync`, `Move*`, `ExternalLink*`, `Undo*`, `Redo*`, `Corner*`, `Download*`, `Upload*`, `Reply*`, `Refresh*`, `Rotate*`, `Repeat*`, `Iteration*`, `Trending*`, `Navigation*`, `Signpost*`, `Fold` / `Unfold` + `Horizontal` / `Vertical`, `HardDrive` / `Cloud` + `Download` / `Upload`, `File` / `Folder` + `Input` / `Output` / `Down` / `Up`, `Image` / `Monitor` / `Book` + `Down` / `Up`.
   - Single glyphs: `Share`, `MessageSquareShare`, `ScreenShare`, `History`, `LogIn`, `LogOut`, `Import`, `ArchiveRestore`, `Scaling`, `Shuffle`, `ListRestart`, `ListEnd`, `ListStart`, `SortAsc`, `SortDesc`, `WrapText`, `TextWrap`, `Maximize2`, `Minimize2`, `Expand`, `Shrink`, `PictureInPicture`, `Replace`, `ReplaceAll`, `Merge`, `Split`, `Combine`, `Recycle`, `Forward`, `PhoneForwarded`, `MessageSquareReply`, `MessageCircleReply`, `Milestone`.
   - Allowed because they draw no arrowhead: `Share2` (the node graph), `Maximize` and `Minimize` (four corners), the `Chevron*` and `PanelLeftClose` / `PanelLeftOpen` / `PanelRightClose` chevrons, `Play`, `SkipBack`, `StepBack`, `StepForward`, `Rewind`, `FastForward` (triangles), `FlipHorizontal2` / `FlipVertical2` (mirrored triangles), `MousePointer*` (the Select pointer), `SendToBack`, `BringToFront`, `ScreenShareOff`, `PictureInPicture2`.
5. **No AI-template tropes.** No eyebrow pill above a heading, no mono tagline in a pill, no decorative row of chips. No coloured accent word in a headline. No centred stack of pill, headline, input and chips.
6. **Cyan life is the agent's colour.** Use it for a frame the agent is drawing, its cursor, its task cards and the jellyfish. Blue is the only action colour.
7. **Dark first, with a real light theme.** Text contrast is at least 4.5:1, or 3:1 from 18px up.
8. **Slow, organic motion.** Use `cubic-bezier(.23,1,.32,1)`. A press is `scale(.97)` over 160ms. The jellyfish draw at 30 fps at most, pause off screen or in a hidden tab, and hold a still frame under `prefers-reduced-motion`.

## Colour

Colours are role tokens, and each role has a dark value ("deep water", the default) and a light value ("clear water"). Write the Tailwind class of a role (`bg-surface`, `text-ink-3`), never a hex value. ESLint rejects hex colours in screens.

| Role            | Token                         | Dark                            | Light                           | Use                                                                                                                        |
| --------------- | ----------------------------- | ------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Ground          | `--ground`                    | `#07090E`                       | `#EDF0F3`                       | The canvas and the app backdrop.                                                                                           |
| Paper           | `--paper`                     | `#0C1017`                       | `#F6F8FA`                       | A page.                                                                                                                    |
| Surface         | `--surface`                   | `#11151D`                       | `#FFFFFF`                       | Cards, menus and islands; the solid form of glass.                                                                         |
| Well            | `--well`                      | `#1A1F28`                       | `#EBEEF1`                       | A filled field, a hovered or pressed row.                                                                                  |
| Line            | `--line`                      | white 10%                       | ink 12%                         | A 1px ring or rule.                                                                                                        |
| Ink             | `--ink`, `--ink-2`, `--ink-3` | `#EDF1F7`, `#A8B2C1`, `#8A95A8` | `#0C1420`, `#465264`, `#5A6576` | Text: primary, secondary, meta.                                                                                            |
| Action          | `--action`                    | `#2E64F5`                       | `#1F5AF0`                       | The blue action fill: Talk, Invite, Send review. Text on it is `--on-action`.                                              |
| Action ink      | `--action-ink`                | `#8CB0FF`                       | `#1A4FD6`                       | A blue link or action written as text.                                                                                     |
| Signal          | `--signal`                    | `#4C82FF`                       | `#2563EB`                       | People, selection and focus: outlines and rings.                                                                           |
| Life            | `--life`                      | `#5EE6D6`                       | `#087268`                       | The agent, and only the agent. `--agent` resolves to it.                                                                   |
| Fix, keep, idea | `--fix`, `--keep`, `--idea`   | `#FF6B6E`, `#3DDC97`, `#6EA8FF` | `#D93A3F`, `#13865A`, `#2563EB` | The three Review Ink marks. Each has a `-wash`.                                                                            |
| Warn            | `--warn`                      | `#F5B65B`                       | `#A86206`                       | A pending or risky state, a hovered frame. `--caution` resolves to it.                                                     |
| Danger, ok      | `--danger`, `--ok`            | fix, keep                       | `#C42F35`, `#0B6646`            | Failure and done, always with an icon and text. In light they are darker than fix and keep so their text passes on a wash. |

The names from before Abyss (`paper-deep`, `sub`, `ink-soft`, `ink-faint`, `brand`, `success`, `warning`, `agent`, `caution`) are still aliases of these roles. A screen that uses them takes on Abyss without changes. New code uses the role names.

Put white text only on an `--action` fill. On `--signal` (`#4C82FF`) in dark, white text reaches 3.5:1, which fails.

## Type

- **Geist** (400, 500, 600) carries all of the chrome and its headings.
- **Geist Mono** (400, 500) is for ids, sizes, key caps, code and the jellyfish's ASCII. Step counts and timings in the editor chrome are Geist with tabular numbers.
- Both faces are self-hosted woff2 files in `src/assets/fonts`, under the OFL licence ([ADR 0012](../adr/0012-self-host-the-ui-fonts.md)). The `'Doop Keys'` subset follows each face in its stack to draw ⌘ ⌥ ⇧.

The UI uses five sizes. The role classes resolve onto them, so one class sets the size, the line height and the tracking together.

| Size | Weight     | Role classes                           | Use                                                                       |
| ---- | ---------- | -------------------------------------- | ------------------------------------------------------------------------- |
| 36   | 500, -3.5% | `text-display`, `text-title`           | Page titles and the display line.                                         |
| 15   | 500, -1.2% | `text-heading`, `text-lead`            | Card, panel and dialog titles and ledes, outside the editor chrome.       |
| 13   | 400        | `text-body`, `text-label`, `text-copy` | The chrome's voice: rows, buttons, fields, prose, the bar's Talk and Ask. |
| 12   | 400        | `text-meta`                            | The editor chrome's meta: agent cards, the runs, frame names, the zoom.   |
| 11   | 400        | `text-caption`, `text-micro`           | Captions and group headings. Key caps are `font-mono`; timings stay sans. |

Weights are 400 for text and 500 for labels, buttons, titles and the display line. Use 600 only for badges and the Talk button.

## Shape and space

- **Radius** comes in five steps: 6, 10, 16, 22 and 999. The tokens are `--r-xs`, `--r-sm`, `--r-md`, `--r-lg` and `--r-full`. The named corners resolve onto them:
  - 6: `rounded-tag`.
  - 10: `rounded-control` and `rounded-row`.
  - 16: `rounded-card` and `rounded-panel`.
  - 22: `rounded-sheet`.
  - 999: `rounded-pill`, for buttons, the bar and chips.
- **Space** follows 4, 8, 12, 16, 24, 32 and 48. Tailwind's `p-1`, `p-2`, `p-3`, `p-4`, `p-6`, `p-8` and `p-12` are those same steps. Use `--space-N` only in plain CSS.
- **Depth**: a resting control has `shadow-ring`. An island or a menu has `shadow-panel`, which is the glass shadow. A dialog has `shadow-modal`, the strong glass shadow.

## Glass

Glass is the chrome's one material: the bar, menus, task cards, Review Ink notes and dialogs. Two utilities carry it:

| Utility        | Fill (dark)        | Fill (light) | Blur                | Shadow                                            |
| -------------- | ------------------ | ------------ | ------------------- | ------------------------------------------------- |
| `glass`        | rgba(16,20,29,.80) | white 80%    | 24px, saturate 165% | 7% inner highlight, hairline, `0 16px 44px -12px` |
| `glass-strong` | rgba(19,24,34,.92) | white 95%    | 30px, saturate 170% | the deeper modal shadow                           |

Some browsers have no `backdrop-filter`, and some people turn on `prefers-reduced-transparency`. They get the solid fill (`--glass-solid`, `--glass-strong-solid`), so text on glass never depends on what is behind it. Glass has no border; the inner highlight draws its edge.

```tsx
<div className="glass h-11 rounded-pill p-1">…the bar…</div>
<div className="glass-strong rounded-sheet p-5">…a dialog…</div>
```

## Dialogs

Every modal, sheet and confirm is one dialog, built on `Modal` (`src/components/ui/modal.tsx`), `Sheet` or `ConfirmDialog`. Share (mockup 09) is the reference.

- **Surface**: `glass-strong`, `rounded-sheet` (22px), 22px on top and 24px at the sides, over the `--scrim` with a 3px blur.
- **Header**: a 15px title at weight 500. Quiet context follows it in ink-3 (`ModalTitle context`): the canvas name, a repo, a price. No eyebrow, no badge, no icon tile unless the dialog is about that source or format (`AppIcon`, 40px).
- **Body**: 13px, the lede and secondary text in ink-2 or ink-3. Lists sit in a `ChoiceList` or a well, not in a bordered box of chips.
- **Footer**: actions right-aligned. At most one blue `action` button; Cancel and Close are ghost or ring. A destructive confirm is ink.
- **Focus**: the first control takes focus; the × comes after the content. The focus ring is the 2px signal outline.
- **Motion**: in over 280ms on the Abyss curve, 6px up from .98; out in 200ms on `ease-exit`. Reduced motion keeps the fade only.
- **Command palette**: a big quiet search line (15px, 56px tall), results grouped under ink-3 captions, each shortcut a small `Kbd`.

## The editor chrome

The mockups drew the chrome at 15px with a 60px bar; at 1440px in the real product that read oversized. Bryan's word on size wins over the mockups: the editor keeps the approved layout and order at this compact scale.

| Part       | Measure                                                                                                                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top line   | Two `glass` islands, 40px tall, `rounded-control`, 12px from the top and the sides. Left: the Diazo mark menu, the canvas name (click to rename), "/", the page switcher, the Layers toggle. Right: presence, Play, Share (the one primary). The gap between them is canvas.                                                          |
| Bar        | 44px of `glass` (4px in), 16px from the bottom. 36px icon buttons with 18px glyphs; Talk and Ask 36px tall with 13px labels; one thin rule between Talk and Ask, the tools and "…". 495px wide at 1440 (32px buttons and a 2px gap below 640px, so it fits a 390px phone). Review mode's bar and its hint pill use the same measures. |
| Task cards | 340px wide, 48px tall, 8px above the bar: a 13px title, a 12px meta line in `text-ink-2`, a 20px `JellyGlyph` or the state's mark, one quiet action (blue for Answer and Review). Two at most, then "n more".                                                                                                                         |
| Menus      | 30px rows of 13px text, one 16px glyph column, quiet 11px group headings, shortcuts as key caps at the row's end, checks and submenu chevrons in one 14px end slot. A command that cannot run says why in a tooltip, never as a bare grey row.                                                                                        |
| Text       | 13px for labels, rows and names; 12px `text-meta` (Geist sans, tabular numbers) for meta, frame names and the zoom; 11px key caps. Nothing in the editor chrome is above 13px. Text on `glass` is `text-ink` or `text-ink-2`: the glass may sit over a white or black frame, where `text-ink-3` drops under 4.5:1.                    |
| Phone      | Below 640px Talk and Ask keep their glyphs, the islands keep the mark, the name and Share, Layers and Present move into "…", and the task cards keep to the left so the zoom pill keeps its corner above the bar.                                                                                                                     |

## Motion

- **Curve**: `ease-abyss`, `cubic-bezier(.23,1,.32,1)`, for every move of the chrome. `ease-out` is the same curve.
- **Press**: the `press` utility scales to .97 over `--dur-press` (160ms).
- **Durations**: `--dur-instant` (80ms) to fade a hover in, `--dur-fast` (140ms) to fade it out. Then `--dur-base` (200ms) for an element entering, `--dur-slow` (280ms) for a panel and `--dur-slower` (420ms) for a number roll. `src/lib/motion.ts` mirrors them for script.
- **Never animate** zoom, pan, arrow-key nudges, undo or redo, typing or Tab selection.
- **Reduced motion**: a transform becomes a 120ms fade, and the shimmer, the beam and the jellyfish hold still. A global rule in `src/styles.css` enforces it; script animation goes through `animate()`.

## The jellyfish

The jellyfish is the agent's living signature: a procedural ASCII renderer, our own code, in `src/components/abyss/`. It adds no dependency.

`<AsciiJellyfish />` fills its box with a canvas:

```tsx
<div className="relative h-[560px]">
  <AsciiJellyfish count={6} avoid={[[0.28, 0.72]]} className="absolute inset-0" />
</div>
```

| Prop      | Default   | Meaning                                                                                                                    |
| --------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `variant` | `hero`    | `hero` is a background field of jellies rising slowly, for Sign in and Home. `mini` is one jelly of dots pulsing in place. |
| `count`   | 5         | The number of jellies in a hero field.                                                                                     |
| `density` | 1         | The density of the glyph grid. At 1 a cell is 7x11px; 2 halves it.                                                         |
| `seed`    | 7         | The same seed draws the same field on every load.                                                                          |
| `avoid`   | none      | Bands of the width kept clear, as fractions: the composer's column, for example.                                           |
| `palette` | the theme | Forces `dark` or `light`. By default it follows `.dark` on `<html>`.                                                       |
| `still`   | false     | Holds one still frame, as reduced motion does.                                                                             |

The component owns its canvas:

- It fits the canvas to its box and to the device pixel ratio, capped at 2.
- It draws on one shared clock, at 30 fps at most.
- It pauses while the tab is hidden or the canvas is off screen, and resumes without a jump.
- Under reduced motion it draws a single still frame.
- The canvas is transparent, so the page's own `--ground` or `--paper` shows through.
- It is hidden from assistive tech.
- `data-jelly-state` reads `running`, `paused` or `still`, for tests and debugging.

`<JellyGlyph />` is the agent's working indicator: a mini jelly in a small tile with a faint life ring.

```tsx
<JellyGlyph size={32} label="Diazo is working" />
```

Sizes are 18 or 24 in a row or chip, 20 on the agent's cursor, on a run's row and in an agent card, and 48 alone. Give it a `label` when nothing beside it says the agent is working.

The maths is in `jellyField.ts`, which has no DOM: the glyph ramp, the palettes, the field and the clock. `tests/jellyField.test.ts` covers it, and `tests/jellyfishBrowser.test.ts` checks the real canvas in Chromium.

## Do and don't

| Do                                                                                  | Don't                                                       |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `bg-action text-on-action` for the one action on a screen.                          | `bg-signal text-white`: it fails contrast in dark.          |
| `text-life` and a `JellyGlyph` for the agent at work.                               | Cyan for a person, a link, a success or decoration.         |
| A plain heading: `<h1 className="text-display font-medium">Three-step signup</h1>`. | A pill above the heading, or a coloured word inside it.     |
| A button that says what it does: "Send", "Create", "Invite".                        | A button with an arrow icon ("Send →", ↗).                  |
| `glass` on the bar and on menus over the canvas.                                    | A bordered, opaque panel docked to the side of the canvas.  |
| Meta in `text-meta text-ink-2 tabular-nums` on glass: `step 3 of 5 · 0:42`.         | Mono for sentences, or a tagline in a mono pill.            |
| `press` on buttons, `ease-abyss` on what moves.                                     | Bouncy springs on chrome, or motion on zoom, pan or typing. |
| A hero jellyfish on Sign in and Home, at most one field per screen.                 | A jellyfish as filler in cards, menus or empty states.      |
