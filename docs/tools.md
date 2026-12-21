# Agent tools

How a canvas tool is defined once for the agents that connect over MCP and for the built-in agent
(the resident). Read by contributors adding or changing an agent tool.
Status: current (Ask v2, phase 3a: one tool registry), updated 2026-12-21

## The registry

- `server/tools/` holds every canvas tool both callers have, one file per domain: `frames.ts`,
  `canvas.ts`, `comments.ts`, `guidance.ts`, `tokens.ts`, `media.ts`, `motion.ts`.
  `registry.ts` lists them in `SHARED_TOOLS`.
- A tool is one `defineTool({ … })`: `name`, `title`, one `description`, a zod `input`,
  `annotations`, `access` (`view`, `comment` or `edit`) and `handler(ctx, input)`.
- `server/mcp.ts` registers it with `shared('<name>')`, in the place that sets its order in
  `tools/list`. `server/resident.ts` offers it with `residentTool('<name>')`: the schema each model
  provider gets is generated from the same zod, without `$ref`, minus `canvas_id` and `agent_name`,
  which the run fills in.
- A resident call is checked against that zod before the handler runs, as MCP's SDK checks an MCP
  call. A malformed one is refused with what is wrong: `Invalid arguments for <tool>: …`.

## The context a handler gets

- `ctx.canvas(id)` and `ctx.frame(id)` return the canvas or frame, or the refusal. Over MCP they
  check the connection's role on the canvas against the tool's `access`; in a run they only accept
  the run's canvas. Call one before anything else.
- `ctx.actor(agent_name)`: who acts. `ctx.arrive`: presence over MCP. `ctx.allow(bucket, key)`:
  MCP's per-minute caps (search, generate, import).
- `ctx.notes`: what MCP adds to a reply (waiting human feedback, the status and style-guide
  nudges, a preview card). They do nothing in a run, which gets its feedback in its request.
- `ctx.run`: a resident run's bookkeeping (frames it changed, lint verdicts, delivered work,
  images spent). Absent over MCP.
- Replies: `textReply`, `prettyJson` (indented, as MCP prints data), `compactJson` (one line, as the
  resident reads it), image blocks as `{ type: 'image', data, mimeType }`. A refusal is
  `failure(message)`: MCP shows `Error: <message>`, the resident gets it as its tool error.

## Add a tool

1. Write it in the domain file with `defineTool`. Write the one description for both callers.
2. Check access first: `const canvas = ctx.canvas(canvas_id); if (isFailure(canvas)) return canvas`.
3. A rule only the resident follows goes in `residentNote` (appended to what it reads) or in its
   system prompt. Where a run must answer differently, branch on `ctx.run` and say why.
4. Add it to the domain's list, then `shared('<name>')` in `server/mcp.ts` and
   `residentTool('<name>')` in the resident's `TOOLS`. An MCP-only tool is listed with its reason in
   `tests/agentToolParity.test.ts` instead: a tool in neither place fails that test.
5. Run `bunx vitest run tests/agentToolParity.test.ts tests/toolProviderSchemas.test.ts
tests/toolRegistryAccess.test.ts`.

## Where the callers differ

- `residentOmits` and `residentInput`: parameters a run already knows, and the few a run names its
  own way. Today: `edit_frame_html` takes `find` / `replace`, `set_prototype_start` takes `page_id`,
  `create_frame` asks for `width` and `height`, `find_in_canvas` searches the run's canvas by
  default, `import_webpage` adds `as_reference`, `reply_to_comment` adds `awaiting_answer`.
- `RESIDENT_TOOL_ALIASES` (`registry.ts`): MCP tools the resident has under another name, so a
  shared description reads `screenshot_frame` where MCP's says `get_frame_screenshot`.
- `OUTSIDE_TOOLS` (`server/resident.ts`): MCP tools a shared description names that a run does not
  have; its prompt says what stands in for them.

## Not in the registry yet

- The speech, Blender, component and design-library tools: each is shared through its own module.
- The tools the resident does with a different shape (`get_frame`, `get_frame_screenshot`,
  `get_component_preview`, `append_frame_html`), the resident-only tools, and the MCP-only ones. All
  are listed in `tests/agentToolParity.test.ts`. The two that ask the person, `ask_in_chat` (the
  chat turn of an ask) and `ask_question` (a card, or an ask that draws), share one input:
  `question`, `options`, `suggested`, `why` ([runs.md](runs.md#questions-and-plans)).
- Three that only a run has: `start_design` ends the chat turn of an ask and has it drawn
  ([runs.md](runs.md#an-ask-that-draws)); `set_steps` and `start_step` say where the work stands
  ([runs.md](runs.md#steps)). An outside agent narrates with `set_status` instead.
