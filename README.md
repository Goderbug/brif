<p align="center">
  <img src="https://raw.githubusercontent.com/Goderbug/brif/main/assets/brif-readme-banner.png" alt="Brif · Compound your clarity. Think clearly together. Give your agent a brief to act on. The sidebar shows a three-step guide, a video idea awaiting review and a Clip of the original notes." width="100%">
</p>

<p align="center">
  <a href="https://github.com/Goderbug/brif/blob/main/README.zh-CN.md">简体中文</a> · <a href="https://github.com/Goderbug/brif#install">Install</a> · <a href="https://github.com/Goderbug/brif/releases/download/v0.8.0/Brif-demo-0.8.0.mp4">55s demo ↓ MP4</a> · <a href="https://github.com/Goderbug/brif/tree/main/assets/media">Screenshots</a> · <a href="https://github.com/Goderbug/brif/blob/main/CHANGELOG.md">Changelog</a>
</p>

**Brif keeps a decision log beside your chat in Codex desktop.** Review AI assumptions, save text, code or diagrams, and export a Markdown brief for your agent.

## Start with something you’re unsure about

After [installing the Codex plugin](https://github.com/Goderbug/brif#install), open Brif and select **Apply to chat**. Fill in the blank with something you’re on the fence about.

> I’m on the fence about ____. Help me decide what to do next. Ask one question at a time before suggesting solutions.

Suppose you want to share something you just learned but haven’t started writing.

**Agent**　What should readers be able to do by the end?

**You**　A beginner should be able to follow along and get it working. Let’s write a three-step guide. Maybe record a video too.

1. **Check the decision.** Look for “Write a three-step guide for beginners” in the sidebar. Double-click to correct it if needed.
2. **Review the assumption.** Want to test the guide on its own? Choose **Drop** on the video suggestion.
3. **Save the source.** Select **Add clip** and paste the notes from your first successful try. **All** shows a one-line bookmark. Switch to **Active** to focus on the decisions.

## Hand this version to your agent

Select **.md** in the sidebar. Review the export, then send your agent a copy along with the Clip text you want to include. Give it a concrete task.

> Write a three-step guide using the confirmed decisions in this brief and the attached notes. For each step, explain what to do and how to tell it worked. Skip pending and dropped items.

Ask a beginner to try the guide. Wherever they get stuck, pick up the conversation there.

<details>
<summary>How do I keep the scope fixed for this task?</summary>

Hand off a copy manually. The Markdown export includes confirmed decisions, pending items, dropped ideas and rules. Copy any Clip text separately. Rename the file before exporting again to avoid overwriting it. To keep later discussion separate, send the copy in a new conversation and leave the live Brief detached there.

</details>

## Install

The installer sets up the local MCP server, recording skill and sync hooks together. Adding the MCP server alone leaves out the skill and hooks.

Use **Codex desktop**, the [Codex CLI](https://developers.openai.com/codex/cli/) with plugin support, and Node.js 20+ with npm. From your project folder, run this in a terminal to install or update Brif.

```sh
npx --yes https://github.com/Goderbug/brif/releases/download/v0.8.0/brif-codex-0.8.0.tgz setup
```

1. **Check the installer output.** If MCP Apps is off and the installer shows a command to enable it, run that command for the sidebar.
2. **Review the two hooks.** Start `codex` in the same folder and enter `/hooks`. Review Brif’s `SessionStart` and `UserPromptSubmit` commands and trust them to enable sync.
3. **Try a new chat.** Restart Codex desktop, ask **“Open Brif”** and click **Apply to chat**. Send “Let’s write a three-step guide. Maybe add a video.” Check for one decision and one suggestion you can confirm or drop.

If the panel opens but stays empty, rerun the command with `doctor` instead of `setup`. [Manual installation, troubleshooting and removal](https://github.com/Goderbug/brif/blob/main/docs/installation.md) · [Release and checksums](https://github.com/Goderbug/brif/releases/tag/v0.8.0)

## Find a previous Brief

Click the title to search or create a Brief. You can preview a result without interrupting the current chat. **Switch to this Brief** pauses recording in this chat. Select **Apply to chat** when you want to continue.

<details>
<summary>See the switcher</summary>

![Search the list and preview another Brief without switching](https://raw.githubusercontent.com/Goderbug/brif/main/assets/media/switcher.png)

</details>

Brif stores files locally in `~/.brif` by default. Applying a Brief shares a summary with Codex. Clip text stays out of automatic summaries and Markdown exports.

[Source](https://github.com/Goderbug/brif/tree/main/src) · [MIT license](https://github.com/Goderbug/brif/blob/main/LICENSE)
