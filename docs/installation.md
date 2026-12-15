# Brif 安装、升级和验收

## Codex

以下命令中的 `brif-mcp` 可替换成 `node /实际解压路径/package/bin/brif-mcp.mjs`。在目标项目目录运行，插件按用户安装，项目目录影响 Skill 检查。Node.js 和 Codex CLI 必须能在 PATH 中找到。

| 命令 | 行为 |
| --- | --- |
| `brif-mcp install codex` | 安装本地插件并检查。相同版本可重复执行 |
| `brif-mcp doctor codex` | 检查 Hook 注册与信任状态、Skill 数量和内容、工具、侧栏声明与 HTML 版本。不发送对话，不添加决策 |
| `brif-mcp upgrade codex` | 从新包更新受管理的安装，保留上一版市场目录 |
| `brif-mcp uninstall codex` | 移除受管理的插件及市场注册，保留数据和本地安装源 |

- 插件源码位于 `$CODEX_HOME/brif-marketplace`，默认使用 `~/.codex` 作为 Codex 主目录。插件保存的 Brief 默认位于 `~/.brif`。安装器不会移动旧数据。诊断会启动服务，服务首次启动可能创建空白库和消费者登记。
- 手动安装用户先运行 `codex mcp get brif`，记录启动参数和实际数据目录。备份配置和数据。若已有自定义数据目录，优先保留原注册并更新它指向的包和项目 Skill。改用插件前先确认其数据路径，避免误以为旧记录丢失。不要同时保留两个同名 MCP 服务或两份启用的 brief Skill。
- 若诊断提示开关未确认，先运行 `codex features list`。在支持该实验功能的版本中，可自行选择 `codex features enable enable_mcp_apps`。更新后若仍在使用旧资源，重启桌面端并重新打开面板。诊断检查新启动的进程，旧窗口可能仍在使用上次加载的代码。
- Skill 发现失败时，在当前项目检查 `.agents/skills/brief`、用户技能目录和插件启用情况。保留用户编辑，再处理重复项。若安装中断，先检查 `codex mcp get brif`、`codex plugin marketplace list` 和诊断结果，避免直接删除数据。
- 若遇到 Storage busy，等待其他写入结束。发生进程崩溃时，先退出所有使用该库的宿主，备份库并核对报错中锁文件的 PID，确认没有写入进程后才移走遗留的 .lock 文件。锁适用于使用本版本协议的本地文件系统。不要让旧版进程或云端同步服务同时写同一个库。
- Antigravity 继续使用自带的插件清单、hooks 和 `PLUGIN_DATA`。手动打开而未获得身份时，使用宿主的 `/brief` 入口初始化对话。只有指向同一个数据目录才可以跨宿主接龙。通用 MCP 模式仍支持显式 workspace 或全局模式。

## 首次安装和升级后审核 Hook

在目标项目运行 Codex CLI，输入 `/hooks`。检查 Brif 的两项命令及来源，确认后分别信任。再执行 `brif-mcp doctor codex`，确认两项都显示 `trusted` 或 `managed`。仅通过数量检查代表已发现。若显示 `untrusted`、`modified` 或 `disabled`，对应的自动同步不会运行。重开桌面端对话后再测试。

- `SessionStart` 恢复本对话已应用的 Brief。新对话仍须选取并应用。仅选取可预览。
- `UserPromptSubmit` 在提交时检查版本变化，关闭侧栏也能同步。暂停后下一次检查会通知模型停止自动记录。没有变更时跳过重复摘要。两端的 Hook 独立读取本对话的人工操作，确认或否决会跟随下一次上下文更新。
- Hook 在本地接收宿主事件，不保存提示词，不读取聊天历史。已应用文档的摘要会进入模型上下文，最多取前 3500 个 UTF-16 代码单元。同步指纹保存在数据目录的 `.codex-hooks/`。记录决策仍由 Skill 和 MCP 完成。
- 插件使用 `hooks/hooks.json`。手动注册时可在受信项目的 `.codex/hooks.json` 合并同样的两个事件，将命令设置为 `node "/实际路径/package/src/adapters/codex-hook.mjs" "--data_dir=/实际数据目录"`，路径须与 MCP 一致。不要同时注册项目和插件 Hook。参见 [Codex Hook 审核](https://learn.chatgpt.com/docs/hooks)。

## 两端对照验收

在两个宿主各应用一份空白测试 Brief，使用相同输入。先观察侧栏，再检查执行结果。无需提示工具名。

| 操作 | 预期 |
| --- | --- |
| 首版只做 Mac | 新增一条已确认 |
| 也许可以加菜单栏入口 | 新增一条可人工处理的推测 |
| 在侧栏否决该推测，再问当前方案 | 识别已否决的选项，不再按该方案执行 |
| 或许应该默认开启预览 | 新增一条推测，手动确认后原条目变成已确认 |
| 刚才为什么这么做 | 单纯解释不增加记录 |
| 现在转入安装体验设计 | 明确转换阶段时记录一条转向 |

`test/host-parity.test.mjs` 对比相同数据下两端 Hook 的回执和摘要。`test/panel.test.mjs` 模拟侧栏操作。这些测试无法证明模型自行选择了正确工具。若诊断通过但桌面会话缺少 `brief_triage_commit.expectedBriefId`，检查是否仍在使用旧服务，完全退出并重新启动宿主后复测。

## 真实对话验收

1. 新建测试对话 A，通过侧栏入口打开，挂载一份空白 Brief。发送「决定首版只支持中文」。不要提示工具名。检查一次写入、面板新增一条、重开仍存在。
2. 重述相同决定、询问原因、发送闲聊，均应新增零条。确认用户改变决定时走显式修改流程。
3. 新对话 B 不得自动继承 A。在标题下拉菜单选择 A 的 Brief，原面板显示内容，聊天流无新增消息，B 默认未应用。
4. 在 B 应用并追加新决策。关闭 A 的侧栏，在 A 询问刚追加的内容，检查能否同步。恢复 A 后也应读到。B 暂停后发送另一条决定，不得自动写入，A 仍然应用。
5. 对话身份缺失、切换目标或上下文回传失败时检查提示。自动记录必须带当前的 expectedBriefId，服务会拒绝已暂停或已切换的目标。显式草稿写入仍可用。

## Codex lifecycle

Use `install codex`, `doctor codex`, `upgrade codex` or `uninstall codex` after the executable. Installation uses the local Codex marketplace and leaves data in place. Existing manual registrations must be reconciled separately. Check the original data directory and back it up before changing installation methods. The plugin defaults to `~/.brif`. Restart stale clients after updating. If available, experimental panels can be enabled separately with `codex features enable enable_mcp_apps`.

A successful diagnostic checks discovery in a new process. Verify the real panel and implicit capture separately. Attach a blank Brief, make one clear decision and verify one saved entry. Open another chat, select the same Brief without a chat prompt, apply it, append a decision and pause. The first chat should retain its attachment.

## 发布前检查

在源码仓库运行 `npm ci`、`npm run build:ui`、`npm test`。使用安装了 Codex CLI 的机器运行 `npm run release:check -- --codex`，它解压实际 npm 包，在临时目录注册插件，使用两条临时对话执行工具，验证独立暂停、重装、卸载保留数据和手动注册冲突。该检查不向模型发送自然语言。

`release/brif-mcp-*.tgz` 包含安装器和通用服务。推荐从这个包安装。`release/brif-codex-*.tgz` 是供已有市场管理流程使用的原生本地市场目录。二者选一个。手动管理市场时，在稳定路径解压后执行 `codex plugin marketplace add /实际路径/brif-codex` 和 `codex plugin add brif@brif-local`。手动安装不由上述安装器管理。请保留市场源文件并通过 Codex 管理升级和卸载。

## 摘录 Clips

在 Brif 侧栏点击「＋ 摘录」，粘贴原文后保存。也可以在侧栏聚焦时直接粘贴，或明确请助手把刚才的一段原文保存为 Brif 摘录。未绑定的对话首次保存会新建草稿，不会自动应用。选择已有草稿后也可手动保存。

「全部」在保存位置显示单行书签，「仅当前」隐藏书签，「摘录」集中列出当前 Brief 的内容。点开后可切换原文、改标题、复制、主动引用或删除。引用依赖宿主支持上下文更新。摘录不参与决策确认，不自动发送全文，也不包含在决策 Markdown 导出里。支持纯文字、代码和文字流程图，每条最多 100000 个 UTF-16 代码单元。图片文件暂不支持。

## 管理已确认的记录

双击已确认条目的正文原位编辑，或聚焦后按 F2。Enter 保存，Shift + Enter 换行，Esc 取消。右键点击正文或按 Shift + F10 可编辑、引用、转为摘录、移回待确认或删除。选中文字后保留原生右键菜单。代码块和文字流程图保留双击选词，可通过右键菜单编辑。存在待处理的修改建议时，先处理建议再编辑同一条。

删除不会把内容标为已否决。删除后可在底部提示中撤销（8 秒内，提示被替换或退出后不可用）。撤销仅对本次服务进程和原对话有效。转为摘录会保留原文，书签留在原位置。已应用的 Brief 会在下一轮同步人工操作，已经执行的任务不会被回滚。
