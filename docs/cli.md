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
doop wait                       # blocks until a review is sent or a comment for an agent arrives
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
  drawing that names none wakes nothing, nor does a comment whose words are not finished. It wakes for a review too, which nothing sends today, and prints one
  line, such as `review hirrssVDWw from Bryan: 2 marks (1 fix, 1 keep) on “Home”, “Pricing”`,
  and exits 0; `--json` prints `{ type, summary, review | comments }` instead. It records what
  it has seen as `seenAt` in the project file, so the next `wait` only wakes on something newer.
  `--timeout <s>` (default 1800) ends a quiet wait with exit code 3 and a message on stderr. A
  restarting server is waited out; a refused key stops it with exit code 1. The review loop it
  starts: `wait`, then `get_review` with `claim: true` and what the person named, fix, `check_frame`,
  `resolve_comment`.
- Exit codes: 0 done, 1 failed, 2 bad usage, 3 `wait` timed out.
- `mcp install` writes the `/mcp` URL only, as `claude mcp add`, `codex mcp add` and
  `devin mcp add` do: `~/.claude.json` (user scope), `~/.codex/config.toml` (`$CODEX_HOME`) and
  `~/.config/devin/mcp_config.json`. It shows each diff, asks, and backs the file up
  (`<file>.bak-doop-<time>`) before writing. Each client then signs in over OAuth on its own
  (`/mcp` in Claude Code, `codex mcp login doop`, `devin mcp login doop`). A Codex config with a
  different `doop` entry is refused, as in the desktop app's **Add to Codex**.
