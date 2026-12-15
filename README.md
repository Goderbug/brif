<p align="center">
  <img src="./assets/brif-readme-banner.png" alt="Brif · Compound your clarity. Think clearly together. Give your agent a brief to act on. The sidebar shows a three-step guide, a video idea awaiting review and a Clip of the original notes." width="100%">
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> · <a href="#install">Install</a> · <a href="./CHANGELOG.md">Changelog</a>
</p>

**Brif keeps track of decisions, assumptions and useful references alongside your AI chat.** When the direction is clear enough, hand the brief to your agent and get started.

## Start with something you’re unsure about

After [installation](#install), open Brif and select **Apply to chat**. Fill in the blank with something you’ve been putting off.

> I’m on the fence about ____. Help me decide what to do next. Ask one question at a time before suggesting solutions.

Suppose you want to share something you just learned but haven’t started writing.

**Agent**　What should readers be able to do by the end?

**You**　A beginner should be able to follow along and get it working. Let’s write a three-step guide. Maybe record a video too.

1. **Check the decision.** Look for “Write a three-step guide for beginners” in the sidebar. Double-click to correct it if needed.
2. **Review the assumption.** Want to test the guide on its own? Choose **Drop** on the video suggestion.
3. **Save the source.** Select **＋ Clip** and paste the notes from your first successful try. **All** shows a one-line bookmark. Switch to **Active** to focus on the decisions.

## Hand this version to your agent

Select **.md** in the sidebar. Review the export, then send your agent a copy along with the Clip text you want to include. Give it a concrete task.

> Write a three-step guide using the confirmed decisions in this brief and the attached notes. For each step, explain what to do and how to tell it worked. Skip pending and dropped items.

Ask a beginner to try the guide. Wherever they get stuck, pick up the conversation there.

<details>
<summary>How do I keep the scope fixed for this task?</summary>

In v0.7.0, hand off a copy manually. The Markdown export includes confirmed decisions, pending items, dropped ideas and rules. Copy any Clip text separately. Rename the file before exporting again to avoid overwriting it. To keep later discussion separate, send the copy in a new conversation and leave the live Brief detached there.

</details>

## Install

[Download Brif v0.7.0](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-mcp-0.7.0.tgz) · Node.js 20+ · [Checksums](https://github.com/Goderbug/brif/releases/download/v0.7.0/SHA256SUMS)

<details>
<summary><strong>Codex desktop / CLI</strong></summary>

Use a Codex CLI that supports local plugins. Extract the download and run this from your project with the actual path. For a managed upgrade, replace `install` with `upgrade`.

```sh
node /path/to/package/bin/brif-mcp.mjs install codex
```

In the Codex CLI, run `/hooks` to review and trust Brif’s `SessionStart` and `UserPromptSubmit` hooks. Reopen the conversation and choose **Open Brief**. Automatic sync requires trusted hooks.

Run `node /path/to/package/bin/brif-mcp.mjs doctor codex` to check Skill discovery and hook status.

Use the [marketplace bundle](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-codex-0.7.0.tgz) only if you manage a local marketplace manually. Choose one installation method. See [migration notes](./docs/installation.md) for existing manual registrations.

</details>

<details>
<summary><strong>Antigravity</strong></summary>

Place the extracted `package` directory at `~/.gemini/config/plugins/brif`. Check that `brif/plugin.json` exists. Enable Brif in Plugins Manager and type `/brief` in chat.

</details>

<details>
<summary><strong>Cursor, Claude Code, Windsurf and other MCP clients</strong></summary>

Adapt this configuration to your host. Use the absolute path to the extracted package.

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

Panels depend on the client’s MCP Apps support. Automatic capture also requires the [brief Skill](./skills/brief/SKILL.md). Keep existing data paths and launch options when upgrading.

</details>

**Check that capture works.** After applying Brif to the chat, look for your first decision in the sidebar. If it’s missing, check [Skill and hook discovery](./docs/installation.md).

The [DeepSeek Harness native sidebar 0.3.6](https://github.com/Goderbug/brif/releases/download/v0.4.0/brif-dsh-0.3.6.tgz) ships separately and lacks the v0.7.0 features.

[Installation guide](./docs/installation.md) · [MCP tools](./src/mcp/tools.mjs) · [MIT](./LICENSE)
