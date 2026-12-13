<p align="center">
  <img src="./assets/brif-readme-banner.svg" alt="brif — 让清晰逐条累积。" width="100%" />
</p>

<p align="center">
  <strong>Compound your clarity. / 让清晰逐条累积。</strong><br/>
  面向 AI 编程对话的极简只增决策流与可审计规则侧边栏（<a href="https://modelcontextprotocol.io/">MCP</a> / SEP-1865 MCP App）。
</p>

<p align="center">
  <a href="./README.md">English</a> · 简体中文
</p>

---

## 为什么做 brif？

长对话很容易跑偏：聊到第 10 屏时，之前敲定的决定早已被淹没，AI 会悄悄夹带未经确认的假设，而你立过的“不要做 X”规矩换个会话又得重新交代一遍。

**brif** 不是臃肿的 PRD 表单，也不是多余的第二个聊天框。它安静地停在对话旁，只做三件事：

1. **把已确认的决定与阶段转向留在视野里（`+` / `⟳`）** — 忠实记录每一条已确认决定、方向演进的阶段转向（`⟳`）与已排除方案（`×` 及原因），不随聊天记录滚走。
2. **暴露 AI 的隐性推测（`?`）** — AI 自己猜的内容显式标为 **AI 推测**，支持侧边栏一键 **确认 / 排除**（带 4.5 秒一键撤销）；修改已有条目一律走显式 **建议修改（`old → new`）**，绝不静默覆盖。
3. **把“不要做”变成可审计的规则（`!`）** — 跨会话本地持久化保存（`~/.brif/`）；需要临时跳过某条规则时，必须填写 **例外说明** 并留存审计记录。

---

## 快速开始

需要 **Node.js >= 20**，零运行时依赖。

### Codex 桌面端

需要 Node.js 20+ 和支持本地插件的 Codex CLI。解压发布包后，在要使用的项目目录执行下列命令，将路径替换为实际位置。

```bash
node /path/to/package/bin/brif-mcp.mjs install codex
```

安装器在用户的 Codex 目录注册本地插件 `brif@brif-local`，一起安装 MCP 服务、侧栏、决策记录 Skill 和两个 Hook，随后检查当前项目。首次安装或升级后，在目标项目启动 Codex CLI，输入 `/hooks`，审核并信任 Brif 的 `SessionStart` 和 `UserPromptSubmit`，再重开对话。未信任时仍可手动操作，自动同步不可用。请阅读 [诊断和迁移说明](docs/installation.md)。安装器不会替你打开实验开关，也不会覆盖手动注册的服务。

在对话右侧面板选择 Open Brief，从标题菜单选历史记录，确认内容后再点「应用到对话」。打开另一个对话可以接续同一份 Brief，各自独立应用或暂停。缺少对话身份时仅可浏览列表。

### Antigravity（推荐完整版：原生右侧边栏 + `/brief` 命令 + Skill 协议）

以插件方式安装可获得**完整服务体验**（常驻右侧边栏、`/brief` 斜杠命令、跨会话语义接续、规则库持久化）：

```bash
# macOS / Linux
git clone https://github.com/Goderbug/brif.git ~/.gemini/config/plugins/brif
```

```powershell
# Windows (PowerShell)
git clone https://github.com/Goderbug/brif.git "$env:USERPROFILE\.gemini\config\plugins\brif"
```

然后在 Antigravity 的 **Plugins Manager（插件管理）** 中启用 **brif**，在任意对话输入 `/brief` 即可开始。

### Cursor / Claude Code / Windsurf / DSH / CLI 宿主

推荐全局安装一次（启动最快、离线可用）：

```bash
npm i -g brif-mcp
```

然后在你的 MCP 配置中加入：

```json
{
  "mcpServers": {
    "brif": {
      "command": "brif-mcp"
    }
  }
}
```

也可以免安装直接通过 `npx` 启动：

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

- 支持 MCP Apps 的宿主可显示交互界面，具体位置取决于宿主。纯文本客户端可读取 Markdown。
- 数据默认本地保存在 `~/.brif/`（可通过 `--data_dir=/path` 或 `--consumer_id=my-host` 自定义）；
- 如果本机 `~/.npm` 缓存权限导致 `npx` 报 `EPERM`，可直接克隆仓库用 `node` 启动：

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
