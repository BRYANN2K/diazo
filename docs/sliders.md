# Sliders

How a frame says which of its values a hand may change. For whoever writes the HTML of a frame: an agent or a person.
Status: current, updated 2026-12-27

A slider is one value that is left open in a drawing: how high the water is, what time it is, which season. The
frame reads that value, and a hand changes it without a new request. The code is `shared/sliders.ts`.

## Write a slider

One slider is one `<style>` element. It holds one variable on `:root`, and nothing else:

<!-- prettier-ignore -->
```html
<style data-doop-slider="Water" data-min="0" data-max="100" data-step="1" data-unit="%">:root{--water:40}</style>
```

The rest of the frame reads the variable, in CSS with `var(--water)` or in a script. A frame has twelve sliders at
most, and they show in the order they are written.

**Write it at the top of the frame, straight in `<head>` or in `<body>`, never inside an element.** Moving or deleting an
element then does not take a slider along. One in a comment, a script or a `<template>` is not read.

| What it changes | `data-kind`       | What the variable holds                                                               | What it needs                               |
| --------------- | ----------------- | ------------------------------------------------------------------------------------- | ------------------------------------------- |
| A number        | none, or `number` | `--water:20`, without its unit                                                        | `data-min`, `data-max`, `data-step`         |
| A colour        | `colour`          | `--accent:#1F5C43`                                                                    | `data-options`: 2 to 6 colours, with commas |
| A small choice  | `choice`          | `--season:late-summer`: the option in small letters, with a hyphen for each space     | `data-options`: 2 to 4 options, with commas |
| On or off       | `switch`          | `--birds:on`, or `off`                                                                | Nothing                                     |
| A word          | `word`            | `--sign:"Brightside"`: in quotes, and it may be empty. By hand, 80 characters at most | Nothing                                     |

- **A number has no unit in its variable.** The frame adds it: `calc(var(--water) * 1%)`.
- `data-unit` is what is shown after the number, as it is written, with its spaces: `%`, `px`, or ` of 4` for
  "3 of 4". With `time` the number is an hour, and 18.75 shows as "18:45".
- Steps are counted from `data-min`. Both ends can always be reached. A number that is out of its ends keeps its
  value, and stands at the end it has passed.
- A colour is `#` and 3 or 6 hex digits. Its case does not matter.
- An option has letters, digits, spaces and hyphens, 24 characters at most. Two options never read the same.
- A word is written as `JSON.stringify` writes it, with `<\/` for `</`. A script reads it with `JSON.parse`.
- CSS reads a choice or a switch with `@container style(--season: winter)`. This never matches `html` itself: what
  changes goes on `body`, or under it.
- A token of the canvas may have the same name. In this frame, the slider is the one that counts.

## Whose value it is

| Attribute     | What it says                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------- |
| `data-left`   | The value the agent left, as the variable holds it. It is where the tick stands              |
| `data-by`     | The name of that agent                                                                       |
| `data-set-by` | The account of the person who set the value it has now. Without it, the value is the agent's |

**An agent leaves the three out: Diazo writes them.** When an agent adds a slider or changes its value, `data-left` is
that value, `data-by` is the name of the agent, 60 characters at most, and `data-set-by` goes. When the value stays the
same, so do the three, whatever the agent wrote in them. Diazo compares with the last finished drawing, also while a new
one arrives in pieces. A copy, an older version put back and the HTML that a person saves keep the three as they are.

Without `data-left`, the value the agent left is the one that is there, and the first
change by hand writes it down. If a person has set the value and `data-left` is missing, there is no tick and no way
back. The name of a person is never written in a frame.

## What an agent reads

- `get_frame` lists the sliders of a frame: the name, the value as one reads it, its two ends or its options, and who
  set it. "Time 18:45, from 5:00 to 21:00, set by Noé". Somebody who is not on the canvas is "somebody". The HTML it
  gives has no `data-set-by`, which is the ID of an account: Diazo puts it back when the value stays.
- `get_canvas` says how many each frame has (`sliderCount`).
- `check_frame` says how far each number may go before something breaks. See
  [How far a number may go](#how-far-a-number-may-go).
- `export_frame_code` gives the values, with nothing that is only for Diazo.
- After a whole frame is written, one note says what to mend: a slider that is broken, one with the name of a token, one that
  nothing reads, more than five, or fewer than three in a new frame. The frame is saved either way. A picture, an
  imported page and the main of a component need none.

When to leave some, and which ones, is in the guide of the agents (`SLIDERS`, `server/guide.ts`).

## Say what a slider moves

`data-doop-grip="--time"` on an element says that this slider moves it:

<!-- prettier-ignore -->
```html
<div class="sun" data-doop-grip="--time"></div>
```

When the frame is picked, the editor draws a small square in the middle of this element, and one pulls the thing by
it. Only a number has one. Put it where the hand would go:

| What moves             | Where the grip goes                                                               | How it is pulled                                |
| ---------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------- |
| A thing with a place   | On the thing itself: the sun                                                      | Along its way: an arc, a line, a circle         |
| A level                | On an empty element at the level, not on the water, whose middle goes half as far | Up and down with the level                      |
| The round of a corner  | On an empty element in the round of that corner                                   | Along the diagonal of the corner                |
| A space between things | On an empty element in the middle of the space, which stays there                 | Right or up for more, 240px for the whole range |

<!-- prettier-ignore -->
```html
<style>
  /* the sun, along its arc */
  .sun { --turn: calc((var(--time) - 5) / 16 * 180deg); position: absolute; width: 60px; height: 60px; margin: -30px;
    left: calc(400px - cos(var(--turn)) * 300px); top: calc(340px - sin(var(--turn)) * 280px); transition: left .3s, top .3s; }
  /* the level of the water: the grip is at the top of it */
  .water { position: absolute; inset: auto 0 0; height: calc(var(--water) * 1%); }
  .water i { position: absolute; top: 0; left: 50%; }
  /* the corner of a card: 0.293 of the radius is the middle of the round */
  .card { position: relative; border-radius: calc(var(--corner) * 1px); }
  .card i { position: absolute; left: calc(var(--corner) * .293px); top: calc(var(--corner) * .293px); }
  /* the space between two cards */
  .two { position: relative; display: flex; justify-content: center; gap: calc(var(--space) * 1px); }
  .two i { position: absolute; left: 50%; top: 50%; }
</style>
<div class="sun" data-doop-grip="--time"></div>
<div class="water"><i data-doop-grip="--water"></i></div>
<div class="card"><i data-doop-grip="--corner"></i></div>
<div class="two"><b></b><b></b><i data-doop-grip="--space"></i></div>
```

- An element of no size has its square too. When several elements name one slider, the first one drawn has it.
- There is no square on what one does not see: `display: none`, `visibility: hidden`, opacity 0, or a middle past the
  edge of the frame or of a box that cuts it. Round corners and `clip-path` of that box do not count.
- When one presses, the frame tries up to 30 values and measures the thing at each, all before the browser paints.
  Transitions are off meanwhile. A thing that goes less than 24px on the screen is pulled as the space is.
- **Keep what a script does for a value short.** It hears `doop:tune` for each value tried. The frame stops trying after
  120ms, and the thing then goes straight between the values it has.
- A thing that a script moves later than `doop:tune`, in a timer or in an animation frame, seems not to move, and is
  pulled as the space is.

## In a component

An element that a slider moves still follows it once it is a component, and so do its instances in this frame. The slider
stays the frame's: a component has none of its own.

- **In a frame that has a slider of the same variable**, an instance follows that one, whatever its name.
- **In any other frame**, it holds the value that the slider had when the component was made, written in the
  component's stylesheet. A token or a variable of that frame with the same name does not change it.
- **A pull changes one frame.** The component has no new revision, and the other frames are not written. The same goes
  for `data-left`, `data-by`, `data-set-by`, and for the ends, the options or the name of the slider.
- The value that is held stays when the component changes for good. It is taken again, from the slider, only when the
  slider cannot have it any more: other ends, other options. Setting the variable on `:root` in the `css` of
  `update_component` changes it by hand.
- A component that is written with no slider beside it reads the variable with a value to fall back on:
  `var(--corners, 16)`. No value is held for it, so a token or a variable of the frame with that name counts too.
- A component made before 2026-12-27 holds a copy of the value, which hides the slider. It follows again after its next
  change for good.

All of this counts in the element's own `style`, in its rules, also in `@media` and `@container`, in `@keyframes`, in an SVG,
and in a variable that reads the slider. A script reads the variable of the page: no value is held for it.

A held value is set on nothing above its instance, so it changes neither the frame nor another component. A query such as
`@container style(--season: winter)` asks the parent of an element: in a frame without the slider, Diazo answers
`style(--season: winter)` and `style(--season)` itself. A range, `style(--corners > 10)`, is not answered: on the root of
a component it does not see the held value.

## When a slider is skipped

A broken slider is skipped, with the reason in words. The others still work, and so does the frame. It is broken when:

- it has no name;
- its `data-kind` is not in the table;
- its `<style>` holds anything else than one variable on `:root`: a second one, a rule, a comment;
- its variable is not `--` then letters, digits, `-` or `_`, or another slider already has it;
- its number has its unit (`--water:20%`);
- `data-min`, `data-max` or `data-step` is missing or is not a plain number;
- its ends are equal, or the wrong way round;
- its step is zero, or longer than the whole line;
- its options are missing or too many, or one of them is not allowed. `initial`, `inherit`, `unset`, `revert` and
  `revert-layer` are words that CSS keeps for itself;
- its value is not one of its options, not `on` or `off`, or a word without its quotes;
- it is the thirteenth.

Two sliders of one variable are the worst case: the second one is skipped, but its `<style>` still counts for the
browser, and hides what the first one says.

## How far a number may go

The two ends are chosen at one size of screen. So Diazo tries each number at both ends, while the others keep their value:
at 375px wide, and at the size of the frame. It counts what breaks there and holds at the value the agent left:

| What breaks                                | At 375px                                                                     | At the size of the frame        |
| ------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------------- |
| Something wider than the screen            | is wider than a phone, or is cut on a phone when the page hides what is past |                                 |
| A text that is cut                         | is cut on a phone                                                            | is cut                          |
| Something past the edge of the frame       |                                                                              | goes past the edge of the frame |
| Two texts or controls on top of each other |                                                                              | is partly covered               |

- When an end breaks, a search by halves finds the last value that holds, to one step. When several things break at that
  step, the first of the table is the one that is said, the title before the rest.
- The thing is named by its words, or "the title" for the first `h1`. For a text that is cut, it is the text itself, never the
  box around it. For the three others, a box that holds the first `h1` is the title too.
- **The middle of a line is not tried**: a value that breaks there while both ends hold is not found.
- What was broken already at the value the agent left is not counted.
- It takes five seconds at most. A slider that was not tried to its end has no limit, and nothing is said of it.
- A new value of a slider keeps the result until the next trial. Any other change of the frame, or a new size, drops it.
- The page has to draw what a value gives at the next picture after `doop:tune`. A script that gets there little by little
  is measured on its way. CSS transitions and animations are taken to their end.

`check_frame` has one line for each side that breaks, and says which sliders were not tried. Nothing holds a hand back.

## While one pulls, and after

A value that only shows is not in the HTML. No save, no copy and no check of the frame reads it, and no agent. Everybody
who has the frame open sees it while the hand moves, also people who can only look:

- a value that the slider does not take is not shown, nor a number past its ends;
- the frame of somebody who also pulls this slider shows their own hand. For everybody else, the last one to move shows;
- nothing of it shows in a frame that is locked, or that an agent draws;
- when the one who pulls leaves, or says nothing for five seconds, the frame shows what is saved.

Once it is let go:

- it is saved in the HTML as the server has it then, and nothing else of the frame changes. If somebody changed the
  frame at that moment, it goes in the newer HTML;
- while an agent draws the frame, it waits, and is written once in the finished HTML. Closing the tab before that
  loses this value, and nothing else;
- `data-set-by` is the account that let go of it, or goes away when the value is the one of `data-left`;
- when the slider is gone, does not take the value any more, or the save fails, the frame shows what is saved and a
  notice says which.

Each slider has its row in "Tune", at the top of the settings of its frame, and a number has its square on the thing it
moves too. A value set with the arrows is let go half a second after the last key. A colour, an option and a switch are
let go as soon as one clicks, and a word with Enter or when one leaves its field.

⌘Z gives back the value from before the pull with who had set it, also when somebody else has moved the slider since.
Two values of one slider kept less than 1.5 seconds apart are one step, and so are several frames moved together.

## Several frames at once

Two frames or more share a slider when it has the same variable, the same `data-kind` and, for a number, the same
`data-unit`. Pick them, or pick nothing for the whole page, and they have one row.

- **Use the same variable for the same thing** in the frames of one app: `--corners` in all of them, in `px`.
- The ends of the row are the highest low end and the lowest high end. The step is the longest one. A frame takes the
  value of the row even between two of its own steps. The options are those that all of them have. When no value or less
  than two options suit all, the slider is not shared.
- The name and the place of the row are those of the first frame that has it, from the top left.
- A locked frame does not count, nor one that an agent draws. A hidden one does.
- The line of the row has no red: [how far a number may go](#how-far-a-number-may-go) is told for one frame alone.
- Each frame is saved by itself, four at a time, those one sees first. One that has the value already is not written, and
  stays approved. **If the tab closes meanwhile**, the browser asks first. The frames that were not saved yet keep the
  value they had.

## What leaves Diazo

These give a frame, or an element, as it looks:

- "Export HTML" of a frame, and "Copy HTML" of a frame or of an element.
- The SVG of a frame or of an element, saved from the app or opened at the address that `export_layer` gives.

Each `<style>` stays, with its value and no attribute left, and `data-doop-grip` goes. The HTML that one edits in Diazo
still has them all, and so does an element that one copies with ⌘C to paste in Diazo.

## A frame in CSS

It has the five kinds.

<!-- prettier-ignore -->
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>The lake</title>
    <style data-doop-slider="Water" data-min="10" data-max="70" data-step="5" data-unit="%">:root{--water:40}</style>
    <style data-doop-slider="Paint" data-kind="colour" data-options="#1F5C43,#1D4E89,#8A3324">:root{--paint:#1F5C43}</style>
    <style data-doop-slider="Season" data-kind="choice" data-options="Late summer,Winter">:root{--season:late-summer}</style>
    <style data-doop-slider="Birds" data-kind="switch">:root{--birds:on}</style>
    <style data-doop-slider="Sign" data-kind="word">:root{--sign:"Brightside"}</style>
    <style>
      body { margin: 0; height: 100vh; position: relative; overflow: hidden; background: #f3ead8; font-family: system-ui, sans-serif; }
      h1 { margin: 0; padding: 40px 40px 0; font-size: 48px; color: var(--paint); }
      h1::after { content: var(--sign); }
      p { margin: 0; padding: 8px 40px; color: #40382c; }
      .water { position: absolute; inset: auto 0 0; height: calc(var(--water) * 1%); background: var(--paint); }
      .birds { position: absolute; top: 48px; right: 48px; font-size: 32px; display: none; }
      @container style(--birds: on) { .birds { display: block; } }
      @container style(--season: winter) { body { background: #e4edf3; } }
    </style>
  </head>
  <body>
    <h1></h1>
    <p>Boats leave at ten.</p>
    <div class="birds" aria-hidden="true">v v</div>
    <div class="water" data-doop-grip="--water"></div>
  </body>
</html>
```

## A frame drawn by a script

It reads its variable when it starts, and draws again each time `document` hears `doop:tune`. The `detail` of that
event is `{ name: '--time', value: '18.75' }`, and the value is the text of the variable.

- It hears each value while the hand moves, the one that is kept, and the saved one when it is given back. It may
  hear the same value twice, and the saved one for a moment when a picture of the frame is taken under a hand.
- The script does not run again for a value, so what it has drawn stays: draw over it, do not add to it.
- It is told of a variable of a slider only.
- When the rest of the HTML changes while a slider is held, the script hears the value that shows once more.

<!-- prettier-ignore -->
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>The sky</title>
    <style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25" data-unit="time" data-left="16">:root{--time:18.75}</style>
    <style>
      body { margin: 0; background: #10131f; }
      canvas { display: block; width: 100vw; height: 100vh; }
    </style>
  </head>
  <body>
    <canvas width="800" height="600" data-doop-grip="--time"></canvas>
    <script>
      const canvas = document.querySelector('canvas')
      const pen = canvas.getContext('2d')

      function draw(time) {
        const day = (time - 5) / 16
        const height = Math.sin(day * Math.PI)
        pen.fillStyle = `hsl(${20 + height * 190} 60% ${20 + height * 50}%)`
        pen.fillRect(0, 0, 800, 600)
        pen.fillStyle = '#ffd36b'
        pen.beginPath()
        pen.arc(60 + day * 680, 520 - height * 400, 40, 0, Math.PI * 2)
        pen.fill()
      }

      draw(Number(getComputedStyle(document.documentElement).getPropertyValue('--time')))
      document.addEventListener('doop:tune', (event) => {
        if (event.detail.name === '--time') draw(Number(event.detail.value))
      })
    </script>
  </body>
</html>
```
