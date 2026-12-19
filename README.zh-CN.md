<p align="center">
  <img src="https://raw.githubusercontent.com/Goderbug/brif/main/assets/brif-readme-banner.zh-CN.png" alt="Brif · Compound your clarity. 越聊越清楚，想清楚就行动。侧栏中已确认写一份三步指南，录视频还待确认，操作笔记已存为摘录。" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Goderbug/brif/blob/main/README.md">English</a> · <a href="https://github.com/Goderbug/brif/blob/main/README.zh-CN.md#安装">安装</a> · <a href="https://github.com/Goderbug/brif/releases/download/v0.8.0/Brif-demo-0.8.0.mp4">55 秒演示 ↓ MP4</a> · <a href="https://github.com/Goderbug/brif/tree/main/assets/media">截图</a> · <a href="https://github.com/Goderbug/brif/blob/main/CHANGELOG.md">更新日志</a>
</p>

**Brif 是 Codex 桌面端的决策侧栏。边聊边看清已定的事、待确认的推测和有用的参考。** 想清楚后，导出 Markdown 简报，交给 Agent 执行。

## 从一件拿不准的事开始

[安装 Codex 插件](https://github.com/Goderbug/brif/blob/main/README.zh-CN.md#安装)后打开 Brif，点「应用到对话」。把下面的空白换成你正在犹豫的事。

> 我一直在犹豫＿＿＿＿。先别急着给方案，每次只问一个能帮我决定下一步的问题。

比如，你想分享最近学会的一件事，却迟迟没动笔。

**AI**　你希望读者看完能做什么？

**你**　让第一次尝试的人也能照着做成功。先写一份三步指南，也许再录个视频。

1. **记下已定的事。** 在侧栏核对「写一份新手能照做的三步指南」。有遗漏，双击正文就能改。
2. **核对 AI 推测。** 想先试试文字够不够用？看到「再录一段演示视频」时，点「排除」。
3. **留下有用的原文。** 点「添加摘录」，粘贴第一次成功时的操作笔记。「全部」里只占一行书签，切到「仅当前」就能专心看决定。

## 把这一版交给 Agent

点侧栏的 **.md** 导出并核对内容。把这份副本和需要的摘录原文一起发给 Agent，告诉它这一轮要做什么。

> 请按这份 Brief 的已确认内容和随附笔记，写一份三步指南。每步说明怎么做、怎样知道做对了。待确认和已排除的内容都先跳过。

找一位新手照着试。哪一步卡住了，就从那一步开始下一轮讨论。

<details>
<summary>怎样固定本轮范围？</summary>

发送导出的副本即可。导出的 Markdown 包含已确认、待确认、已排除和规则，摘录原文需单独复制。再次导出前给旧文件改名，避免同名覆盖。如果还想继续讨论，可以另开对话发送副本，不在新对话中应用原 Brief。

</details>

## 安装

安装包会一起安装本地 MCP 服务、负责记录的 Skill 和同步用的 Hooks。仅添加 MCP 服务无法启用完整的记录流程。

准备好 **Codex 桌面端**、支持插件的 [Codex CLI](https://developers.openai.com/codex/cli/) 和自带 npm 的 Node.js 20+。在项目目录打开终端，用同一条命令安装或升级 Brif。

```sh
npx --yes https://github.com/Goderbug/brif/releases/download/v0.8.0/brif-codex-0.8.0.tgz setup
```

1. **看安装结果。** 如果提示 MCP Apps 未启用，并给出了开启命令，按提示执行以使用侧栏。
2. **审核两个 Hook。** 在同一目录启动 `codex`，输入 `/hooks`。查看 Brif 的 `SessionStart` 和 `UserPromptSubmit` 命令，信任后即可启用同步。
3. **试一次记录。** 重启 Codex 桌面端，新开对话说「打开 Brif」，点「应用到对话」。发送「先写一份三步指南，也许再录个视频」。检查是否出现一条已确认的决定和一条可以确认或排除的推测。

如果侧栏打开了却没有记录，把命令末尾的 `setup` 换成 `doctor` 再运行。[手动安装、排查与卸载](https://github.com/Goderbug/brif/blob/main/docs/installation.md#中文) · [发布包与校验值](https://github.com/Goderbug/brif/releases/tag/v0.8.0)

## 找回以前的 Brief

点击标题即可搜索或新建。点一条结果先看预览，当前对话继续照常记录。确认「切换到这份 Brief」后，本对话暂停记录。想继续记录时，再点「应用到对话」。

<details>
<summary>查看搜索和预览界面</summary>

![搜索历史 Brief，确认切换前保留当前对话的记录状态](https://raw.githubusercontent.com/Goderbug/brif/main/assets/media/switcher.png)

</details>

Brif 默认将文件保存在本机 `~/.brif`。应用后，Codex 会收到这份 Brief 的摘要。摘录原文不进入自动摘要或 Markdown 导出。

[源代码](https://github.com/Goderbug/brif/tree/main/src) · [MIT 许可](https://github.com/Goderbug/brif/blob/main/LICENSE)
