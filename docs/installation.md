# Brif for Codex v0.8.0

[中文](#中文) · [Releases](https://github.com/Goderbug/brif/releases/latest)

## Install or update

Use a terminal in the project you want to work on. Check that `node --version` is at least 20, `npx --version` works and `codex plugin --help` lists plugin commands. You need [Codex desktop](https://developers.openai.com/codex/app/) for the sidebar and the [Codex CLI](https://developers.openai.com/codex/cli/) for setup.

```sh
npx --yes https://github.com/Goderbug/brif/releases/download/v0.8.0/brif-codex-0.8.0.tgz setup
```

Setup registers a local plugin for your Codex user. It includes the MCP server, sidebar, `brief` Skill and two hooks. It checks discovery for the current project. An installation managed by the v0.7 installer can use the same command to upgrade. Keep your original data directory.

1. If setup lists the experimental sidebar feature as off, run `codex features enable enable_mcp_apps` in the terminal. If the flag is unavailable, check your Codex version before changing settings.
2. Start `codex` and open [`/hooks`](https://developers.openai.com/codex/hooks/). Review Brif’s `SessionStart` and `UserPromptSubmit` commands. Trust them to enable automatic sync. Check again after upgrades.
3. Quit and reopen Codex desktop. In a new chat ask **Open Brif**. If needed, ask Codex to call `brief_open`. Select **Apply to chat** in the panel.
4. Try “Let’s write a three-step guide. Maybe add a video.” Look for one decision and one pending idea. Drop the video and ask what the guide should include. Your next message should reflect that choice.

Brif stores data locally in `~/.brif` by default. It passes an applied Brief’s summary and your review actions to Codex. Opening a panel alone does not start recording. A new conversation starts unattached.

## Check or remove

In the same terminal command, replace `setup` with `doctor` to check the current project or `uninstall` to remove a managed registration. Uninstall keeps your Briefs and local marketplace source. The check starts a new process and does not verify a running desktop window or prompt the model.

| Symptom | What to check |
| --- | --- |
| The panel is missing | Run `codex mcp get brif`. Check the plugin is enabled, that MCP Apps is available and that you reopened the desktop app. |
| Panel opens, but no decisions appear | Check **Apply to chat**, one enabled `brief` Skill, and both hooks in `/hooks`. A hook can be discovered but still untrusted. Start a fresh chat after fixing setup. |
| Old UI or wrong version | Run `doctor` and check **UI content and version**. Close old tabs, fully quit and reopen Codex. |
| Multiple registrations or a locally edited plugin | Inspect `codex mcp get brif` and `codex plugin marketplace list`. Back up the registration, original data directory and local edits. Keep one enabled Skill and one server. Setup stops on conflicting manual registrations. |

## Download instead of using npx

Download **brif-codex-0.8.0.tgz** and **SHA256SUMS** from [v0.8.0](https://github.com/Goderbug/brif/releases/tag/v0.8.0). Compare the archive’s SHA-256 to its entry in the checksum file. Extract it into an empty folder. From your project, substitute the actual extracted path.

```sh
node "/path/to/brif-codex/plugins/brif/bin/brif-mcp.mjs" setup
```

**Already managing a Codex marketplace manually?** The same archive includes `.agents/plugins/marketplace.json`. Keep the extracted `brif-codex` directory at a stable path and use your existing marketplace workflow. For a new manual marketplace, run `codex plugin marketplace add /path/to/brif-codex` and `codex plugin add brif@brif-local`. Use either manual registration or setup. Review hooks in both cases.

## 中文

### 安装或升级

在项目目录打开终端。需要 Codex 桌面端、支持插件的 Codex CLI 和带 npm 的 Node.js 20+。先检查 `node --version`、`npx --version` 和 `codex plugin --help`。从 v0.7 安装器受管的版本升级也可以运行同一条命令。

```sh
npx --yes https://github.com/Goderbug/brif/releases/download/v0.8.0/brif-codex-0.8.0.tgz setup
```

安装器会为当前用户注册本地插件，包含 MCP 服务、面板、brief Skill 和两个 Hook。检查 Skill 时会使用当前项目。将命令末尾的 `setup` 替换为 `doctor` 可重新检查，替换为 `uninstall` 可解除受管注册并保留 Brief 和本地安装源。

也可以从[发布页](https://github.com/Goderbug/brif/releases/tag/v0.8.0)下载 `brif-codex-0.8.0.tgz`，按 `SHA256SUMS` 核对文件后解压到空目录。在目标项目中运行 `node "/实际路径/brif-codex/plugins/brif/bin/brif-mcp.mjs" setup`。原本手动管理本地插件市场的用户可继续使用解压出的市场目录。两种方式任选其一。

- 插件源码位于 `$CODEX_HOME/brif-marketplace`，默认使用 `~/.codex` 作为 Codex 主目录。插件保存的 Brief 默认位于 `~/.brif`。安装器不会移动旧数据。诊断会启动服务，服务首次启动可能创建空白库和消费者登记。
- 手动安装用户先运行 `codex mcp get brif`，记录启动参数和实际数据目录。备份配置和数据。若已有自定义数据目录，优先保留原注册并更新它指向的包和项目 Skill。改用插件前先确认其数据路径，避免误以为旧记录丢失。不要同时保留两个同名 MCP 服务或两份启用的 brief Skill。
- 若诊断提示开关未确认，先运行 `codex features list`。在支持该实验功能的版本中，可自行选择 `codex features enable enable_mcp_apps`。更新后若仍在使用旧资源，重启桌面端并重新打开面板。诊断检查新启动的进程，旧窗口可能仍在使用上次加载的代码。
- Skill 发现失败时，在当前项目检查 `.agents/skills/brief`、用户技能目录和插件启用情况。保留用户编辑，再处理重复项。若安装中断，先检查 `codex mcp get brif`、`codex plugin marketplace list` 和诊断结果，避免直接删除数据。
- 若遇到 Storage busy，等待其他写入结束。发生进程崩溃时，先退出所有使用该库的宿主，备份库并核对报错中锁文件的 PID，确认没有写入进程后才移走遗留的 .lock 文件。锁适用于使用本版本协议的本地文件系统。不要让旧版进程或云端同步服务同时写同一个库。

### 首次安装和升级后审核 Hook

在目标项目运行 Codex CLI，输入 `/hooks`。检查 Brif 的两项命令及来源，确认后分别信任。将安装命令末尾的 `setup` 换成 `doctor` 再执行，确认两项都显示 `trusted` 或 `managed`。仅通过数量检查代表已发现。若显示 `untrusted`、`modified` 或 `disabled`，对应的自动同步不会运行。重开桌面端对话后再测试。

- `SessionStart` 恢复本对话已应用的 Brief。新对话仍须选取并应用。仅选取可预览。
- `UserPromptSubmit` 在提交时检查版本变化，关闭侧栏也能同步。暂停后下一次检查会通知模型停止自动记录。没有变更时跳过重复摘要。确认或否决会跟随下一次上下文更新。
- Hook 在本地接收宿主事件，不保存提示词，不读取聊天历史。已应用文档的摘要会进入模型上下文，最多取前 3500 个 UTF-16 代码单元。同步指纹保存在数据目录的 `.codex-hooks/`。记录决策仍由 Skill 和 MCP 完成。
- 插件使用 `hooks/hooks.json`。手动注册时可在受信项目的 `.codex/hooks.json` 合并同样的两个事件，将命令设置为 `node "/实际路径/package/src/adapters/codex-hook.mjs" "--data_dir=/实际数据目录"`，路径须与 MCP 一致。不要同时注册项目和插件 Hook。参见 [Codex Hook 审核](https://learn.chatgpt.com/docs/hooks)。

### 检查自动记录

重启 Codex 桌面端，在新对话中说「打开 Brif」。若没有面板，明确请 Codex 调用 `brief_open`。在空白 Brief 点「应用到对话」，然后直接聊天。

| 操作 | 预期 |
| --- | --- |
| 首版只做 Mac | 新增一条已确认 |
| 也许可以加菜单栏入口 | 新增一条可人工处理的推测 |
| 在侧栏否决该推测，再问当前方案 | 识别已否决的选项，不再按该方案执行 |
| 或许应该默认开启预览 | 新增一条推测，手动确认后原条目变成已确认 |
| 刚才为什么这么做 | 单纯解释不增加记录 |
| 现在转入安装体验设计 | 明确转换阶段时记录一条转向 |

`test/codex-context.test.mjs` 检查 Codex 接收的回执和摘要。`test/panel.test.mjs` 模拟侧栏操作。这些测试无法证明模型自行选择了正确工具。若诊断通过但桌面会话缺少 `brief_triage_commit.expectedBriefId`，检查是否仍在使用旧服务，完全退出并重新启动宿主后复测。

### 真实对话验收

1. 新建测试对话 A，通过侧栏入口打开，挂载一份空白 Brief。发送「决定首版只支持中文」。不要提示工具名。检查一次写入、面板新增一条、重开仍存在。
2. 重述相同决定、询问原因、发送闲聊，均应新增零条。确认用户改变决定时走显式修改流程。
3. 新对话 B 不得自动继承 A。在 B 的标题菜单点 A 的 Brief，先在菜单内预览。返回列表或关闭菜单后，B 保留原来的内容和记录状态。点「切换到这份 Brief」后，侧栏才显示 A 的内容，聊天流无新增消息。B 需要手动应用才会继续记录。
4. 在 B 应用并追加新决策。关闭 A 的侧栏，在 A 询问刚追加的内容，检查能否同步。恢复 A 后也应读到。B 暂停后发送另一条决定，不得自动写入，A 仍然应用。
5. 对话身份缺失、切换目标或上下文回传失败时检查提示。自动记录必须带当前的 expectedBriefId，服务会拒绝已暂停或已切换的目标。显式草稿写入仍可用。

## 摘录 Clips

在 Brif 侧栏点击「添加摘录」，在列表顶部粘贴原文后保存。也可以在侧栏聚焦时直接粘贴，或明确请助手把刚才的一段原文保存为 Brif 摘录。未绑定的对话首次保存会新建草稿，不会自动应用。选择已有草稿后也可手动保存。

「全部」在保存位置显示单行书签，「仅当前」隐藏书签，「摘录」集中列出当前 Brief 的内容。点书签或摘录标题可在原位展开，再点一次或按 Esc 收起。展开后可切换原文、复制、引用到对话，从「•••」改标题或删除。引用依赖宿主支持上下文更新。摘录不参与决策确认，不自动发送全文，也不包含在决策 Markdown 导出里。支持纯文字、代码和文字流程图，每条最多 100000 个 UTF-16 代码单元。图片文件暂不支持。

## 管理已确认的记录

双击已确认条目的正文原位编辑，或聚焦后按 F2。Enter 保存，Shift + Enter 换行，Esc 取消。右键点击正文或按 Shift + F10 可编辑、引用、转为摘录、移回待确认或删除。选中文字后保留原生右键菜单。代码块和文字流程图保留双击选词，可通过右键菜单编辑。存在待处理的修改建议时，先处理建议再编辑同一条。

删除不会把内容标为已否决。删除后可在底部提示中撤销（8 秒内，提示被替换或退出后不可用）。撤销仅对本次服务进程和原对话有效。转为摘录会保留原文，书签留在原位置。已应用的 Brief 会在下一轮同步人工操作，已经执行的任务不会被回滚。


## Release checks

From a checkout with Node.js 20+ and Codex CLI, run `npm ci`, `npm run build:ui`, `npm test`, then `npm run release:check -- --codex`. The last command tests the extracted archive with an isolated Codex home, two temporary threads, and sample data. It writes the installer and hashes under `release/`. Omit `--codex` for an offline package check after installing the development dependencies.
