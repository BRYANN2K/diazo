# The `diazo` CLI

Work with a Diazo canvas from a project folder. The code lives in [`cli/`](../cli).

Inside this repo, `bun run diazo <command>` (or `bun run doop`, kept as an alias) runs
`cli/bin/doop.ts`. For a `diazo` command anywhere, link the bin onto your PATH
(`ln -s "$PWD/cli/bin/doop.ts" ~/.local/bin/diazo`). Do not use `bunx doop`: it fetches an
unrelated npm package of the same name. A new link writes `.diazo.json`; a folder that already has
`.doop.json` keeps it, and both are read (`.diazo.json` first). The examples below say `doop`;
`diazo` takes the same commands. The CLI talks to the MCP endpoint (`POST /mcp`, one stateless `tools/call`
per request), because agent keys authenticate MCP, not the cookie-based REST API.

```bash
# once, outside every repo: ~/.config/doop/config.json holds
#   {"url": "https://<your-diazo-host>", "agentKey": "dpk_…"}   (key from Settings → Agent keys)
chmod 600 ~/.config/doop/config.json   # a key in a file others can read is refused

doop link <canvas-id-or-link>   # writes .doop.json in this folder
doop open [frame]               # the canvas (or one frame) in the browser
doop find "OTP"                 # find_in_canvas on the linked canvas; --all for every canvas
doop pull <frame> -o home.html  # the frame's HTML, its version recorded in .doop.json
doop push home.html             # shows +/- lines, asks, then set_frame_html
doop wait                       # blocks until a person asks an agent for something
doop wait --agent "Claude Code" # the same, for what is asked of that agent alone
doop mcp install                # claude, codex, devin; or name some; --dry-run
doop config                     # where the URL and key come from (the key is never printed)
```

- The URL comes from `--url`, then `DOOP_URL`, then the `url` in `.doop.json`, then the config
  file. There is no default host. The key comes from `DOOP_AGENT_KEY`, then the config file
  (`$XDG_CONFIG_HOME/doop/config.json` when set).
- `push` refuses when the frame changed on the canvas since the pull (`--force` replaces it
  anyway). The design it replaces stays in the frame's version history, and an approval is
  withdrawn, as with any HTML edit. With no terminal to answer, it needs `--yes`.
- `wait` polls the linked canvas (`get_review` and `get_comments`, every `--interval` seconds,
  3 by default) until a person leaves a comment that names an agent's role, drawn or by a click. A
  drawing that names none wakes nothing, nor does a comment whose words are not finished. It wakes at once too when a
  person asks an outside agent to do some comments, with the button or by its name in a comment or an answer, and that is
  a `review` in what it prints. It prints one
  line, such as `review ask_hirrssVDWw from Ann for Claude Code: 2 marks on “Home”, “Pricing”`,
  and exits 0; `--json` prints `{ type, summary, review | comments }` instead. It records what
  it has seen as `seenAt` in the project file, so the next `wait` only wakes on something newer.
  `--timeout <s>` (default 1800) ends a quiet wait with exit code 3 and a message on stderr. A
  restarting server is waited out; a refused key stops it with exit code 1. The review loop it
  starts: `wait`, then `get_review` with `claim: true` and what the person named, fix, `check_frame`,
  `resolve_comment`.
- Without `--agent`, `wait` wakes for what is asked of any outside agent, and of the newest one when two are asked
  between two looks. A version from before `--agent` does the same and does not print whose it is: `review.agent` of
  `--json` says it. What is asked of Diazo never wakes it.
- `wait --agent <name>` wakes only for what a person asked that agent to do. Capitals do not count. It reports the oldest
  first, one at a time, also what waited before it started, and keeps its own mark for each name (`seenAtFor` in the
  project file). The names are compared on this computer: the one you give is never sent. A server from before asks says
  no names, so it never wakes there.
- Exit codes: 0 done, 1 failed, 2 bad usage, 3 `wait` timed out.
- `mcp install` writes the `/mcp` URL only, as `claude mcp add`, `codex mcp add` and
  `devin mcp add` do: `~/.claude.json` (user scope), `~/.codex/config.toml` (`$CODEX_HOME`) and
  `~/.config/devin/mcp_config.json`. It shows each diff, asks, and backs the file up
  (`<file>.bak-doop-<time>`) before writing. Each client then signs in over OAuth on its own
  (`/mcp` in Claude Code, `codex mcp login doop`, `devin mcp login doop`). A Codex config with a
  different `doop` entry is refused, as in the desktop app's **Add to Codex**.
