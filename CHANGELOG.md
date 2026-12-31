# Changelog

What changed in Diazo, newest first. Read by users, instance admins and contributors.
Status: current through the fork's first changes, updated 2026-12-22

The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), 0.x, so a breaking change bumps the minor.

Diazo started on 2026-11-12 from doop 0.14.0. Versions up to 0.14.0 are doop's own; their notes stay in doop's repository and in this file's git history. The desktop app has its own log in [desktop/CHANGELOG.md](desktop/CHANGELOG.md). Every change below is on `main` and ships in the `:main` image; the fork has not tagged a web release yet.

## [Unreleased]

- A tip no longer takes a click meant for the button under it. On a phone, a long press on the empty canvas opens
  nothing for somebody who cannot edit. Inserting a template that is a whole frame says that it is on the page.
- Press ⌘Z three times quickly and three things are undone, also on a slow connection. ⌘Z no longer puts an older
  design over what somebody else drew in the meantime, and a frame that you undo, then redo, comes back with
  everything that was drawn in it.
- Change several settings of a layer quickly and each one is kept, also on a slow connection or while an agent
  writes in the same frame. One ⌘Z takes back one of them.
- A dialog that is open stays open when the window becomes narrow or wide, across the 900px where the editor changes
  its layout. What you typed, what was on its way and its place in the text are still there. No panel opens by itself
  when the window changes width.
- On a phone, "Getting started" can be read and opened: it is under the name of the canvas, no longer behind it. A
  menu row that is off says why in the row, and a long menu scrolls. On Windows and Linux, every shortcut is written
  with Ctrl, Alt and Shift, also in a sentence.
- Help & docs opens the README of Diazo, and an address that does not exist says so, with a button back to your
  canvases. Both opened Home, without a word.
- Leaving an automation with changes that are not saved asks first: save and leave, leave without them, or stay.
  Closing or reloading the tab brings the browser's own question.
- The desktop app asks the same before it quits, closes its window or restarts to update. What you write in an
  automation while it saves is kept, its name stops at 80 letters, and the time of its next run is on the clock
  of its schedule, with the time zone when it is not yours.
- Claude Code, Devin and Grok go on working while the window of the desktop app is hidden, in the Dock or under another
  app. Before, their runs failed after a while. The app does not need an update: the server brings it.
- When the desktop app is gone, the card says so: "The desktop app stopped responding. Open it, then retry." When Claude
  Code says why it failed, the card gives its reason in one sentence, without a key or the path of a file.
- When Claude Code on your computer stops at its limit of turns, the card and the conversation say so, as they do with a
  connected account: "Diazo ran out of turns before finishing. Retry when you are ready." What it drew stays. Before, they
  said that Diazo hit a snag. This needs the next version of the desktop app. The sentence is in Portuguese too.
- The settings at the right are now called Design. It is the first of the two tabs, before Agent, and the one a canvas opens
  on, so the settings of what you pick are in view at once. A canvas that you start with a prompt on Home still opens on
  Agent, the first time.
- Hold ⌥ to measure: the frame you measure to has a dashed line, and each distance is closed at both ends.
- Drag a frame: when it lines up with another one, the distance to the nearest is written, on each side.
- Resize a frame or an element: the size it had stays as a dashed line until you let go. Esc now puts a frame back too.
- Drag a guide: its position is written against the ruler, and a line above the bar says how to remove it.
- Point at a locked frame: it says how to unlock it.
- A group (⌘G) and a frame made of a selection (⌥⌘G) get a box that surrounds what they hold, also when it is placed
  freely. Nothing moves, and ungrouping leaves each thing where you see it. When no such box is possible, Diazo says so and
  changes nothing.
- Pull a corner of a new group of freely placed things, and what it holds grows and shrinks with it. The size of the
  letters stays. Groups made before keep what they do today.
- Read the comments in one clean list. Each line has the pin of its author, who, when, the words, then the thing and its frame.
  Two tabs say how many are open and how many are solved on the page.
- Answer and solve from the list, under a comment that somebody answered. What you typed waits there and in the thread, also when
  the list was closed or when somebody solves the comment meanwhile.
- A right click on a comment, on its line or on its pin, has Open, Copy the link and Solve.
- A solved comment unfolds in its place: its answers, "Open again", and "Go to it", which goes there and opens nothing.
- "Resolve" is "Solve" everywhere on the screen. The API, the webhooks and the tools of the agents keep their names.
- While you drag a pin, the thing under it has a line and its name. Esc puts the pin back.
- Going to a comment that was drawn shows the whole drawing, and the view zooms out when it has to.
- When Solve or Retry does not go through, the list and the thread say why, and the next press works.
- A comment says who changed its thing since: "Inès changed it 5 min ago", in the list and in its thread, with Solve beside it.
  You look, then you close it. When the thing is again what it was, after ⌘Z or an older version, the line goes by itself. It
  is about the thing and what is in it: a style written elsewhere in the page does not count. Agents read it too.
- An agent can ask you about a comment before it changes anything: "Only this title, or all four?" The answers are buttons
  under its question, in the list and in the thread. Press one, or write your own. The agent goes on, and it costs no task.
  While the question waits, nobody is on the comment, and its run says that it needs you.
- What an agent did stays in sight until you have seen it. The pin of a comment it solved turns black with a tick, for who
  wrote it and who asked. Under the pointer it says who, when and what was done; its thread has "Open again". Once opened
  and closed it goes, or by itself after seven days.
- When an agent ends what you asked, one notice says it: "Claude Code solved your comment in 23 seconds", or how many, and
  how many are still open.
- An agent says what it did when it solves a comment, in one sentence that the thread keeps.
- Ask an agent for ideas about one thing and it gives you two, A and B, without changing the page. Take one with a press, or
  ask for two others. "Put it back" lets you choose again.
- Compare two ideas on the page. The pin of such a comment says "A B": click it, and a small card shows the page as it was,
  with idea A or with idea B, to you alone. Tab goes from one to the next and Enter takes it.
- Ask an agent from your phone. "Ask an agent", at the head of the comments, opens a page with the agents, and one press asks. A
  black line over the bar then says "Claude Code is on 1 of 3", also while you draw, and "See them" opens the comments, where Stop is.
- Not happy with what an agent did? Click the black pin: "Do it another way" asks the same agent again in one press, and "Say
  one more thing" opens the field to add your words. With no task left, the comment stays solved.
- A note that an agent solves goes to Memory also when the agent did not take it first.
- Look at the page as it was before a comment that an agent did: press "Look at before" in the menu of its pin or of its line
  in Solved, for as long as you want to look. "Put it back" gives that page back to everybody and opens the comment again,
  and "Undo" does so in the notice. When that takes away what somebody changed since, it says who and asks first. ⌘Z brings
  the work of the agent back. For a sketch, the menu says "Look at my sketch" and
  "Back to my sketch".
- An agent can say that it did not do a comment, and why. The list says "Claude Code did not do it" in red with the reason,
  which is its answer in the thread. The comment stays open, and the agent goes on with the others. "Say it again" opens the
  thread with the name of the agent in the field: add a word, or send the name alone.
- Give a comment that waits to Diazo. While your own agent has not taken it, "Give it to Diazo" is under the comment, in the
  list and in its thread, for who can edit. Diazo starts at once, for one task of whoever presses. If the other agent comes back,
  it reads who has the comment and leaves it alone.
- After ten minutes with nobody on it, a request says so: "Claude Code has not looked yet", and how long your comments have
  waited. When its connection is taken away in the settings while it has comments, it says "Claude Code was disconnected" at
  once, and the comments wait again.
- The comments you ask an agent to do are one run, from the moment you ask. The card above the bar says "Claude Code on your
  comments", then the comment it is on and how far it is: "A softer title, 2 of 3". In Runs you see each comment: done, being
  done, next.
- Stop an agent on your comments from the run, the list or the thread. What is solved stays solved, and nobody is asked for
  the others any more. The thread says who stopped it, after how long, and "Nothing changed." when it wrote nothing. "Ask
  again" is right there.
- When you tell your own agent in its own window to do comments, that is a run too, and it is yours.
- Your own agent does one thing at a time on a canvas, a card or an ask. After ten minutes without a sign of it, its comments
  wait for it again. They stay with it when the server restarts; before, a restart stopped them all.
- A comment says when its thing left the page: "Button, not here any more", in the list and in its thread. Its pin stays
  where you had clicked. When the thing comes back, after ⌘Z or an older version, the line goes by itself.
- "Point at it again", beside it, moves the comment to the thing you click next, with its words and its answers. Esc leaves
  it as it is.
- An agent that writes a page whole and leaves out the ids of its things no longer loses the comments on them. The server
  finds each thing again before the page is saved, when there is no doubt which one it is.
- Each comment that an agent does keeps the page as it was just before it, as a version in the history of the frame. An ask
  of twenty comments on one frame takes twenty of the fifty versions a frame keeps, so the oldest ones leave sooner.
- See who is on a comment. A small square at the corner of its pin is white when an agent was asked, cyan when it is on it and
  red when it did not finish. The list and the thread say it in one line: "Waiting for Claude Code", "Claude Code is on it",
  "Next". The ring and the "!" of before are gone.
- An agent is on one comment at a time, and everybody sees the drawing of that one on the page.
- Diazo does your comments one by one, the oldest first. It says in each thread what it changed, then solves that comment. Before,
  it solved them all when it ended. One it leaves open says "Diazo did not finish" and why, with Retry.
- A thread says how long a request has waited: "Asked 9 min ago, not picked up yet."
- A name in a comment is a small tag in the colour of who it is: yellow is you, pink is somebody else, cyan is an agent. So
  you find the sentence that speaks to you, in the window, a thread and the list, and already while somebody types it.
- "Open again" brings back a solved comment, from its line in the Comments list or from its thread, for whoever can comment.
  Its answers and its pin come back with it, for everybody. An answer that was solved by itself before stays solved. No agent
  is asked, no email and no webhook leaves, and the status of the frame does not move. A comment whose frame or page is
  deleted stays solved, and Diazo says so.
- A link to a solved comment opens the canvas on its place and says "This comment is solved". "Show it" opens the list on
  its line. When the comment is deleted, or was solved long ago, the link opens its frame or its page and says "This comment
  is not here any more." Before, nothing was said.
- A link no longer takes you back to its page when you go to another one.
- Talk about several things in one comment. With the window for two words open, hold Shift and click another thing of the
  same frame: it is in the comment too, with a thin line round it, and the window says "2 buttons, one comment for both".
  Click it again with Shift to take it out. Twelve things at most.
- An agent reads every thing of such a comment, each by its name and with its code.
- Call an agent by its name in a comment. Type @ in the window for two words, in a thread or in the list: one list has the
  people, your agents, then Diazo and its roles. It says who is here now, which agent drew the page, and when each of the
  others was last here. It scrolls, so every name can be reached; before, it stopped at six.
- Your own agent, named in a comment, is asked for that comment once you are done writing, for no task. With several
  names, the first one has it. The status of the frame does not move.
- A name in an answer asks for the comment itself, with its whole thread, also for Diazo: once done, the comment is
  solved. The task is the one of whoever wrote the name. Name another agent later and the comment goes to that one. The
  first one is told, and leaves it alone.
- "Ask an agent", at the head of the Comments list, gives the open comments that nobody has to the agent you choose: the
  one that drew the page, Diazo, or another agent that has worked on this canvas. The menu says who is here now, when
  each of the others was last here, and who connected it. It is for who can edit, on a computer.
- "Copy for another agent", in the same menu, copies a text to paste to any agent, with the link, the comments and what to
  call. It holds no key and asks nobody.
- OpenRouter, DeepSeek, Kimi and Kimi Code show the models they really have for your key, as soon as they list them. Only
  models that can use tools are there. Whether one sees images and its efforts come from the provider too.
- OpenRouter opens on the current model of a few makers, and the search finds the hundreds of others. In Settings, a list
  of more than 12 models opens on a few too, with the same search.
- The server can ask one agent, Diazo or yours by its name, to do some open comments. That agent alone is told, and nobody
  else takes them. For Diazo it costs one task, however many comments; for your own agent nothing.
- Your own agent hears of it in the result of the next tool it calls on the canvas. `diazo wait` wakes for it at once, also
  in a version you have already, and `diazo wait --agent "Claude Code"` wakes for that agent alone.
- The `review.sent` webhook leaves again, once for each of these asks, with the name of the agent in `review.agent`.
- Retry on a comment that your own agent could not finish asks that agent again, and costs nothing. Before, it went to Diazo.
- Draw a sketch where the page has nothing yet: a box, then what goes in it. It is one comment. While its window is open,
  each stroke that starts in the box, or close to it, joins it, however long you wait. Each one is saved as it comes.
- The window says what a sketch looks like: "Looks like a photo, two lines and a button." The pin, the list and the thread
  say it in short when you wrote no word.
- An agent reads what a sketch looks like, its size in the frame, and what is just above and just below it.
- Mark on a phone. With the pen on, a head says "Mark" and the foot holds the words: draw with one finger, move with two.
  Tap a thing to comment on it. After a stroke the field comes to the foot, with a microphone, and takes the keyboard only
  when you touch it. The page goes up so that what you drew stays in sight, also over the keyboard. A pin opens its thread
  in the foot, and the count in the head opens the list.
- A click or a drawing on a frame shown as a picture, on a phone or a crowded computer screen, is saved at once. The frame
  is woken, and the comment takes the name of the thing when it answers.
- Draw and write without a network. The window and the list say "Saved on this computer", you go on, and nothing asks you
  to wait. A closed tab, a reload or a crash loses nothing. When the network is back each comment leaves on its own, once,
  in the order you made them, from any page. Whoever you named is told then.
- What the server refuses stays on the page with its words, and says why. When you can no longer open the canvas, Home says
  so with the words to copy.
- "Log out" says how many comments are only on this computer before it deletes them. If your session ends by itself they
  wait for you, and nobody else sees them.
- Solve, an answer and a request to an agent need the network. Without it their buttons are off and say "No connection".
- One tool to comment, Mark, with two keys, M and C. Click a thing, the ground or the name of a frame, or the canvas, and
  a window opens for two words. Drag, and you draw. The Comment tool is gone from the bar, also on a phone, where a tap
  clicks and a finger that moves draws. Two fingers move the canvas.
- A click with Mark picks nothing: what you had picked, its settings and the list at the right stay as they were. It
  also works on a frame that is shown as a picture or has nothing in it yet.
- The pointer of Mark is a yellow pencil. The line above the bar says when what you left is saved.
- Shift no longer draws an arrow. The arrows already there stay, and agents still read them. Draw a line from one
  frame to another to link the two.
- With Mark, a press on a pin opens it, and dragging from one draws. To move a pin, take Select.
- Ask, over a thing you picked, opens the line that asks beside it. It no longer leaves a comment, so
  `diazo wait` does not wake for it. A comment that names @Diazo still does.
- Open a comment and a thin line is round what it is about: the button, the card, each of several things, or the frame
  for the whole page. When it says that something moves, a dashed line shows where it goes. The lines follow the page
  while it is edited, moved or turned, and go when you close the comment.
- What you draw or click says what it shows, in a few words: "Small line, goes away", "Card, moves to the top", "Start
  free, opens Pricing". The window for two words says it over the field. The list, the thread and the pin say it when
  nobody wrote a word. Each person reads it in their language, and a new name in Layers does not change it.
- An agent reads the same in English, with what it means: "Small line, Landing Hero. Struck: take it away". A comment
  made before this change goes by the name of its thing, as it did.
- Draw on an element whose `data-doop-id` was written by hand, like `hero-title`, and an agent finds its code, also for
  a drawing made before. It read that the element was gone. When several elements have, or had, the same id, the
  agent gets the one you drew on, or reads that nothing says which one it is, and never the code of another.
- Tell your agent "take my comments on Landing Hero" and it can. It reads the open comments, drawn or left by a click, in
  words, in pictures and with the code each one touches, and takes only those you named: yours, those of
  somebody else, of a frame, of a page, a list, or all of them. Reading takes nothing. A comment that another agent has is left to it.
  A comment that an agent took has its ring, and goes to Memory once solved.
- For who wrote prompts or scripts around `get_review`: without a `review_id` it reads the open comments now, `review` is
  null, and `claim` without anything that says which comments takes nothing. A review sent before is read by its id.
- Every comment is one round pin with the letter of its author, whether it was drawn or left by a click: yellow for
  you, pink for somebody else, cyan for an agent. The pins stay on the page when you put Mark away, and Shift+C hides
  them. No frame covers one and no edge cuts one.
- What you drew shows when you look at it: point at its pin or at its line in the list, or open it. At any other time
  the page shows the designs alone, with the pen on too.
- Point at a pin to read its words, who wrote them and how many answers there are. Click it to open its thread, which
  has Solve, a link and one field to answer. Enter sends. What does not go stays in the field, with Try again.
- A drawing follows its frame when the frame is moved, turned, hidden or sent to another page. Before, the ink stayed
  behind. Drawings made before this change follow it too.
- Tab goes from pin to pin when nothing is picked, Enter opens one and Esc closes it. The view goes to a pin that is
  out of sight. Esc puts one thing away at a time: the thread, then the tool, then what is picked.
- If you can only look, a thread says whom to ask when you want to answer.
- The numbers and the colours of old reviews are gone from the page and the list, with the notes beside the frames and
  the counts beside their names. A mark that was green or blue says "Keep" or "Idea" before its words.
- Undo the deletion of a frame and its comments come back with it: every thread, open or solved, what was drawn over
  it, and the links to them. While the frame is deleted, none of them is on the page, in the list or in a count, and
  agents do not get them. Nobody is told again. If a comment had asked an agent and none had begun, its task is given
  back when the frame is deleted, and the comment comes back stopped, with Retry. The older versions of the frame do not come back.
- After a stroke, or a click, one small window opens beside the thing, with one field for two
  words. There is nothing to press: what you type is saved one second after your last key, and "Saved" says so once the
  server has it. Enter, Esc or a click elsewhere closes it, and Shift+Enter starts a new line. Type @ to name a person
  or an agent.
- That window, a thread and the line that asks beside what you picked open one at a time. What you did not send is kept.
- A stroke without words stays. A click where you wrote nothing leaves nothing.
- The bin deletes a comment, drawn or clicked, and Undo in the notice brings the same one back. Nobody is told again.
- When your words cannot be saved, the window stays open with them, says why and tries again. You can also try yourself,
  or give them up with the bin. Before you leave with words that are not saved, you are asked.
- "Saved" is a promise now: the server says it once its database has the comment, and says that it could not when the
  database refuses. A comment whose thing left the frame meanwhile stays on the frame, and keeps what the thing said.
- Your own words, on a drawing or a click, open in the same window again when you click them, until somebody answers or
  an agent has them. A comment left by a click before this change stays as it is.
- Esc closes the window and keeps Mark, where it put the tool away before. Esc once more puts it away.
- The words of a comment can have 10,000 letters. The window counts the last ones, and never cuts them.
- A comment that names an agent is always saved. If you cannot edit the canvas, the name is only a word and no
  agent is asked. If you have no task left, the comment stays, no agent is asked, and the page tells you.
- What you draw with Mark is a wide highlighter: on something light you read the words under it. On something dark
  it stays plain, so that you see it, and so does what was drawn before.
- What you draw with Mark is a comment as soon as you lift the pen. Everybody sees it, there is nothing to send,
  and no agent starts by itself. Strokes drawn close together are one comment. Write its words after: a
  person or a role you name with @ is told then. Change them or delete the drawing until somebody answers or an
  agent has it.
- The bar of a review is gone, with its three colours, its eraser, Send and the keys 1, 2 and 3, and so is the card of
  a review that is not sent. With the pen on you keep the tools. Ink is yellow when you drew it, and pink when somebody else did.
- Solving the last open comment of a frame in Changes requested puts it in Ready for review, whether it was
  drawn or left by a click. Drawing and writing never change a status.
- A mark that you drew in a review and never sent stays yours. Only you see it, on the page and in the list, with
  "Only you see this". Share it and it is an open comment like any other: nobody is told and no agent starts. Or
  delete it, with Undo. One at a time. Nobody else gets it, and no agent reads it. A review already sent stays as it
  is, and the agent that has it can finish.
- If a tab was open before this change, reload it: what you draw there is saved but does not show, and its Send
  asks nobody. `diazo wait` does not wake for a comment that names no role.
- An open comment stays until somebody solves it, with all its answers, however many came after it. Before, a canvas
  showed its newest hundred comments, and an older one went even when it was open. An old one that is still open
  comes back when the server starts. If it had asked an agent and none took it, it reads as stopped, with Retry:
  nothing starts by itself.
- The place where an agent will draw next has a dashed line and still grey blocks, under the agent's name and
  "Works here next". It no longer looks as if the agent were drawing there already.
- In Ask, a Stop, a Go design, a Retry or a change to a plan that does not go through says so beside its button,
  and why: without a network, it tells you to check your connection. Pressing again sends it.
- Save plan, in the edit of a plan, keeps what you wrote. The server refused it each time, and nothing said so.
- The window of the plans says where the receipts go only to the owner of the workspace, who pays.
- When a workspace does not load, the window of the plans says so and offers to try again. Only the owner reads
  about paying, and the plans are in Portuguese for who reads Portuguese.
- On Home, the plus of the prompt box no longer offers to connect designs from Figma, Canva and Photoshop: Diazo
  cannot import them. "Import a design" is still there, for a website or a GitHub repository.
- Ask for a slider where it is missing. "+" beside "Tune" opens a field under the last row: write "birds", press Enter,
  and Diazo makes it. A row says so meanwhile, also after a reload, and the slider takes its place. If Diazo has a
  question, you answer it there. If no slider comes, the row says why. It works for one frame, for several and for the
  whole page.
- A frame without sliders says so, with one button: "Give me some".
- A slider that you set stays where you put it, whatever an agent writes in the frame. When the agent has a reason to
  change it, it asks: its question waits under the row, with the value it would like as a cyan square on the line and
  on the thing itself. "Move it" gives it that value, "Keep mine" ends the question, and pulling the slider answers too.
  ⌘Z brings all of it back. A yellow square beside the name of the frame says that a question waits for you. The agent
  goes on with the rest meanwhile.
- `diazo push` counts as your own hand: a slider that it changes is set by you.
- Pull one slider for several frames. Pick a few frames, or none for the whole page, and what they share has one row:
  "Tune", or "Tune the whole app". It says "12 to 20px" when they differ, and all of them follow your hand. Letting go
  is one step of ⌘Z, and each frame gets its own value back. Locked frames are left alone, and the line above the bar
  says how many follow, and how many are approved and go back to review.
- Pull the thing itself. On a frame you picked, what a slider moves has the same square as its row: take the sun, the
  water or the corner of a card where it is, and it follows your hand. Its name and its value are beside it, a dotted
  line shows where it can go, and a dashed one where the agent had left it. What hardly moves, as the space between
  two cards, is pulled right or up for more. The keys are those of the row. On a computer only.
- One line above the bar says how many sliders the frame has, until you have changed one: a
  number, a colour, an option, on or off, or a word. While you pull, it says that
  letting go keeps the value and that ⌘Z goes back.
- Pick a frame that has sliders: "Tune" comes first in its settings, with a row for each number. Pull the row, type
  the number, or use the arrows, and the frame follows. The square is white while the value is the agent's, yellow
  once you set it, pink when somebody else did, and cyan when an agent has just moved it. A tick stays where the agent
  had left it, and a click on it goes back there. The rows are off while an agent draws the frame, and in a locked
  one. A phone has none yet.
- "Tune" also has a row for a colour, a small choice, on or off, and a word. They are kept as soon as you choose, and a
  word with Enter or when you leave its field. A small square beside the name says who set it, and a click on it goes
  back to what the agent had left.
- The line of a number is red past the value where it breaks the layout, and one sentence says what happens there: "Past
  72, the title is cut on a phone." Diazo tries both ends of each slider when you pick the frame, on a phone and at the
  size of the frame. You can still go there. An agent reads the same in `check_frame`.
- A frame can carry its own sliders: a few values that an agent leaves open in its HTML, for a hand to change later.
  They come through edits by hand, new tokens and fonts, copies and older versions. "Export HTML", "Copy HTML"
  and the SVG export, of a frame or of an element, give it as it looks, without them. How to write one:
  `docs/sliders.md`.
- Every agent, Diazo's or your own, leaves three to five sliders in each new frame it draws, made for that drawing. It is
  told when one does nothing or is broken. An agent that comes later reads the values, and who set them. A frame that was
  already there gets some only when you ask.
- The value of a slider can be shown live and saved once, without drawing the frame again, for everybody who has it
  open. A change that somebody else makes at the same moment is kept, and ⌘Z changes that one value alone.
- While somebody pulls a slider, the frame follows on the screen of everybody who has it open, also of people who can
  only look. In "Tune", the square of that row is pink with their name beside it. Nothing is saved until they let go,
  and the saved value is back if they leave in the middle.
- A component follows the slider of the frame it is in, with all its instances there. Moving a slider no longer writes the
  other frames that use the component, nor takes their approval: there, it keeps the look it was made with. A component
  made before follows again after its next change for good.
- Diazo has a new logo, a ring of six shapes, everywhere the old one showed: the app, the browser tab, the README, the
  extension and the plugins. The icon of the desktop app changes with its next version.
- A notice never passes in front of the buttons of the timeline, on its way in or when the timeline opens under it.
- The small bar above what you picked is about half as wide, with everything one click away: Ask first, then a comment, the
  words, the code, the link, and "…" for the menu of a right click. Ask opens the line right beside the thing and leaves no
  comment. It stays between the two columns on a computer, and while you write only the bar of the text is there.
- In Prototype mode you pull a yellow square from what you picked to another frame, and its link is yellow too.
- One click on a frame that is tiny on the screen opens the window of a comment. It took two.
- "Edit text" opens the text of a box that has a `<style>` before it. It opened nothing.
- With the keyboard inside the page of a frame, its title line says what the checks found, as it does under the pointer.
- Signing up asks for the name that people will see.
- In the desktop app, no menu, list or tip goes under the tabs at the top of the window any more. One that is too tall for
  the room scrolls.
- The menus of the line beside what you picked, "+" and the models, stay with that line while you pan or zoom.
- When you answer the agent, or keep or revert its frames, your screen shows where the work stands. On a slow
  connection it could stay on "queued" while the agent worked, or bring back frames that somebody else had
  already decided on. What somebody else writes in a frame while you revert it, roll back a run, restore a
  version, draw in it or move it to another page now stays on your screen, and your next edit keeps it. The same goes
  for a layer that could not be moved: only a frame that nobody else changed goes back to how it was.
- In Share, somebody who came by the link sees the people on a canvas by name and face, each on one line.
- Your browser no longer remembers which of the two tabs at the right was open, only whether the column is folded.
- What you ask right beside a thing shows in Agent as soon as it is sent: your words, then the agent at work. When you
  are writing something in Agent, its conversation stays.
- The canvas zooms out to 2% on a computer. A page with twelve wide frames side by side is whole when it opens, and with
  Zoom to fit. Under 8%, a frame smaller than the line over it goes without that line.
- "Edit text", in the small bar above a text, edits that text at once, all of it selected.
- In Motion, every button at the head of the timeline stays whole when the two columns are open.
- The line beside what you picked has the lists of Agent: `/` for the skills and the actions, `@` for a frame or a page.
  What you name goes with the thing. The list opens away from it, and never lies on the line.
- That line takes pictures: paste one, drop it on the line, or choose it with "+". When a request fails they stay with
  your words, and trying again does not put them on the canvas twice.
- What you wrote there and did not send comes back after a reload too, on the same thing, with its hour: "Kept from
  14:02". Your browser keeps it for thirty days, for your account alone, and forgets it when you sign out. A picture does
  not come back after a reload.
- The "+" of the tab Agent and of that line opens one menu with all that goes with your words: attach images, point at a
  frame or a page, use a skill, compare models, connect an agent. The paper clip of Agent is gone on a computer.
- Past conversations are one press away: a clock at the top of Agent, before Runs, lists all that the canvas keeps, the
  last one first, with where the work stands. It is in "+" and in the list of `/` too, also from the line beside what you
  picked. If you can only comment or read, you have the clock as well. On a phone nothing changes.
- "Skills", beside the "+" of the line, opens the list of your skills. Each one says when to use it, and "New skill" makes
  one without leaving your words.
- Until you have opened that line once, picking something shows its key above the bar.
- Layers and the canvas agree. ⌫ in Layers deletes all that is picked, the row you click or touch stays where it is,
  and an arrow answers the first click after a drag. A double-click with nothing typed changes nothing. A screen
  reader hears what the checks found. The editor answers your keys at once while an agent draws a frame of a thousand
  elements with its layers open.
- Nothing covers that line any more: with a thing low on the page, the cards of the agents and the line of a tool
  leave it its place.
- A file that is not an image says so when you attach it to a request. It was left out without a word.
- The bar at the bottom of the editor holds the tools and nothing else, on a computer: Select, Hand, Mark, then Frame,
  Rectangle, Circle, Vector path, Text, then Prototype mode. If you can only comment it has the first three, and
  if you can only read, Select and Hand.
- Ask is the black button at the end of the bar, with its key on yellow. It is outlined while the agent waits for your
  yes in the tab Agent, so that one button at a time asks for a click.
- In a small window the tools scroll sideways, with a tool cut in half at the edge, and Ask stays in view. The tool you
  use comes into view when it changes.
- Talk and the "…" of the bar are gone on a computer. Dictation is the microphone in the field of Agent. The rest is in
  the main menu, in the "…" of the left column, in the menu of the zoom, and at the top right. On a phone nothing changes.
- A "…" beside the tabs of the left column has what is about the whole canvas: Memory, Usage, everything that happened,
  Connect an agent, the folder that is linked, and the link and the ID to copy, with the ID in full. If you can only
  comment or read, it has the conversation and the two copies, and with a link and no account the two copies.
- A microphone in the field of the tab Agent writes what you say after what is there, and you can type meanwhile. It
  is the same dictation as Talk: the two buttons light and stop together. It stops when you send, and as soon as the
  field is out of view. A screen reader hears when it starts and when it stops.
- Prototype mode and Motion are in the View menu and in the command palette, with a tick while they are on. The Zoom
  tool is in the menu of the zoom, with its key, Z.
- Version history says why it is off in the main menu too, also to somebody who uses the keyboard or a screen reader.
- Home, End, the arrows and the letters pressed in an open menu stay in the menu. They no longer pick another frame or
  another tool behind it.
- The comments, Memory and Usage open in the column at the right, in the place of its two tabs, each with a name and a
  cross. The cross gives the column back as it was. So does picking something, on the canvas or in Layers. Agent always
  opens on the conversation.
- The comments button at the top right closes the comments too, and is lit while they are open. A click on a comment
  goes to its place and keeps the list open.
- A reply you did not send, or a rule or a skill you were writing, is still there when you come back to it, as long as
  the canvas stays open.
- If you can only comment or read a canvas, the button at the top right folds your column and opens it again, and your
  browser remembers it. The column no longer closes at each visit. The suggestions of Memory are for editors only.
- Everything in the tab Agent fits its column, also at its narrowest: a plan, a question, a run, the menus, a very long
  word. Our words go on a second line instead of ending in "…", and the column never moves sideways. The same holds for
  what you see if you can only comment or read.
- In the tab Agent, a table in an answer is a real table and a block of code keeps its lines. When one is wider than
  the column it scrolls in its own box, with the arrows too.
- "Getting started" is at the top of Agent, until a conversation is open. It no longer floats over the canvas. A step that an agent does while you look at something else is ticked all the same.
- `/`, or Ask in the bar, opens one line right beside what you picked: a frame, several, an element, or the page when
  nothing is. A yellow tag says what will change. Type, press Enter, and the agent starts. The line never covers what
  it is about, and follows it when you pan or zoom.
- Each request from that line starts a conversation of its own. The canvas stays where it is, and you
  can ask for something else while the first is on its way.
- A request that could not be sent from that line says why, keeps your words and can be tried again, without ever being
  sent twice.
- ⌘/ still opens the tab Agent. `/` and ⌘/ now work on keyboards where `/` needs Shift, French ones among them.
- The column at the right of the editor has two tabs, Agent and Settings. The conversation with the agent is in the
  first one, and nothing covers the canvas any more. Runs and the activity open there too.
- A square on the tab Agent says where the agents stand while you do something else: yellow when a run waits for an
  answer, cyan while one works.
- What you picked stays picked while you read, type or send, and its settings wait in the other tab. Esc in the
  conversation gives the keyboard back to the canvas, and closes nothing.
- The keys you press in the conversation no longer move or delete what is picked on the canvas.
- If you can only comment or read a canvas, the comments, the runs and the conversation open in the same column, with
  a cross that closes it. It is closed the first time.
- `/` and ⌘/ now work for people who can only comment: they open the field that writes to the room.
- Adapt, on a block you just added, opens the plan that comes back.
- In the menus, the row of the left column is "Layers, assets".
- While a drawing tool is on, one line above the bar says how it works: its name, its key and one sentence. It
  replaces the hint at the top of the page. While you draw a path, Finish and Cancel are in it. A phone keeps its
  hint.
- What stands above the bar no longer covers itself: the hint of Mark, a review you have not sent, the cards of the
  agents. A notice in the corner goes up when it would lie on one of them.
- What you may do on a canvas you cannot edit is written at the foot of the left column. A guest has Sign up and
  Sign in there, or above the bar when the column is closed. If you can only comment, one line above the bar
  says so, until you close it.
- The column at the left of the editor has two tabs. Layers holds the pages, with a plus that adds one, then the
  layers, with their search, a new frame and collapse all. Assets holds the components, the tokens, and the
  libraries once you have one. Your browser opens the tab you used last. The menu that switched views stays on
  a phone.
- While a page of the list has the focus, ⌫, Delete and the arrows stay in the list: they no longer delete or
  move what is picked on the canvas.
- A guest is no longer offered the libraries, which only an account can open.
- The editor has one column at the left, from the top to the bottom of the window. At its head are the Diazo
  mark, the name of the canvas, its page and the button that closes the column. The layers are under it. It is
  open the first time, and your browser remembers when you close it (L, or the button).
- Who is here, the zoom, the comments, Play and Share are together at the top right, and never move. The faces
  that do not fit become a number, which opens the list of everybody: follow somebody there, or change your own
  name. The zoom has left the bottom right corner. The comments have a button with how many are open.
- The editor has one column at the right too, under the head, from the top to the bottom of the window. It shows the
  settings of the frame or the element you picked, how many frames when you picked several, and the page when you
  picked nothing: its name, how many frames it has and its background. It is open the first time. A button at the
  top right folds it, and your browser remembers it. Click the open page in Layers to let go of what is picked; a
  double click still renames it.
- One undo takes back a new background of the page, also right after a drag in the colour picker.
- A right click on the canvas no longer changes the settings beside it until its menu closes.
- The cards of the agents at work stay whole, with their button, while the settings are open.
- Esc in a field of the settings gives the old value back, then the keyboard to the canvas. What you picked stays
  picked until the next Esc. Esc in a menu closes
  that menu alone.
- What is on the page stays where it is when the column opens, closes or changes width, and when ⌘. hides the
  interface. Zoom to fit, links, pastes and new frames aim at the middle of the room that is left.
- The columns lie on the edges of the window by default. A browser that chose Floating in Settings,
  Appearance keeps it.
- Buttons, fields, menus and dialogs have their new shapes. A button has small corners in place of round ends,
  and there are two heights: a small one in the editor and in a list, a taller one on a page and in a dialog.
  A view has one black button at most. The others have a thin line, or nothing until you point at them. What
  deletes has red words.
- A form says in words, under the field, why a value is refused, and a screen reader reads it with the field.
- The names under the pointer and the notices at the bottom are white on black in both themes. Frames have
  square corners.
- On Windows and Linux, a shortcut cut the last line of the main menu. A menu now makes room for its shortcuts,
  and a label that is still too long goes on a second line.
- The status of a frame is a shape: a ring for Draft, a full disc for Changes requested, a half disc for Ready
  for review, a disc with a tick for Approved, a square for Implemented. It is at the right end of the line
  over the frame, at the end of its row in Layers and before its name in the settings. Point at it to read who
  set it, and when. A frame changed after its approval shows a clock and "Look again", in place of "Needs
  review".
- While an agent draws a frame, one cyan tag says who and how far, "Diazo, 3 of 5". On a frame that is small on
  the screen, the name is cut first, then each word over it becomes a small square with its words under the
  pointer. The status stays at every zoom.
- What the checks found on a frame is said in words, "2 design problems, 1 on a phone", with the scores under
  the pointer.
- A frame found in your GitHub code and not drawn yet has a dashed edge.
- You are yellow, an agent is cyan and another person is pink, everywhere: cursors, faces, comments, the
  activity, the timeline of a film, Home, Share and Settings. You stay yellow in your other browsers too.
  Another person's cursor is a pink arrow with their name, and an agent has the same one in cyan beside the
  frame it draws, in place of the jellyfish. An agent's face is a square with one letter, a person's is round.
- A frame that somebody else picked, or that an agent draws, has four squares in their colour, with their
  name. In Layers, a square at the end of the row says who is on it, with the name under the pointer.
- While you follow somebody, a border in their colour goes round the canvas. A tab at its top says who, with
  a Stop button. Esc stops too.
- What you pick has a thin line and four yellow squares, the same size at every zoom, in place of a blue ring
  and white grips. The line is black on a light background and white on a dark one, and so is what shows while
  you move, measure or draw. Under the pointer, an element has a line and its name in Layers, and nothing
  tints it any more. On the rulers, the stretch of what you picked is yellow.
- A hidden frame that you pick in Layers says that it is hidden, in its place on the canvas, with a button to
  show it.
- The type is new. Text is 13px, with 12px for a second line, 16px for the title of a dialog and 32px
  for the title of a page, and nothing is bolder than medium. The smallest words, at 11px, are gone.
  Figures, sizes, times and shortcuts are in the same face as the rest. A new one, Share Tech Mono, is
  for code, secret keys and the tags on a colour, such as a name beside a cursor or a distance.
- In Share on a phone, the field shows all of its hint, and "(you)" stays whole beside a long name. On
  Home the top line has room for its words, with the logo alone at its head. In Ask, "new" goes under
  the name of a frame, where it was cut to a letter.
- The app has its new colours: white, grey and black, with a dark theme to match. The main button is
  black, and white in the dark theme. Buttons, links, tabs, ticks and focus rings are no longer blue.
  A colour now means that somebody is there: yellow for you and for what waits for your answer, cyan
  for an agent. Red is only for what failed or will be deleted. Code is on light grey in the light
  theme, no longer in a dark box. The points of a path and the links of a prototype keep their blue for now.
- Diazo opens in light. If you had chosen a theme, it stays, and System still follows your computer.
- The counts of a review beside a frame's name are white figures on the colour of their mark.
- First step of the new interface: every bar, panel, menu, dialog and button is opaque. Nothing shows
  through or blurs what is behind it, and the gradients, the glows and the dots behind a canvas are
  gone. A thin line draws each edge, with a soft shadow under what floats. A frame has a line alone,
  and lifts while you drag it. Colours and places have not changed.
- Ask is rebuilt as one conversation with one field, in place of the Chat and Agents tabs. The same
  field asks a question, asks for a change, answers the agent and changes its plan. What you select
  on the canvas attaches itself, "@" points at a frame or a page, "/" names a skill or runs an
  action, and images come by the paperclip, a paste or a drop. A send that fails keeps what you
  wrote and attached.
- In that conversation, everyone on the canvas follows the agent live: where it stands and for how
  long, its steps, its words as they come. You answer its question, approve or change its plan, and
  keep or revert its frames in the same place. Stop and Retry are on its line.
- The agent remembers a long conversation. Past 200 lines on a canvas, or 100 after a restart, it
  answered without knowing what was said before, and a reply to its question started another request.
- The canvas stays in view behind Ask, and new frames land beside it. New thread starts another
  conversation, with the recent ones listed under it. The runs, the agents' activity, Memory, the
  usage and the comments open in the same sheet, from "…".
- Runs, a word at the head of Ask, lists the work of every agent on the canvas, the Diazo Agent,
  Claude Code or Codex: what needs you on top, then what is being worked on, then the rest by day.
  Filter it by state or by agent, and scroll back as far as you like. A dot beside the word says that
  one waits for you. People who can only view the canvas can read it too, without the costs.
- Open a run to see what it did, line by line and live: the model, the time, the tokens, the cost (for
  people who can edit) and the effort, and a way to each frame. Answer it, keep or revert its frames,
  stop it, cancel it or retry it there. A card still in the queue can be left for an agent you connect
  yourself, any or one by name.
- The cards above the bar follow the same runs, one card for each, whichever agent works it. What
  waits for you comes first: a question, a plan, frames to review, a failure and why. Those stay until
  you deal with them or put them away. A finished or a stopped one leaves by itself after a few
  seconds, and "n more" opens Runs. The cards wait while your pointer is on them.
- Ask, Layers, the cards and the other panels that open over the canvas now ease into place, as their
  design had it. They used to appear at once.
- The model menu shows the models each connection has today, by name and version. They are asked of
  your provider with your own key, or of Claude Code, Devin or Grok on your computer, so a new model
  is there the day it comes out and one your account does not have is not offered. Nothing is called
  "Latest Opus" any more. When a list cannot be read, the menu says why instead of showing an old
  one. Seeing Claude's models by version needs the next desktop app. OpenRouter, DeepSeek and Kimi
  still show a list written with each release.
- In that menu every provider has its logo and its own name: Claude, Devin, ChatGPT. "Claude Plan" is
  now Claude and "Devin (desktop)" is Devin, in Settings and on a run as well.
- A new connection starts on the newest model of its kind that your account has. What you picked or
  starred before keeps working, under its real name.
- One control now picks the model and its effort, in Ask and on Home. Its menu opens on the models you
  starred, then on each connection you have. A connection leads with its newest models and says what
  each is for; the older ones are under "More models", or a search away. Your favourites and your last
  choice follow you to any browser you sign in from.
- The effort is one slider, with only the levels the model has, and what it shows is what is sent.
  Compare two models is in the same menu, and a duel has one effort for all its models.
- Devin on your computer now lists a model once for each speed it is sold at, and no longer once for
  each effort.
- Fix the note that asks a guest to sign in or sign up: it was hidden behind the bar. On a phone, an
  empty pill no longer sits in the corner.
- The app now looks like its approved design, in dark and in light. What is active or raised is
  lighter than its panel, not darker. A white frame behind a panel no longer leaves a grey stain
  on it. Icons are a little bolder, with the design's own drawings. Buttons are round-ended, and
  fields, menus, switches, tags, key caps, faces and review marks follow the design too.
- In the editor, the agent's cards show its jellyfish, and fold into one line while the
  properties are open: "Diazo is drafting Pricing", and how many more. The page switcher's menu
  ends with "Add page".
- On Home, the menu under the prompt opens on "/" or the down arrow, no longer on its own, and
  your drafts are in the "+" menu. The jellyfish no longer leave the water empty after a while.
- A frame on the canvas has a thin edge, so a white frame stands out in light.
- The Diazo Agent shows its jellyfish among the people on the canvas while it works.
- Small texts that were too pale in light are darker: units, status tags, counts, error messages.
- Each frame tells what the agent is doing with it, next to its name: "drafting · 3/5" while it is
  drawn, "waiting for your answer" when a question is about it, then "changed by Diazo" or
  "new, by Diazo" until you keep or revert it. Everyone signed in on the canvas sees it live. Zoomed
  out, the first word stays.
- Fix a run that stayed "working" on the canvas after it had ended, when its page was slow to read it.
- The first time you open a large canvas, the pictures of its simple frames arrive sooner. A frame with
  a script, an animation or a linked SVG or GIF takes as long as before.
- Review notes no longer cover the design: in review mode each one sits in the margin beside its
  frame, level with its mark, and the frame's name is followed by its counts (1 fix, 1 keep, 1 idea).
  A selected frame shows its name alone: status, lint and accessibility are in the Inspector.
- Outside review mode, the canvas shows your designs without the strokes and numbers of a review.
  They come back with the Mark tool, or one at a time from the Comments panel.
- The Layers panel and the frame's Inspector are laid out again, shorter and quieter. The word at
  the head of Layers opens its menu (Components, Variables, Libraries, New frame, Collapse all),
  the pages open from its foot, and "/" searches it. The Inspector sets a frame to a desktop,
  tablet or phone width in one click, shows the design's fill and padding, and keeps exports,
  History, Rotate and Delete behind "…".
- Every right-click menu reads the same way: one width, an icon before each command, the commands
  of a frame and of an element in the same order. A command that cannot run says why when you point
  at it, "Unlock it first" for instance.
- The remaining panels follow the design too: Components, the library panel, its inbox, its rules
  and its items, the search results, Account, sign-in, agent keys and Memory. When something does
  not load or save, the panel now says so, often with "Try again"; it used to look empty, or to say
  nothing. Long names no longer run out of their panel.
- So do the dialogs: tokens, skills, connected agents, deleting your account, and the four of a
  library (add to it, turn a canvas into one, organise it with AI, start a new one). Every error has
  the same look, and says what happened or what is expected instead of a raw answer or "Invalid".
- On a phone: a message shows over an open panel instead of under it, the open tab of Settings is
  in view, token fields have room, and the categories of a library no longer run off the screen.
- Fix "Organise with AI", whose Unclassified tab could open empty.
- Pages can be filtered and renamed on a phone: what you typed went to the canvas tools. On a
  computer, Rename in a page's menu now opens the name ready to type.
- The name of a hidden layer stays readable.
- Fix the getting-started card, which could cover the pages of the Layers panel, and the bar in a
  narrow window. It now waits while Layers is open.
- For people who host Diazo: the agent can run outside the web server. With Postgres,
  `DOOP_AGENT_RUNNER=separate` and one or more `bun run worker` beside the server, a restart or an
  update no longer cuts a card or an ask in progress, and long work no longer shares a process with
  the people on the canvas. A comment it was working on still fails, with a Retry. Without them nothing
  changes. How to run it: [docs/runs.md](docs/runs.md#modes).
- A card or an ask cut off by a restart just after its last frame was drawn now goes to your review.
  The agent used to be told to draw it again, or the card came back with a question.
- A comment to the agent whose work runs past its time limit now says so and offers Retry. It used to
  stay "at work" until the server restarted.
- Ask can draw. A clear change, or one or two frames, starts at once from the chat, in the same
  request, and waits for your Keep or Revert. A question still gets words only, and larger work
  still gets a plan to approve first. Only people who can edit the canvas can have something drawn.
- The agent now waits for you instead of guessing or giving up. When a card or an Ask request
  needs a decision, it asks, often with a few answers to pick from, and goes on with the same
  request once you answer, in its thread or with one press. A card that is too vague gets a
  question, no longer an error. A proposed plan waits the same way: Go design, Cancel, or say
  what to change.
- You decide what stays. When the agent has changed frames, the request waits for your review:
  Keep or Revert each frame, or all of them. Revert puts a frame back as it was before, or
  removes a new one, asks first if someone edited it since, and can be undone from the version
  history. It works for cards finished by the agents you connect yourself too, and for what a
  stopped or failed request left behind.
- Fix a page that draws its background or a chart by script, in a canvas: any change to the frame,
  and its undo, left a few giant blurred shapes until a reload. Changing a text or a style elsewhere
  in the page now leaves the drawing as it was. A change to the script draws it anew, also when it
  starts with a `const` or when another script reads its values, and a script that is removed draws
  nothing more, even if it was still waiting, or a function that it called was, also when a button
  could call that function again. When a card with a chart is changed, removed, added or moved, the
  others keep their own chart, also when their scripts use the same names.
- Fix a script that ran twice while an agent wrote a page piece by piece: a menu heard each click
  twice, and a chart came out at twice its size.
- Fix a request that ended as failed, "with unresolved lint errors", although its page was drawn.
  The contrast check took every dark ground for white, so light text on a dark button or page
  counted as unreadable. It now measures the ground the text is on, and each frame is checked again
  the next time you open it. What a check still says no longer fails a request: you decide.
- Fix the list of your other canvases' components, which the agent and the Components panel could
  not read while one of those canvases had not been opened since a restart.
- Fix an Ask request that was still in the queue when the server restarted: it was never picked
  up again.
- Effort now does what it says on every model you connect: Low, Medium, High and Max
  reach each provider in its own terms, Max is the most a model offers, and a request
  with no choice runs at Medium. Before, a choice made for a request was ignored on an API
  key other than OpenAI's. Each run records the effort its model really used, or none for a
  model that has no such setting. Both sides of a model duel run at the same effort, so the
  same model can no longer be picked twice.
- What a run cost is shown to people who can edit the canvas, no longer to everyone who can
  view it.
- The `diazo` command reads an id that starts with "-" (about one in 64) as an id: `diazo link`,
  `pull`, `open` and `--canvas`/`--frame` no longer fail on it with an unknown option.
- Agent work survives a restart: a card or an Ask request the agent was working on when the
  server stopped is picked up again, and the agent is told what the first try already did.
  After two such tries it stops with a clear reason. A card an outside agent claimed stays
  claimed across a restart. A run now stops after 20 minutes, and the server runs at most two
  at once by default (instance admins: `DOOP_RUNNER_CONCURRENCY`, `DOOP_RUN_TIMEOUT_MS`).
- Restyle Diazo with Abyss: a deep-water dark theme by default (light stays
  one click away in Settings, Appearance), Geist and Geist Mono self-hosted,
  softer radii, glass surfaces and the slow Abyss easing. The agent's colour
  is now a cyan "life"; blue stays the action colour.
- Sign in and Home on Abyss: one glass card over the jellyfish for every
  signed-out screen; on Home the composer is the hero, with a suggestion you
  take with Tab and the commands under it, then your recent canvases (All,
  Owned by me, Shared with me). The sidebar is now a slim icon rail;
  workspaces are in the switcher at the top of Home, Integrations and your
  agents in the account menu.
- Rework the editor around the canvas: one quiet top line, one glass bar at the
  bottom (Talk, Ask, the tools and "…"), Layers on demand (L), the Inspector only
  with a selection, the agent's tasks as cards above the bar and the chat as an
  Ask sheet rising from it. Talk dictates into Ask where the browser supports
  speech recognition. Review mode turns the bar into Fix / Keep / Idea.
- Settings, Workspace, Libraries, Automations, Integrations, Community and
  Admin on Abyss: the slim rail, a quiet title with the page's one action,
  panes as quiet tabs, sections without boxes and lists as calm rows. A
  canvas, library, automation or workspace that is not there, or a canvas you
  may not open, now says so on one calm page with the way back (a canvas you
  may not open used to send you to Home without a word).
- Give every dialog the same calm glass look: Share is rebuilt (invite, people,
  link access and workspace on one card), actions sit on the right with one blue
  button at most, and the command palette shows shortcuts as key caps. Arrows
  are gone from buttons and labels. Home's composer gets a mic to dictate a
  brief where the browser supports speech recognition.
- Tighten the editor chrome: the top line is two glass islands, so the canvas
  name and the page no longer sit on a frame; the bar is 44px with 13px labels;
  task cards, menus, frame names and the zoom are smaller; every entry of "…"
  has its glyph and key cap. In Ask, recent tasks are one calm row each, the
  effort menu is one line per level and the composers send with a Send button.
- Follow the agent while it works: a request in Ask and a task card now show
  its steps, the frames it touches and its answer as it streams, with Stop on
  the run itself. Every request is kept as a run (queued, working, waiting on
  you, done, failed or stopped) with its model, effort, tokens and cost, and a
  run cut off by a server restart now says so.
- Agents you connect yourself (Claude Code, Codex, Cursor…) now show up as
  runs too: their status lines become steps you can follow and stop, with the
  frames they touch. With edit access they can take a card waiting on the
  board, work it and finish it, and the card shows which agent has it. Stop
  keeps what they already made; an agent silent for ten minutes hands its card
  back to the queue.
- No glyph carries an arrow any more. Export and download show a disk, upload an
  image or a file with a plus, reply a speech bubble, retry and reload an open
  ring, sign out an open door, and restarting a prototype goes back to the start.
- Add the partial speech job backend: estimates, persisted transcripts, voice-over
  audio clips, secure desktop relay, and matching canvas tools. Local engine
  installers and the speech sidecar remain pending.
- Extend the Motion Studio backend through phases 2 to 5: transitions, camera
  presets, text animators and 3D clips on the composition contract; GIF and
  PNG-sequence renders; media rows with transcripts and ducking; video
  generation on OpenRouter and Gemini keys; the speech engine catalog with
  desktop installs; the Blender op relay behind grants; server-side renders
  (webm/pngseq, 60 s, 1080p, 30 fps, one per account); Lottie and HyperFrames
  interchange; and the motion duel.
- Internal: the 68 canvas tools that agents over MCP and the Diazo Agent both use are defined once
  (`server/tools/`, see docs/tools.md); the Diazo Agent's calls to them are checked like MCP's.


### Added

- Frame statuses: each workspace lists its own (Draft, Changes requested, Ready for review, Approved and Implemented by default), shown above every frame and picked in the Inspector. Sending a review moves frames with a red mark to Changes requested; resolving their last mark moves them to Ready for review. Only a person approves.
- `diazo wait` blocks until a review is sent or a comment for an agent arrives on the linked canvas, then prints its id and a one-line summary (`--json` for the whole payload, `--timeout` to give up).
- Frame checks report layout problems at the frame's own size: content past its edge, text cut off, and text or controls overlapping.
- Agents read frame statuses in `get_canvas`, `get_frame` and `get_review`, and set one with `set_frame_approval` when a person asks.
- Agents adding to a canvas reuse its look: `get_canvas` and the Diazo Agent's kickoff list the colours, fonts and repeated blocks the frames already share (`existingStyle`), and every whole-frame write answers with the blocks and colours to turn into components and tokens.
- The agent guide sets up the system first: tokens, then components (from the design libraries first, then `create_components`, up to 12 in one call), then screens composed from them.
- Agents can add webhooks to one canvas when you ask (`create_webhook`, `list_webhooks`, `test_webhook`, `delete_webhook`); you get an email for each, and Settings → Webhooks marks them. Two new events: `frame.updated` (once edits settle) and `review.sent`.
- Export one layer as PNG, JPG or SVG from the Design panel's Export section, or with `export_layer` (MCP and the Diazo Agent).
- Set as thumbnail: pick the frame Home previews a canvas by (frame menu, or `set_canvas_thumbnail`).
- Follow an agent: click its face to follow it to the frame it works on; the follow waits through its idle spells.
- Agents rename a canvas with `update_canvas` and copy one with `duplicate_canvas`.
- Hold ⌥ with something selected to see its distances to the frame or element under the pointer.
- ⌥-drag a frame, shape or layer to drag a live copy and leave the original in place; one undo removes the copy. Hold Ctrl mid-drag to skip snapping.
- Resize a pasted image in proportion; hold ⌃ on a Mac to squish it, ⌘ (Ctrl elsewhere) to crop it. ⌥ on a grip resizes any frame from its centre.
- The Text tool edits the text you click on; a click on empty space still starts a new text.
- Type @ in a comment, a reply or a Review Ink note to mention someone the canvas is shared with; they get an email. Copy a link to a comment from its pin, its thread or the Comments panel.
- Number fields in the inspector double as sliders, and their icon scrubs the value.
- Review Ink: draw on frames with the Mark tool (key M) in red (fix), green (keep) or blue (idea), add a note to each numbered mark, check the list in the review panel and send the review to your agents in one go. Agents read it with `get_review`: each mark, the elements under it and pictures of the ink.
- Design libraries: turn a canvas into a library with rules, then browse it in a gallery (`/libraries`, `/l/<id>`), search it from ⌘F and the Layers panel's Library tab, and insert an item into a frame as a linked block that offers updates.
- Library imports with a dry run, a lint gate and token mapping, an inbox for review, public libraries on the Community page, and item thumbnails rendered in the background.
- Organise with AI: one proposed category tree for several source canvases, reviewed and then applied to a new library canvas. "Start empty" makes a library from scratch.
- AI descriptions and tags for thin library items, off until a library manager turns them on.
- Duplicate checks: a library says when it already has an item, by page URL, content or similarity.
- ⌘F as a palette across every page of a canvas, a library or everything you can open, with a live preview that plays its animations and hover states.
- Model duel: one brief to two or three models, each in its own slot with its own reasoning effort, compared on a card with render, cost, time and lint score; the pick is kept as a canvas decision.
- Frame lint (anti-slop rules) and frame checks (overflow, clipping, tap targets, contrast, focus) in the Inspector's Quality section, with the `lint_frame` and `check_frame` tools for agents.
- Run history: every agent run is recorded with its model, tokens and cost (Usage panel, `get_usage`), its timeline of frame changes, and a one-step rollback of the whole run.
- Canvas chat: a thread list, a composer with a model picker, plan cards and "Go design".
- Canvas skills: named know-how per canvas, loaded by agents when the task matches, and picked from the composer's `/` menu.
- Link a canvas to a local project through the desktop app: agents read and search the repository, frames map to code files, design tokens sync both ways as a reviewed patch, and a frame exports as a React or Astro component.
- Live frames: a frame that shows a local app running on this Mac, in the desktop app.
- Drift review: compare a frame with a live URL, from the canvas or from CI.
- Settings → Agent keys → Connected agents: the agents you approved in the browser, with when each connected and was last used, and a Disconnect that signs one out at once.
- Built page and preview-deploy webhooks.
- Ready for dev → a Stip change pack, from the Inspector or `create_handoff`.
- The `diazo` command line (`doop` kept as an alias): link a folder to a canvas, find, pull and push frames, and install the MCP server in Claude Code, Codex or Devin.
- Devin and Grok as local agents on the desktop app, over ACP, next to the Claude Plan.
- Every pinned Claude model in the model menus, OpenAI models named one way, and each provider's live catalog.
- `upload_font` for agents, and `upload_asset`'s `place` to drop an uploaded image on the canvas.
- OpenCode in Connect AI.
- Cut with ⌘X and from the frame and layer menus.
- Build identity at `/api/version` and in Settings → About, and an "Update available" card for admins when a newer image of `main` is built.
- One-command install on a Mac: the local server in Apple's `container`, and the desktop app through a curl script.
- The installers detect the system: the desktop app installs on Linux (.deb, .rpm or AppImage) and Windows (a PowerShell script), and the all-in-one install offers a local server (Docker or Podman on Linux, with a systemd user unit) or a remote one (`--remote <url>`, checked like the app's own server choice).

### Changed

- **Breaking:** the product is now Diazo and its agent the Diazo Agent (`@diazo`), with its own marks. Internal identifiers keep the doop name, so data, keys and integrations carry over.
- The repository, the container image and the update check point at `BRYANN2K/diazo`. The desktop app is `dev.bryann2k.diazo` and updates from the fork's own feed and signing key.
- A canvas opens on one page and loads the other pages' HTML on demand; only the frames in view are live; room messages and API responses are compressed.
- The find bar is a palette with sections and a preview pane.
- The chat opens with canvas suggestions, a turn layout, a jump to the latest message and a calmer composer.
- Server renders go through one bounded gate, recover from a wedged Chromium, and can run in a remote Chrome over CDP.
- Work merges through `dev` and `staging` before `main`; CI runs on all three.
- The model picker splits into two pills: the model opens a short searchable menu grouped by
  connection (recommended entries up front, the rest under "Older"), and the reasoning effort
  gets its own radio popover with a dial glyph on the pill. Duel slots split the same way.
- Hashed app files (scripts, styles, fonts) are cached by the browser for a year; `index.html` is still checked on every load.
- Auth rate limits can read the client IP from a header your proxy sets (`AUTH_IP_HEADERS`, or `AUTH_TRUSTED_PROXIES`), so visitors behind a multi-hop proxy no longer share one limit. Unset, nothing changes.

### Fixed

- Animate storyboard animates the shots, not just the camera: it reads each frame's shot notes (mouvement / transition / son / voix off / notes, FR and EN) and animatable elements — stamping `data-doop-id`s the way comments do — and `set_composition` reports the noted shots still without an element track until the film is done.
- Uploaded assets survive a container restart on the k3s deploy (persistent volume for `/app/data`).
- A delivered card run is recorded as done, not stopped.
- Duel entries are labelled by model name, not by raw id, and no duel card shows when a list answer is not a list.
- Synced stylesheets resolve their `url()`s against the sheet, so synced fonts load.
- A culled frame shows its preview render instead of a blank box.
- A zoomed-out canvas shows frame designs instead of white boxes, with stored pictures sized to the zoom and a neutral placeholder while they load. Unchanged pictures survive restarts and moves; edits replace them without caching an older design as current. Busy renderers and network interruptions retry, off-screen pictures can leave the memory cache, and a frame going live fades its picture away.
- Presence: no ghost presences on overlapping joins, and a leave is broadcast when a connection switches canvas.
- `edit_frame_html` inserts its replacement text literally.
- Settings → Diazo Agent: Connect on a Devin or Grok desktop agent did nothing — the shell refused the agent commands, and the row hid the error. Connect now shows progress and any error under the row.
- An unsent Agents-tab composer draft survives a reload or an app relaunch: the text is parked per account and canvas in the browser, removed on sign-out, and pruned past 30 days or 50 canvases.
- Connecting an agent after signing in with email and password now reaches the consent page instead of stopping on the sign-in form.
- The Diazo Agent's calls to the component and design-library tools are checked against the same parameters as over MCP: a wrong type, a missing parameter or a value past its limit is refused with what is wrong.

### Security

- An agent connecting over OAuth always shows the consent page the first time, even when it does not ask for it, and a code waiting for approval cannot be traded for a token. Before, anyone could register an agent and get a token to a signed-in person's account from one link. An agent already connected keeps working; one that never went through the consent page shows it once, the next time it signs in through the browser.
- A refresh token stops working a minute after an agent trades it for a new one, so a copied token file no longer stays valid for 30 days.
- A GitHub repository's branch and folder names are escaped in a synced frame's base address, so a quote in them cannot inject markup.
- The desktop app no longer gives doop.design (upstream's hosted service, which this fork does not control) access to the app's native features. Only the server the app opens gets them. With nothing chosen the app now opens the Diazo server on this computer (`http://127.0.0.1:4400`) and offers to choose another when it does not answer. Needs a desktop release.

[Unreleased]: https://github.com/BRYANN2K/diazo/compare/v0.14.0...main
