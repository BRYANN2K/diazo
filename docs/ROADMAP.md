# Diazo roadmap

What is being built, what comes after, and what is not decided. Read by anyone who wants to follow the project or help.
Status: current, updated 2026-12-27

The team plans its work in Linear (team `DIA`, project `diazo/dev`). **The state of an issue lives there.** This page is the short version: if the two disagree, Linear is right. The issue links open for team members only. To propose something from outside, read [CONTRIBUTING.md](../CONTRIBUTING.md).

The states: **now**, someone is on it; **next**, it comes after that; **later**, we want it but it is not started; **done**, it is merged into `dev`.

## The new interface

Every screen of Diazo is rebuilt, lot by lot ([DIA-83]). In the editor, the layers and the assets stand at the left. The settings are at the right, in the tab Design, with the chat in the tab beside it. The bar holds only the tools. The rules, the colours and the measures are in [design/interface.md](design/interface.md).

| Issue     | Outcome                                                                | State |
| --------- | ---------------------------------------------------------------------- | ----- |
| [DIA-84]  | The rules of the new interface are in the repository.                  | done  |
| [DIA-85]  | No glass, no blur, no glow: opaque paper, a line, a soft shadow.       | done  |
| [DIA-86]  | The app has its new colours, light first.                              | done  |
| [DIA-87]  | Two new faces, and four sizes of text.                                 | done  |
| [DIA-88]  | Buttons, fields, menus and dialogs have their new shapes.              | done  |
| [DIA-89]  | What is picked has a thin line and four squares.                       | done  |
| [DIA-90]  | You are yellow, an agent is cyan, another person is pink.              | done  |
| [DIA-91]  | A frame's status is a shape, not a colour to learn.                    | done  |
| [DIA-92]  | The name of the canvas and its layers share one column at the left.    | now   |
| [DIA-93]  | The pages and the layers are in one tab, the assets in another.        | now   |
| [DIA-94]  | The agent is a tab of the right column, beside the settings.           | now   |
| [DIA-95]  | One line asks right beside what is picked, and never hides it.         | now   |
| [DIA-96]  | Everything in Agent fits its narrow column.                            | now   |
| [DIA-97]  | Who is here, the zoom, the comments, Play and Share never move.        | now   |
| [DIA-98]  | One column at the right is for what is picked and for the page.        | now   |
| [DIA-99]  | The comments, Memory and Usage open in the right column.               | now   |
| [DIA-128] | Each row of the bar's "…" has a second place, before the bar changes.  | now   |
| [DIA-100] | The bar at the bottom holds the tools and nothing else.                | now   |
| [DIA-101] | A line above the bar says how a tool works.                            | now   |
| [DIA-129] | The line beside a thing takes lists and pictures, and keeps its words. | now   |
| [DIA-130] | A comment stays until somebody solves it, with all its answers.        | now   |
| [DIA-131] | What you draw is a comment at once, with nothing to send.              | now   |
| [DIA-132] | You read the words under what you draw, as under a highlighter.        | now   |
| [DIA-133] | Whoever a comment names hears of it once, with its finished words.     | now   |
| [DIA-134] | Write two words where one drew, and nothing more.                      | now   |
| [DIA-135] | A deleted frame comes back with its comments.                          | now   |
| [DIA-136] | Every comment is a pin, and its ink shows when one looks at it.        | now   |
| [DIA-137] | The code has one way to show a comment.                                | now   |
| [DIA-138] | An agent reads the comments in words, in pictures and in code.         | now   |
| [DIA-139] | The program knows in a few words what a stroke means.                  | now   |
| [DIA-140] | A click or a stroke says in a few words what it shows.                 | now   |
| [DIA-141] | A thin line shows what an open comment is about, on the page.          | now   |
| [DIA-142] | One tool, Mark, to click a thing or to draw on it.                     | now   |
| [DIA-143] | One reads the comments in one clean list, the solved ones apart.       | now   |
| [DIA-144] | One calls an agent by its name in a comment.                           | now   |
| [DIA-145] | One sees who is on a comment, and an agent does them one by one.       | now   |
| [DIA-146] | An agent can say that it did not do a comment, and why.                | now   |
| [DIA-147] | What an agent did waits on a black pin until one has seen it.          | now   |
| [DIA-148] | One looks at the page before a comment was done, and puts it back.     | now   |
| [DIA-151] | One draws without a network, and the comments leave when it is back.   | now   |
| [DIA-152] | A comment says that its thing left the page, and is put on it again.   | now   |
| [DIA-153] | One marks with a finger on a phone.                                    | now   |
| [DIA-168] | One agent is asked to do some comments, and that one only is told.     | now   |
| [DIA-74]  | One chooses the agent that does the open comments, from their list.    | now   |
| [DIA-166] | One comment is about several things, added with Shift and a click.     | now   |
| [DIA-150] | A sketch is one comment, which says what it looks like.                | now   |
| [DIA-167] | One opens a solved comment again, and a link to one says it is solved. | now   |
| [DIA-169] | A name in a comment is a tag, in the colour of who it is.              | now   |
| [DIA-170] | One follows the comments an agent does as one run, and stops it.       | now   |
| [DIA-171] | A comment that waits for an agent can be given to Diazo.               | now   |
| [DIA-172] | The page is kept as it was before each comment an agent does.          | now   |
| [DIA-173] | An agent asks about a comment, and one answers with one press.         | now   |
| [DIA-174] | One asks an agent again from the pin of what it solved.                | now   |
| [DIA-175] | An agent gives two ideas, and one takes one.                           | now   |
| [DIA-176] | The program knows what a sketch is made of: a photo, a line.           | now   |
| [DIA-177] | A comment that arrives late is taken once, and in its place.           | now   |
| [DIA-178] | A comment says who changed its thing since, with Solve beside it.      | now   |
| [DIA-149] | One compares two ideas on the page, and nobody else sees it.           | now   |
| [DIA-179] | One asks an agent from a phone, and follows it on one line.            | now   |
| [DIA-180] | A canvas opens on the agent, and shows a page of twelve wide frames.   | now   |

The first eight are the look, the next twelve the shell of the editor. [DIA-130] to [DIA-148], with [DIA-150], [DIA-151], [DIA-152], [DIA-153], [DIA-166], [DIA-167], [DIA-168], [DIA-169], [DIA-170], [DIA-171], [DIA-172], [DIA-173], [DIA-74], [DIA-174], [DIA-175], [DIA-176], [DIA-177], [DIA-178] and [DIA-179], are the first steps of the new Mark, where a stroke is a comment at once. Each half is tried on `staging` before the next one starts.

The first piece of the sliders is under way. An agent leaves a few of them in its drawing, and the hand says how much.

| Issue     | Outcome                                                             | State |
| --------- | ------------------------------------------------------------------- | ----- |
| [DIA-154] | A frame carries its own sliders, and nothing loses them.            | now   |
| [DIA-155] | A slider moves live, and nobody loses their work when it is let go. | now   |
| [DIA-156] | The numbers of a frame are pulled at the top of its settings.       | now   |
| [DIA-157] | A colour, a word or an option is chosen among the numbers.          | now   |
| [DIA-158] | Every new drawing of an agent comes with three to five sliders.     | now   |
| [DIA-159] | A component keeps following the slider it was made under.           | now   |
| [DIA-160] | The thing that a slider moves is pulled right on the canvas.        | now   |
| [DIA-161] | The same slider is pulled on several frames, or on the whole page.  | now   |
| [DIA-162] | One more slider is asked for right where it is missing.             | now   |
| [DIA-163] | A value set by hand stays, and an agent asks before it moves it.    | now   |
| [DIA-164] | The line of a slider is red where it breaks the layout.             | now   |
| [DIA-165] | One sees somebody else pull a slider, while they pull.              | now   |

The lots after this one: Ask, the settings of what is picked, reviews and comments, sign-in and Home, the settings and the libraries, windows and menus, prototype and film, the phone, then from an approved frame to a pull request.

## Ask v2

One place to ask an agent for work, follow it and review it ([DIA-2]). A run is one piece of agent work, from the request to the result.

| Issue    | Outcome                                                                                                | State |
| -------- | ------------------------------------------------------------------------------------------------------ | ----- |
| [DIA-3]  | A clear change asked in the chat is drawn at once, then you keep it or revert it.                      | done  |
| [DIA-4]  | One menu picks the model and its effort.                                                               | done  |
| [DIA-5]  | Runs, a view of Ask, lists the work of every agent and opens each run.                                 | done  |
| [DIA-6]  | Cards above the bar show the two runs that matter most.                                                | done  |
| [DIA-9]  | The name of a frame says what the agent is doing with it.                                              | done  |
| [DIA-11] | The agent runs outside the web server, so a restart no longer cuts its work.                           | done  |
| [DIA-30] | The test instance runs the agent beside the web server.                                                | done  |
| [DIA-23] | The mockups of the other Ask screens are settled: the runs, their detail, the cards.                   | now   |
| [DIA-7]  | One field replaces the two agent fields and carries what is selected.                                  | done  |
| [DIA-8]  | You follow, answer and review a run in its thread.                                                     | done  |
| [DIA-10] | We know how often each model picks the right answer to an ask: words, a drawing, a plan or a question. | later |
| [DIA-12] | An outside agent can ask the person a question.                                                        | later |
| [DIA-13] | A canvas job takes far fewer model turns, with a render at least as good.                              | later |
| [DIA-14] | Runs are the only record of agent work.                                                                | later |

## The new design

Every screen follows the same rules, in dark and in light ([DIA-15]). The design is called Abyss and its rules are in [design/abyss.md](design/abyss.md). The new interface above replaces it, one lot at a time. Home, sign-in, the editor, Ask, the dialogs and the secondary pages are done.

| Issue    | Outcome                                                          | State |
| -------- | ---------------------------------------------------------------- | ----- |
| [DIA-25] | The app looks like its mockups: fills, icons, glass.             | done  |
| [DIA-29] | Review notes sit beside the frame and no longer hide the design. | done  |
| [DIA-31] | The Inspector and the Layers panel follow their mockup.          | done  |
| [DIA-16] | The last panels are checked against the design rules.            | done  |
| [DIA-32] | The shared pieces and the last dialogs follow the design.        | done  |
| [DIA-33] | Review marks show in review mode only.                           | done  |
| [DIA-17] | The README shows what Diazo looks like.                          | next  |
| [DIA-34] | The small gaps left after the redesign are fixed.                | now   |
| [DIA-18] | Each colour role has one name in the code.                       | later |

## The release

`main` is what people install. [DIA-19] brings Ask v2 and the new design to it, with the server, the installers and the desktop app together. It comes next, once the maintainer has used both on the test instance and says go.

## Other work

| Issue    | Outcome                                                                     | State |
| -------- | --------------------------------------------------------------------------- | ----- |
| [DIA-21] | The local database is protected while in use, and a backup can be restored. | next  |
| [DIA-22] | A test fails because the code is wrong, not because the machine is busy.    | next  |
| [DIA-24] | An agent can check motion effects before it saves them.                     | later |

New to the team? Start with [DIA-1], then take an issue that has no assignee.

## Not decided

- **Rust.** Writing the web server in Rust is a brainstorm ([DIA-26], [DIA-27], [DIA-28]). The current server is measured first, and a first Rust crate may join the repository to try it. No decision is taken yet. Until then, server-side changes are paused: DIA-10, DIA-12, DIA-13 and DIA-14 wait. The new interface is the exception: since 27 December 2026, its issues may change the server without waiting.
- **Motion Studio and Orca.** Part of both is merged. What is left is described in the proposals ([Motion Studio](../.workflow/changes/motion-studio/proposal.md), [Orca](../.workflow/changes/orca-integration/proposal.md)), and the last lots of the new interface take it up.
- **What came with doop.** The iOS app stays: it shows the web pages and adds the lock screen. Nobody has decided what happens to the browser and editor plugins, and the Team plan ([PRD](PRD.md), Q1 and Q2). Leave them alone for now.

## Not doing

- A public address for the owner's instance ([ADR 0004](adr/0004-expose-the-instance-over-tailscale-only.md)).
- Running the HyperFrames code inside Motion Studio ([ADR 0010](adr/0010-adopt-the-hyperframes-contract-with-a-waapi-runtime.md)).
- Merging doop's pull request #299, a second component system ([upstream resync](runbooks/upstream-resync.md)).

[DIA-1]: https://linear.app/bryann2k/issue/DIA-1
[DIA-2]: https://linear.app/bryann2k/issue/DIA-2
[DIA-3]: https://linear.app/bryann2k/issue/DIA-3
[DIA-4]: https://linear.app/bryann2k/issue/DIA-4
[DIA-5]: https://linear.app/bryann2k/issue/DIA-5
[DIA-6]: https://linear.app/bryann2k/issue/DIA-6
[DIA-7]: https://linear.app/bryann2k/issue/DIA-7
[DIA-8]: https://linear.app/bryann2k/issue/DIA-8
[DIA-9]: https://linear.app/bryann2k/issue/DIA-9
[DIA-10]: https://linear.app/bryann2k/issue/DIA-10
[DIA-11]: https://linear.app/bryann2k/issue/DIA-11
[DIA-12]: https://linear.app/bryann2k/issue/DIA-12
[DIA-13]: https://linear.app/bryann2k/issue/DIA-13
[DIA-14]: https://linear.app/bryann2k/issue/DIA-14
[DIA-15]: https://linear.app/bryann2k/issue/DIA-15
[DIA-16]: https://linear.app/bryann2k/issue/DIA-16
[DIA-17]: https://linear.app/bryann2k/issue/DIA-17
[DIA-18]: https://linear.app/bryann2k/issue/DIA-18
[DIA-19]: https://linear.app/bryann2k/issue/DIA-19
[DIA-21]: https://linear.app/bryann2k/issue/DIA-21
[DIA-22]: https://linear.app/bryann2k/issue/DIA-22
[DIA-23]: https://linear.app/bryann2k/issue/DIA-23
[DIA-24]: https://linear.app/bryann2k/issue/DIA-24
[DIA-25]: https://linear.app/bryann2k/issue/DIA-25
[DIA-26]: https://linear.app/bryann2k/issue/DIA-26
[DIA-27]: https://linear.app/bryann2k/issue/DIA-27
[DIA-28]: https://linear.app/bryann2k/issue/DIA-28
[DIA-29]: https://linear.app/bryann2k/issue/DIA-29
[DIA-30]: https://linear.app/bryann2k/issue/DIA-30
[DIA-31]: https://linear.app/bryann2k/issue/DIA-31
[DIA-32]: https://linear.app/bryann2k/issue/DIA-32
[DIA-33]: https://linear.app/bryann2k/issue/DIA-33
[DIA-34]: https://linear.app/bryann2k/issue/DIA-34
[DIA-74]: https://linear.app/bryann2k/issue/DIA-74
[DIA-150]: https://linear.app/bryann2k/issue/DIA-150
[DIA-166]: https://linear.app/bryann2k/issue/DIA-166
[DIA-83]: https://linear.app/bryann2k/issue/DIA-83
[DIA-84]: https://linear.app/bryann2k/issue/DIA-84
[DIA-85]: https://linear.app/bryann2k/issue/DIA-85
[DIA-86]: https://linear.app/bryann2k/issue/DIA-86
[DIA-87]: https://linear.app/bryann2k/issue/DIA-87
[DIA-88]: https://linear.app/bryann2k/issue/DIA-88
[DIA-89]: https://linear.app/bryann2k/issue/DIA-89
[DIA-90]: https://linear.app/bryann2k/issue/DIA-90
[DIA-91]: https://linear.app/bryann2k/issue/DIA-91
[DIA-92]: https://linear.app/bryann2k/issue/DIA-92
[DIA-93]: https://linear.app/bryann2k/issue/DIA-93
[DIA-94]: https://linear.app/bryann2k/issue/DIA-94
[DIA-95]: https://linear.app/bryann2k/issue/DIA-95
[DIA-96]: https://linear.app/bryann2k/issue/DIA-96
[DIA-97]: https://linear.app/bryann2k/issue/DIA-97
[DIA-98]: https://linear.app/bryann2k/issue/DIA-98
[DIA-99]: https://linear.app/bryann2k/issue/DIA-99
[DIA-100]: https://linear.app/bryann2k/issue/DIA-100
[DIA-101]: https://linear.app/bryann2k/issue/DIA-101
[DIA-128]: https://linear.app/bryann2k/issue/DIA-128
[DIA-129]: https://linear.app/bryann2k/issue/DIA-129
[DIA-130]: https://linear.app/bryann2k/issue/DIA-130
[DIA-131]: https://linear.app/bryann2k/issue/DIA-131
[DIA-132]: https://linear.app/bryann2k/issue/DIA-132
[DIA-133]: https://linear.app/bryann2k/issue/DIA-133
[DIA-134]: https://linear.app/bryann2k/issue/DIA-134
[DIA-135]: https://linear.app/bryann2k/issue/DIA-135
[DIA-136]: https://linear.app/bryann2k/issue/DIA-136
[DIA-137]: https://linear.app/bryann2k/issue/DIA-137
[DIA-138]: https://linear.app/bryann2k/issue/DIA-138
[DIA-139]: https://linear.app/bryann2k/issue/DIA-139
[DIA-140]: https://linear.app/bryann2k/issue/DIA-140
[DIA-141]: https://linear.app/bryann2k/issue/DIA-141
[DIA-142]: https://linear.app/bryann2k/issue/DIA-142
[DIA-143]: https://linear.app/bryann2k/issue/DIA-143
[DIA-144]: https://linear.app/bryann2k/issue/DIA-144
[DIA-145]: https://linear.app/bryann2k/issue/DIA-145
[DIA-146]: https://linear.app/bryann2k/issue/DIA-146
[DIA-147]: https://linear.app/bryann2k/issue/DIA-147
[DIA-148]: https://linear.app/bryann2k/issue/DIA-148
[DIA-149]: https://linear.app/bryann2k/issue/DIA-149
[DIA-151]: https://linear.app/bryann2k/issue/DIA-151
[DIA-152]: https://linear.app/bryann2k/issue/DIA-152
[DIA-153]: https://linear.app/bryann2k/issue/DIA-153
[DIA-154]: https://linear.app/bryann2k/issue/DIA-154
[DIA-155]: https://linear.app/bryann2k/issue/DIA-155
[DIA-156]: https://linear.app/bryann2k/issue/DIA-156
[DIA-157]: https://linear.app/bryann2k/issue/DIA-157
[DIA-158]: https://linear.app/bryann2k/issue/DIA-158
[DIA-159]: https://linear.app/bryann2k/issue/DIA-159
[DIA-160]: https://linear.app/bryann2k/issue/DIA-160
[DIA-161]: https://linear.app/bryann2k/issue/DIA-161
[DIA-162]: https://linear.app/bryann2k/issue/DIA-162
[DIA-163]: https://linear.app/bryann2k/issue/DIA-163
[DIA-164]: https://linear.app/bryann2k/issue/DIA-164
[DIA-165]: https://linear.app/bryann2k/issue/DIA-165
[DIA-167]: https://linear.app/bryann2k/issue/DIA-167
[DIA-168]: https://linear.app/bryann2k/issue/DIA-168
[DIA-169]: https://linear.app/bryann2k/issue/DIA-169
[DIA-170]: https://linear.app/bryann2k/issue/DIA-170
[DIA-171]: https://linear.app/bryann2k/issue/DIA-171
[DIA-172]: https://linear.app/bryann2k/issue/DIA-172
[DIA-173]: https://linear.app/bryann2k/issue/DIA-173
[DIA-174]: https://linear.app/bryann2k/issue/DIA-174
[DIA-175]: https://linear.app/bryann2k/issue/DIA-175
[DIA-176]: https://linear.app/bryann2k/issue/DIA-176
[DIA-177]: https://linear.app/bryann2k/issue/DIA-177
[DIA-178]: https://linear.app/bryann2k/issue/DIA-178
[DIA-179]: https://linear.app/bryann2k/issue/DIA-179
[DIA-180]: https://linear.app/bryann2k/issue/DIA-180
