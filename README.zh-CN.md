<p align="center">
  <img src="./assets/brif-readme-banner.svg" alt="brif — 让清晰逐条累积。" width="100%" />
</p>

<p align="center">
  <strong>Compound your clarity. / 让清晰逐条累积。</strong><br/>
  面向 AI 编程对话的决策、摘录与规则侧边栏（<a href="https://modelcontextprotocol.io/">MCP</a> / SEP-1865 MCP App）。
</p>

<p align="center">
  <a href="./README.md">English</a> · 简体中文 · <a href="./CHANGELOG.md">更新日志</a>
</p>

---

## 为什么做 brif？

长对话很容易跑偏：聊到第 10 屏时，之前敲定的决定早已被淹没，AI 会悄悄夹带未经确认的假设，而你立过的“不要做 X”规矩换个会话又得重新交代一遍。

Brif 在对话旁记录当前问题的关键决定，方便你边讨论、边执行、边调整。

1. **决策** · 查看已确认的选择、转向和排除项。双击已确认条目直接编辑，右键打开更多操作。删除后可在 8 秒提示内撤销。
2. **AI 推测** · 逐条确认或排除假设。Agent 改写已有决定时先提交修改建议，供你审核。
3. **摘录** · 粘贴文字、代码或文字流程图。时间线上只留一行书签，点开后使用整个侧栏阅读。参考资料若被记作决定，可右键「转为摘录」。
4. **规则** · 保存跨会话约束，临时跳过某条规则时记录例外原因。

---

## 快速开始

**v0.7.0** · 需要 Node.js 20+ · [SHA256SUMS](https://github.com/Goderbug/brif/releases/download/v0.7.0/SHA256SUMS)

| 宿主 | 推荐下载 | 用法 |
|---|---|---|
| Codex 桌面端 / CLI | [主包](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-mcp-0.7.0.tgz) | 解压后运行 `install codex`，已用安装器安装则运行 `upgrade codex`。桌面端已实测右键菜单。 |
| Antigravity | [主包](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-mcp-0.7.0.tgz) | 将解压出的 `package` 目录放到 `~/.gemini/config/plugins/brif`，启用插件后输入 `/brief`。 |
| Cursor、Claude Code、Windsurf 等 MCP 客户端 | [主包](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-mcp-0.7.0.tgz) | 用 Node 启动 `package/bin/brif-mcp.mjs`。面板取决于宿主的 MCP Apps 支持。 |
| 手动管理 Codex 本地插件市场 | [市场包](https://github.com/Goderbug/brif/releases/download/v0.7.0/brif-codex-0.7.0.tgz) | 与安装器二选一，无需重复注册。 |
| DeepSeek Harness 原生侧栏 | [独立版 0.3.6](https://github.com/Goderbug/brif/releases/download/v0.4.0/brif-dsh-0.3.6.tgz) | 沿用旧版，未包含 v0.7.0 新功能。 |

### Codex 桌面端

需要 Node.js 20+ 和支持本地插件的 Codex CLI。解压发布包后，在要使用的项目目录执行下列命令，将路径替换为实际位置。

```bash
node /path/to/package/bin/brif-mcp.mjs install codex
```

已用安装器安装时，把上面的 `install` 换成 `upgrade`。在 CLI 审核 Hook 后，用 `doctor` 替换 `install` 检查 Skill 和 Hook 状态。

安装器在用户的 Codex 目录注册本地插件 `brif@brif-local`，一起安装 MCP 服务、侧栏、决策记录 Skill 和两个 Hook，随后检查当前项目。首次安装或升级后，在目标项目启动 Codex CLI，输入 `/hooks`，审核并信任 Brif 的 `SessionStart` 和 `UserPromptSubmit`，再重开对话。未信任时仍可手动操作，自动同步不可用。请阅读 [诊断和迁移说明](docs/installation.md)。安装器不会替你打开实验开关，也不会覆盖手动注册的服务。

在对话右侧面板选择 Open Brief，从标题菜单选历史记录，确认内容后再点「应用到对话」。打开另一个对话可以接续同一份 Brief，各自独立应用或暂停。缺少对话身份时仅可浏览列表。

### Antigravity

检查 `brif/plugin.json` 是否直接位于插件目录中。也可以用 Git 安装同一版本。

```bash
# macOS / Linux
git clone --branch v0.7.0 https://github.com/Goderbug/brif.git ~/.gemini/config/plugins/brif
```

```powershell
# Windows (PowerShell)
git clone --branch v0.7.0 https://github.com/Goderbug/brif.git "$env:USERPROFILE\.gemini\config\plugins\brif"
```

然后在 Antigravity 的 **Plugins Manager（插件管理）** 中启用 **brif**，在任意对话输入 `/brief` 即可开始。

### Cursor / Claude Code / Windsurf / CLI

解压主包，按宿主配置格式填写命令和绝对路径。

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

默认数据目录为 `~/.brif/`。升级时保留原有 `--data_dir` 和 `--consumer_id`。通用 MCP 配置只注册服务，自动记录还需要宿主加载 [Skill](skills/brief/SKILL.md)。

---

## 核心功能

- **多 Brief 切换与新建**：顶部标题下拉切换历史 Brief、双击标题原地重命名、一键新建空白 Brief（互不覆盖）。
- **实时增量同步**：面板轮询已保存的内容。上下文回传取决于宿主，挂载成功后仍需验证自然语言记录。
- **一键导出 `.md`**：直接将已确认决定、待确认项、已排除转向与规则（含例外记录）导出为干净的 Markdown 保存至 `~/Downloads/` 并复制到剪贴板。

---

## 本地开发

```bash
npm install
npm run build:ui   # 编译打包单文件 ui/dist/app.html
npm test           # 运行完整 stdio JSON-RPC 端到端集成测试
```

## 开源协议

[MIT](./LICENSE)
