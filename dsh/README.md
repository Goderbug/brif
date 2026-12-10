# brif for DeepSeek Harness

One install gives you both halves of brif inside [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness):

- **20 `mcp__brif__*` tools** — the append-only decision log, connected through `@deepseek-ai/dsh-mcp-client`.
- **A native right-sidebar pane** — the decision stream rendered in DSH's own surface, not an embedded web page.

## Install

1. Download `brif-dsh-0.2.0.tgz` from the [`dsh-v0.2.0` release](https://github.com/Goderbug/brif/releases) and unpack it.
2. In DSH: **Plugins → Add plugin**, then choose the unpacked `dsh` directory.
3. Open the right sidebar → guide → **brif**.

That is the whole setup. The bundle inserts the MCP connection itself, so you do not configure a server separately.

The first launch runs `npx -y brif-mcp@0.2.0`, which downloads the server once; later launches use the npm cache.

## What the pane does

| Region | Behaviour |
| --- | --- |
| Header | Title opens a menu to switch brief, create one, or rename inline. Pending pill filters to assumptions. **Rules** toggles the rules library. |
| Filter | All / Active, with `+n ?n ×n` counts beside it. |
| Stream | Confirmed rows, amber assumption cards with **Confirm** / **Drop**, struck-through dropped items with their shift and reason. |
| Rules callout | Per-rule **Override** (a reason is required, exactly as in brif) and **Restore**. |
| Rules library | Every rule with rationale and status, **Pause** / **Enable**, **Delete** with a confirm step, and a form to add a rule. |
| Footer | Attach state, `.md` export, Attach/Detach. `EN` / `中文` switch persists. |

## The protocol skill ships with the bundle

brif is two halves: the tools, and the rule for *what counts as a decision*. The second
half lives in `skills/brief/SKILL.md`. `index.js` reads that file from its own directory
(`import.meta.url`) and registers it with `ctx.skills.register({ source: 'bundled' })`,
so a DSH install gets both halves in one step — no manual skill setup.

`GET /api/brif-pane/0.2.4/state` reports `skillStatus` so a failed registration is
visible instead of silent.

## How it is wired

| Half | File | Job |
| --- | --- | --- |
| Host | `index.js` | Reads `~/.brif/*.json` and serves `GET /api/brif-pane/0.2.1/state`; forwards actions to the MCP server through `ctx.tools.execute()` on `POST /api/brif-pane/0.2.1/action`. |
| Client | `client.js` | Registers a right-sidebar tab type and the `sidebar.right.pane.tab` body, polls state every 2 s, posts actions. |

The brif MCP server stays the only writer of `~/.brif`: the pane never writes those files, so the pane and the agent cannot clobber each other.

## Why not the MCP App?

brif ships its side pane as an SEP-1865 MCP App. DSH does not render MCP Apps, and the DSH plugin practices explicitly rule out embedding a Host-served page in an iframe — that document would not receive DSH theme tokens, light/dark switching, or locale. The pane is therefore ordinary React on the host's own surface, and it borrows brif's geometry and state colours while resolving all colour roles through `--dsw-alias-*` theme aliases.

## Releasing a change to the pane

The route prefix carries `BUILD` in `index.js`, and `client.js` hard-codes the same
version in `STATE_PATH` / `ACTION_PATH`. **Bump both together with the package
version** on every release.

This is not cosmetic: a reloaded Host module cannot dispose the previous
generation's `webServer` registrations, so re-registering an identical path is
rejected and the browser keeps talking to the disposed context — every pane
action then fails with `cannot get required service "tools" in inactive context`.
A new prefix per release avoids that, and stale routes disappear on restart.

## Known limits

- **Server version is pinned.** `cordis.patch.yml` runs `brif-mcp@0.2.0`; change that line to follow a newer release.
- **Polling**, not push: state refreshes every 2 s.
- **One data directory.** The pane reads `~/.brif` (or `BRIF_DATA_DIR`); it does not follow a `--data_dir` passed to the MCP server.
- **No session scoping.** The pane shows whichever brief is active in `~/.brif`.
- **Pane actions are not written to the Session log**, so the agent does not see a confirmation until it re-reads state.
