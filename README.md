<p align="center">
  <img src="./assets/brif-readme-banner.svg" alt="brif — Compound your clarity." width="100%" />
</p>

<p align="center">
  <strong>Compound your clarity.</strong><br/>
  A side pane for decisions, clips and auditable rules for AI coding sessions (<a href="https://modelcontextprotocol.io/">MCP</a> / SEP-1865 MCP App).
</p>

<p align="center">
  English · <a href="./README.zh-CN.md">简体中文</a> · <a href="./CHANGELOG.md">Changelog</a>
</p>

---

## Why brif?

Long AI coding conversations drift. Ten screens into a session, confirmed decisions get buried, AI silently injects unverified assumptions, and you repeat the same *"please don't do X"* rules over and over.

Brif keeps a short decision log beside your conversation while you work.

1. **Decisions** · Track confirmed choices, direction changes and discarded options. Double-click a confirmed entry to edit it. Right-click for more actions. Deletion can be undone while the 8-second prompt is visible.
2. **AI assumptions** · Review tentative ideas in the panel. The agent proposes changes to existing decisions for your approval.
3. **Clips** · Paste text, code or a plain-text diagram into the sidebar. A bookmark stays in the timeline. Open Clips for full-width reading. Select **Move to Clips** to keep a reference without treating it as a decision.
4. **Rules** · Save persistent constraints and record the reason for exceptions.

---

## Quick Start

**v0.7.0** · Requires Node.js 20+ · [SHA256SUMS](https://github.com/Goderbug/brif/releases/download/v0.7.0/SHA256SUMS)

| Host | Download | How to use it |
|---|---|---|
| Codex desktop / CLI | [Main package](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-mcp-0.7.0.tgz) | Extract and run `install codex` or `upgrade codex` for managed installations. Right-click tested on desktop. |
| Antigravity | [Main package](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-mcp-0.7.0.tgz) | Place the extracted `package` directory at `~/.gemini/config/plugins/brif`, enable the plugin and type `/brief`. |
| Cursor, Claude Code, Windsurf and other MCP clients | [Main package](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-mcp-0.7.0.tgz) | Run `package/bin/brif-mcp.mjs` with Node. Panels require MCP Apps support. |
| Manually managed Codex marketplace | [Marketplace bundle](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-codex-0.7.0.tgz) | Skip this bundle when using the installer. |
| DeepSeek Harness native sidebar | [Separate plugin 0.3.6](https://github.com/Goderbug/brif/releases/download/v0.4.0/brif-dsh-0.3.6.tgz) | Earlier release without the v0.7.0 features. |

### Codex desktop

With Node.js 20+ and a Codex CLI supporting local plugins, unpack the release and run this from the target project. Replace the path with your extracted package.

```bash
node /path/to/package/bin/brif-mcp.mjs install codex
```

For a managed upgrade, replace `install` with `upgrade`. After reviewing hooks in the CLI, replace `install` with `doctor` to check Skill discovery and hook trust.

This registers the user-level local plugin `brif@brif-local` with its MCP server, UI, Skill and two hooks. Review and trust Brif’s `SessionStart` and `UserPromptSubmit` in the Codex CLI with `/hooks`, then reopen the conversation. Until trusted, manual tools remain available but automatic context sync is skipped. It checks discovery in the current project, leaves experimental features unchanged and refuses to overwrite a manual registration. See [diagnostics and migration](docs/installation.md).

Open Brief in the thread panel, choose an existing document from the title menu, then apply it when ready. Two conversations can share a document and pause independently. Without a conversation ID, only the list is available.

### Antigravity

Check that the plugin manifest is at `brif/plugin.json`. To install the same version with Git instead, run the command for your platform.

```bash
# macOS / Linux
git clone --branch v0.7.0 https://github.com/Goderbug/brif.git ~/.gemini/config/plugins/brif
```

```powershell
# Windows (PowerShell)
git clone --branch v0.7.0 https://github.com/Goderbug/brif.git "$env:USERPROFILE\.gemini\config\plugins\brif"
```

Then enable **brif** in Antigravity's **Plugins Manager** and type `/brief` in any chat.

### Cursor / Claude Code / Windsurf / CLI

Extract the main package. Adapt this example to your client’s config format and use an absolute path.

```json
{
  "mcpServers": {
    "brif": {
      "command": "node",
      "args": ["/path/to/package/bin/brif-mcp.mjs"]
    }
  }
}
```

Data defaults to `~/.brif/`. Preserve existing `--data_dir` and `--consumer_id` options when upgrading. Generic MCP setup registers the server. Automatic capture also requires the host to load the [Skill](skills/brief/SKILL.md).

---

## Core MCP Tools

| Tool | Purpose |
| :--- | :--- |
| `brief_open` | Open or refresh the `brif` side pane |
| `brief_clip_save` | Save a verbatim excerpt on explicit request |
| `brief_clip_manage` / `brief_confirmed_action` | Panel-only clip and confirmed entry controls |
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
