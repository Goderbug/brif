<p align="center">
  <img src="./assets/brif-readme-banner.svg" alt="brif — Compound your clarity." width="100%" />
</p>

<p align="center">
  <strong>Compound your clarity.</strong><br/>
  An append-only decision log & auditable rules side pane for AI coding sessions (<a href="https://modelcontextprotocol.io/">MCP</a> / SEP-1865 MCP App).
</p>

<p align="center">
  English · <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Why brif?

Long AI coding conversations drift. Ten screens into a session, confirmed decisions get buried, AI silently injects unverified assumptions, and you repeat the same *"please don't do X"* rules over and over.

**brif** is not another 5-field PRD form or a duplicate chatbox. It sits quietly beside your chat as a **minimal append-only decision stream**:

1. **Keep confirmed decisions & phase turns in view (`+` / `⟳`)** — Pin settled choices, natural direction turns (`⟳`), and dropped options (`×` with shift & reason) so neither you nor the model forgets what was decided.
2. **Expose AI assumptions (`?`)** — Anything the AI infers is explicitly surfaced as **Assumed** with 1-click **Confirm** or **Drop** (and reversible Undo). Revisions use explicit **Suggested edit** (`old → new`) cards instead of silent overwrites.
3. **Turn "Don't do X" into auditable Rules (`!`)** — Persist personal rules across sessions (`~/.brif/`). Breaking a rule requires an explicit, logged **Override** reason.

---

## Quick Start

Requires **Node.js >= 20**. Zero runtime dependencies.

### Codex desktop

With Node.js 20+ and a Codex CLI supporting local plugins, unpack the release and run this from the target project. Replace the path with your extracted package.

```bash
node /path/to/package/bin/brif-mcp.mjs install codex
```

This registers the user-level local plugin `brif@brif-local` with its MCP server, UI, Skill and two hooks. Review and trust Brif’s `SessionStart` and `UserPromptSubmit` in the Codex CLI with `/hooks`, then reopen the conversation. Until trusted, manual tools remain available but automatic context sync is skipped. It checks discovery in the current project, leaves experimental features unchanged and refuses to overwrite a manual registration. See [diagnostics and migration](docs/installation.md).

Open Brief in the thread panel, choose an existing document from the title menu, then apply it when ready. Two conversations can share a document and pause independently. Without a conversation ID, only the list is available.

### Antigravity (Recommended — Full Plugin: Side Pane + `/brief` Skill)

Install as an Antigravity plugin to get the **complete experience**: pinned right side pane, `/brief` slash command, automatic semantic continuation across sessions, and persistent Rules:

```bash
# macOS / Linux
git clone https://github.com/Goderbug/brif.git ~/.gemini/config/plugins/brif
```

```powershell
# Windows (PowerShell)
git clone https://github.com/Goderbug/brif.git "$env:USERPROFILE\.gemini\config\plugins\brif"
```

Then enable **brif** in Antigravity's **Plugins Manager** and type `/brief` in any chat.

### DeepSeek Harness

DSH gets a native right-sidebar pane on top of the MCP tools, installed as one
plugin bundle. See [`dsh/`](./dsh/README.md) and download `brif-dsh-*.tgz` from the
[latest release](https://github.com/Goderbug/brif/releases/latest).

### Cursor / Claude Code / Windsurf / DSH / CLI Hosts

Install globally once (fastest startup, works offline):

```bash
npm i -g brif-mcp
```

Then add `brif` to your MCP configuration:

```json
{
  "mcpServers": {
    "brif": {
      "command": "brif-mcp"
    }
  }
}
```

Or run directly via `npx` without installing:

```json
{
  "mcpServers": {
    "brif": {
      "command": "npx",
      "args": ["-y", "brif-mcp"]
    }
  }
}
```

- MCP Apps hosts can render an interactive view. Placement depends on the host. Text clients receive Markdown.
- Data is stored locally in `~/.brif/` (pass `--data_dir=/custom/path` or `--consumer_id=my-host` to override).
- If `npx` fails due to local npm cache permissions (`EPERM`), clone the repo and run directly with Node:

```json
{
  "mcpServers": {
    "brif": {
      "command": "node",
      "args": ["/path/to/brif/bin/brif-mcp.mjs", "--data_dir=/custom/data/dir"]
    }
  }
}
```


---

## Core MCP Tools

| Tool | Purpose |
| :--- | :--- |
| `brief_open` | Open or refresh the `brif` side pane |
| `brief_list` | List saved Brief summaries (for semantic continuation across sessions) |
| `brief_create` / `brief_select` | Create a new draft Brief or switch between saved Briefs |
| `brief_record_delta` | Append `established`, `assumed`, `killed` (with `shift` & `reason`), or `turn` (phase shift) entries |
| `brief_triage_commit` | Inline `confirm`, `kill`, or `restore_assumed` on any item |
| `brief_propose_diff` / `brief_apply_diff` / `brief_discard_diff` / `brief_undo_diff` | Explicit `old → new` suggested edits (never silently overwrite) |
| `brief_attach` / `brief_detach` | Apply the active Brief to chat context or detach cleanly |
| `brief_export_md` | Export clean bilingual `.md` directly to `~/Downloads/` |
| `stop_doing_list` / `stop_doing_add` / `stop_doing_update` / `guardrail_override` | Manage persistent Rules and audited Overrides |

---

## Development

```bash
npm install
npm run build:ui   # Bundles ui/src/* into single-file ui/dist/app.html
npm test           # Runs end-to-end stdio JSON-RPC integration tests
```

## License

[MIT](./LICENSE)
