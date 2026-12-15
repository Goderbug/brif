<p align="center">
  <img src="./assets/brif-readme-banner.zh-CN.png" alt="Brif · Compound your clarity. 越聊越清楚，想清楚就行动。侧栏中已确认写一份三步指南，录视频还待确认，操作笔记已存为摘录。" width="100%">
</p>

<p align="center">
  <a href="./README.md">English</a> · <a href="#安装">安装</a> · <a href="./CHANGELOG.md">更新日志</a>
</p>

**Brif 在你与 AI 的对话中，逐步整理决定、假设和有价值的参考。** 当方向足够清晰，就可以把这份 Brief 交给 Agent，开始行动。

## 从一件拿不准的事开始

[安装](#安装)后打开 Brif，点「应用到对话」。把下面的空白换成你正在犹豫的事。

> 我一直在犹豫＿＿＿＿。先别急着给方案，每次只问一个能帮我决定下一步的问题。

比如，你想分享最近学会的一件事，却迟迟没动笔。

**AI**　你希望读者看完能做什么？

**你**　让第一次尝试的人也能照着做成功。先写一份三步指南，也许再录个视频。

1. **记下已定的事。** 在侧栏核对「写一份新手能照做的三步指南」。有遗漏，双击正文就能改。
2. **核对 AI 推测。** 想先试试文字够不够用？看到「再录一段演示视频」时，点「排除」。
3. **留下有用的原文。** 点「＋ 摘录」，粘贴第一次成功时的操作笔记。「全部」里只占一行书签，切到「仅当前」就能专心看决定。

## 把这一版交给 Agent

点侧栏的 **.md** 导出并核对内容。把这份副本和需要的摘录原文一起发给 Agent，告诉它这一轮要做什么。

> 请按这份 Brief 的已确认内容和随附笔记，写一份三步指南。每步说明怎么做、怎样知道做对了。待确认和已排除的内容都先跳过。

找一位新手照着试。哪一步卡住了，就从那一步开始下一轮讨论。

<details>
<summary>怎样固定本轮范围？</summary>

v0.7.0 通过手动交接保留这一版。导出的 Markdown 包含已确认、待确认、已排除和规则，摘录原文需单独复制。再次导出前给旧文件改名，避免同名覆盖。如果还想继续讨论，可以另开对话发送副本，不在新对话中应用原 Brief。

</details>

## 安装

[下载 Brif v0.7.0 主包](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-mcp-0.7.0.tgz) · Node.js 20+ · [校验值](https://github.com/Goderbug/brif/releases/download/v0.7.0/SHA256SUMS)

<details>
<summary><strong>Codex 桌面端 / CLI</strong></summary>

需要支持本地插件的 Codex CLI。解压主包，在目标项目中运行以下命令，把示例路径换成实际路径。已用安装器安装的用户把 `install` 换成 `upgrade`。

```sh
node /path/to/package/bin/brif-mcp.mjs install codex
```

在 Codex CLI 中输入 `/hooks`，检查并信任 Brif 的 `SessionStart` 和 `UserPromptSubmit`，重开对话，选择 **Open Brief**。未信任时自动同步不可用。

要检查 Skill 和 Hook 状态，运行 `node /path/to/package/bin/brif-mcp.mjs doctor codex`。

仅手动管理本地插件市场时选用[市场包](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-codex-0.7.0.tgz)。两种安装方式选一个即可。已有手动注册请先阅读[迁移说明](./docs/installation.md)。

</details>

<details>
<summary><strong>Antigravity</strong></summary>

把主包解压出的 `package` 目录放到 `~/.gemini/config/plugins/brif`，确保 `brif/plugin.json` 存在。打开 Plugins Manager，启用 Brif，再在对话中输入 `/brief`。

</details>

<details>
<summary><strong>Cursor、Claude Code、Windsurf 等</strong></summary>

按宿主要求配置 MCP 服务。将路径替换为主包解压后的绝对路径。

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

侧栏取决于宿主的 MCP Apps 支持。自动记录还需要宿主加载 [brief Skill](./skills/brief/SKILL.md)。升级时保留原有数据目录和启动参数。

</details>

**验证自动记录。** 应用到对话后，说出一条明确的决定。如果侧栏没有出现这条记录，请检查 [Skill 与 Hook](./docs/installation.md)。

DeepSeek Harness [原生侧栏 0.3.6](https://github.com/Goderbug/brif/releases/download/v0.4.0/brif-dsh-0.3.6.tgz) 独立发布，未包含 v0.7.0 新功能。

[安装与使用指南](./docs/installation.md) · [MCP 工具](./src/mcp/tools.mjs) · [MIT](./LICENSE)
