window.__ModuleLoader__.load({
  id: 'brif-dsh',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'brif-pane';
    const TAB_ID = 'brif-pane';
    const TAB_KIND = 'brif';
    const STATE_PATH = '/api/brif-pane/0.3.6/state';
    const ACTION_PATH = '/api/brif-pane/0.3.6/action';
    const POLL_MS = 2000;
    const LANG_KEY = 'brif-pane.lang';

    const WHEN_OPTIONS = {
      zh: ['工具界面', '原型 / 视觉预览', '产品探索', '所有项目'],
      en: ['Tool surface', 'Prototype / visual preview', 'Product exploration', 'Any project'],
    };

    const zh = {
      'type.label': 'brif 决策',
      'guide.description': '查看并处理当前决策流与规则库',
      'nav.rules': '规则库',
      'state.loading': '正在读取 brif 数据…',
      'state.unavailable': '还没有 brif 数据',
      'state.unavailableHint': '在对话里让 agent 用一次 mcp__brif__ 工具，这里就会出现内容。',
      'state.error': '读取失败',
      'state.retry': '重试',
      'filter.all': '全部',
      'filter.active': '生效中',
      'pending': '项待定',
      'tag.assumed': '假设',
      'tag.rules': '规则',
      'tag.diff': '建议修改',
      'tag.question': '待决策',
      'act.confirm': '确认',
      'act.drop': '排除',
      'act.apply': '应用',
      'act.discard': '忽略',
      'act.resolve': '确定',
      'act.export': '导出',
      'act.detach': '取消应用',
      'act.attach': '应用到对话',
      'act.retire': '暂停',
      'act.enable': '启用',
      'act.override': '例外',
      'act.cancel': '取消',
      'act.save': '保存',
      'ov.placeholder': '填写例外说明（必填）',
      'ov.required': '必须填写说明才能跳过该规则',
      'ov.audit': '例外：',
      'stop.titlePh': '输入规则，例如：工具界面不要放 hero',
      'stop.whyPh': '理由（可选）',
      'stop.save': '添加规则',
      'stop.delete': '删除',
      'stop.confirmDel': '确认删除',
      'stop.noWhy': '暂无理由',
      'stop.active': '已启用',
      'stop.retired': '已暂停',
      'act.restore': '恢复',
      'act.add': '添加',
      'act.answerPlaceholder': '输入决定…',
      'act.failed': '操作失败',
      'status.attached': '已在对话中生效',
      'status.draft': '草稿',
      'reason': '原因',
      'override': '例外',
      'empty': '还没有条目',
      'menu.new': '新建 brif',
      'menu.rename': '修改名称',
      'menu.select': '切换 brif',
      'menu.newTitle': '新 brif',
      'sess.title': '这个对话还没有 brif',
      'sess.hint': '为它新建一份，或打开已有的接着用。',
      'sess.create': '为这个对话新建',
      'sess.open': '打开已有',
      'rules.empty': '规则库还是空的',
      'rules.addTitle': '新规则内容',
      'rules.addWhen': '适用场景（可选）',
      'rules.hint': '新增与停用会直接写入 brif 的规则库。',
    };

    const en = {
      'type.label': 'brif decisions',
      'guide.description': 'Read and act on the decision stream and rules',
      'nav.rules': 'Rules',
      'state.loading': 'Reading brif data…',
      'state.unavailable': 'No brif data yet',
      'state.unavailableHint': 'Once the agent uses an mcp__brif__ tool, its content appears here.',
      'state.error': 'Read failed',
      'state.retry': 'Retry',
      'filter.all': 'All',
      'filter.active': 'Active',
      'pending': 'Pending',
      'tag.assumed': 'Assumed',
      'tag.rules': 'Rules',
      'tag.diff': 'Suggested edit',
      'tag.question': 'Open decision',
      'act.confirm': 'Confirm',
      'act.drop': 'Drop',
      'act.apply': 'Apply',
      'act.discard': 'Discard',
      'act.resolve': 'Resolve',
      'act.export': 'Export',
      'act.detach': 'Detach',
      'act.attach': 'Attach',
      'act.retire': 'Pause',
      'act.enable': 'Enable',
      'act.override': 'Override',
      'act.cancel': 'Cancel',
      'act.save': 'Save',
      'ov.placeholder': 'Override reason (required)',
      'ov.required': 'A reason is required to override this rule.',
      'ov.audit': 'Override: ',
      'stop.titlePh': 'Add a rule… e.g. Never add a hero to a tool surface',
      'stop.whyPh': 'Rationale (optional)',
      'stop.save': 'Add rule',
      'stop.delete': 'Delete',
      'stop.confirmDel': 'Confirm',
      'stop.noWhy': 'No rationale',
      'stop.active': 'Active',
      'stop.retired': 'Paused',
      'act.restore': 'Restore',
      'act.add': 'Add',
      'act.answerPlaceholder': 'Type the decision…',
      'act.failed': 'Action failed',
      'status.attached': 'Active in chat',
      'status.draft': 'Draft',
      'reason': 'Reason',
      'override': 'Override',
      'empty': 'No entries yet',
      'menu.new': 'New brief',
      'sess.title': 'No brief for this conversation',
      'sess.hint': 'Create one for this chat, or open an existing brief.',
      'sess.create': 'Create for this chat',
      'sess.open': 'Open existing',
      'menu.rename': 'Rename',
      'menu.select': 'Switch brief',
      'menu.newTitle': 'New brief',
      'rules.empty': 'The rules library is empty',
      'rules.addTitle': 'Rule text',
      'rules.addWhen': 'When it applies (optional)',
      'rules.hint': 'Adding and retiring write straight to the brif rules library.',
    };

    // Ported from brif's ui/src/styles.css. Geometry and state tints follow brif;
    // color roles resolve through DSH theme aliases so the pane follows the host theme.
    const CSS = `
.bp-empty{gap:10px}
.bp-empty-hint{font-size:12px;line-height:1.5;max-width:260px;opacity:.75}
.bp-empty-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}
.bp-btn{border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));background:transparent;color:var(--dsw-alias-label-primary,inherit);border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer}
.bp-btn-primary{border-color:var(--dsw-alias-link,#3b82f6);color:var(--dsw-alias-link,#3b82f6)}
.bp-btn:disabled{opacity:.5;cursor:default}
.bp-root{--bp-pos:var(--dsw-alias-state-success-primary,#157A4B);--bp-ask:var(--dsw-alias-state-warn-primary,#A16207);--bp-kill:var(--dsw-alias-state-error-primary,#B42318);--bp-warn:color-mix(in oklab,#C2410C 72%,var(--dsw-alias-label-primary,#111318));--bp-blue:var(--dsw-alias-link,#1D4ED8);display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,inherit);font-family:inherit;-webkit-font-smoothing:antialiased}
.bp-head{position:relative;flex-shrink:0;padding:10px 16px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14))}
.bp-title-row{display:flex;align-items:center;gap:6px;min-height:26px}
.bp-logo{width:16px;height:16px;flex-shrink:0;color:var(--dsw-alias-label-primary,inherit);display:block;margin-right:2px}
.bp-title-btn{appearance:none;border:none;background:transparent;color:inherit;font:inherit;display:flex;align-items:center;gap:4px;padding:2px 4px;border-radius:6px;cursor:pointer;flex:1;min-width:0}
.bp-title-btn:hover{background:var(--dsw-alias-bg-l1,rgba(128,128,128,.08))}
.bp-title{font-size:13.5px;font-weight:600;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.bp-chev{width:11px;height:11px;flex-shrink:0;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.7))}
.bp-rename{flex:1;min-width:0;font:inherit;font-size:13.5px;font-weight:600;padding:1px 6px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:transparent;color:inherit}
.bp-rename:focus-visible{outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--bp-blue) 40%,transparent)}
.bp-pending{appearance:none;border:1px solid color-mix(in srgb,var(--bp-ask) 34%,transparent);background:color-mix(in srgb,var(--bp-ask) 8%,transparent);color:var(--bp-ask);font-size:10.5px;font-weight:600;padding:2px 9px;border-radius:999px;cursor:pointer;white-space:nowrap;font-variant-numeric:tabular-nums}
.bp-pending:hover{filter:brightness(.96)}
.bp-nav{appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.9));font-size:11.5px;font-weight:500;padding:2px 5px;border-radius:5px;cursor:pointer;white-space:nowrap;flex-shrink:0}
.bp-nav:hover{color:var(--dsw-alias-label-primary,inherit);background:var(--dsw-alias-bg-l1,rgba(128,128,128,.08))}
.bp-nav.on{color:var(--dsw-alias-label-primary,inherit);background:var(--dsw-alias-bg-l1,rgba(128,128,128,.12))}
.bp-menu-mask{position:fixed;inset:0;z-index:15}
.bp-menu{position:absolute;left:12px;right:12px;top:calc(100% - 4px);z-index:20;background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,#fff));border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));border-radius:9px;box-shadow:0 8px 24px rgba(15,23,42,.14);padding:4px;max-height:320px;overflow:auto}
.bp-menu-item{appearance:none;border:none;background:transparent;width:100%;text-align:left;font:inherit;font-size:12px;color:inherit;padding:6px 8px;border-radius:6px;cursor:pointer;display:flex;align-items:center;gap:7px}
.bp-menu-item:hover{background:var(--dsw-alias-bg-l1,rgba(128,128,128,.1))}
.bp-menu-item.on{font-weight:600}
.bp-menu-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.7));margin-left:auto}
.bp-menu-sep{height:1px;margin:4px 6px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.bp-menu-head{font-size:10px;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.7));padding:4px 8px 2px}
.bp-filter-row{display:flex;align-items:center;gap:10px;min-height:26px;margin-top:6px}
.bp-seg{display:inline-flex;padding:2px;background:var(--dsw-alias-bg-l1,rgba(128,128,128,.08));border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14));border-radius:7px;gap:2px;flex-shrink:0}
.bp-seg-btn{appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.9));font-size:11.5px;font-weight:500;padding:3px 10px;border-radius:5px;cursor:pointer;white-space:nowrap}
.bp-seg-btn:hover{color:var(--dsw-alias-label-primary,inherit)}
.bp-seg-btn.on{background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,inherit);box-shadow:0 1px 2px rgba(15,23,42,.08)}
.bp-counts{display:inline-flex;align-items:center;gap:8px;font-size:10.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.7))}
.bp-count{display:inline-flex;align-items:center;gap:2px}
.bp-count.established{color:var(--bp-pos)}
.bp-count.assumed{color:var(--bp-ask)}
.bp-count.killed{color:var(--bp-kill)}
.bp-lang{margin-left:auto;display:inline-flex;padding:2px;background:var(--dsw-alias-bg-l1,rgba(128,128,128,.08));border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14));border-radius:7px;gap:2px;flex-shrink:0}
.bp-lang-btn{appearance:none;border:none;background:transparent;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.75));font-size:10.5px;font-weight:600;padding:2px 6px;border-radius:5px;cursor:pointer;line-height:1.4}
.bp-lang-btn.on{background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,inherit);box-shadow:0 1px 2px rgba(15,23,42,.08)}
.bp-rail{flex:1;min-height:0;overflow-y:auto;padding:12px 16px 24px}
.bp-list{position:relative;display:flex;flex-direction:column}
.bp-list::before{content:"";position:absolute;left:9.5px;top:19px;bottom:19px;width:1px;background:var(--dsw-alias-border-l2,rgba(128,128,128,.22))}
.bp-commit{position:relative;display:grid;grid-template-columns:20px 1fr;gap:11px;align-items:start;padding:9px 0;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.12))}
.bp-commit:last-child{border-bottom:none}
.bp-marker{position:relative;z-index:1;width:20px;height:20px;border-radius:5px;display:flex;align-items:center;justify-content:center;margin-top:1px;border:1px solid transparent;background:var(--dsw-alias-bg-base,transparent);font-size:11px;font-weight:700;line-height:1}
.bp-marker.established{color:var(--bp-pos);border-color:color-mix(in srgb,var(--bp-pos) 30%,transparent);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,transparent))}
.bp-marker.assumed{color:var(--bp-ask);border-color:color-mix(in srgb,var(--bp-ask) 34%,transparent);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,transparent))}
.bp-marker.killed{color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.6));border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--dsw-alias-bg-base,transparent)}
.bp-marker.guardrail{color:var(--bp-warn);border-color:color-mix(in srgb,var(--bp-warn) 34%,transparent);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,transparent))}
.bp-marker.diff{color:var(--bp-blue);border-color:color-mix(in srgb,var(--bp-blue) 30%,transparent);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,transparent))}
.bp-body{min-width:0}
.bp-turn{padding:14px 0 2px;border-top:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));margin-top:6px}
.bp-turn-text{font-size:11.5px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.95));display:flex;gap:4px;align-items:baseline}
.bp-turn-mark{color:var(--bp-blue);font-size:11px}
.bp-turn-reason{margin-top:3px;padding-left:16px;font-size:10.5px;line-height:1.4;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.7))}
.bp-text{margin:0;font-size:12.5px;line-height:1.5;word-break:break-word;color:var(--dsw-alias-label-primary,inherit)}
.bp-text.muted{color:var(--dsw-alias-label-secondary,rgba(128,128,128,.95));text-decoration:line-through;text-decoration-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.6))}
.bp-shift{display:flex;align-items:flex-start;gap:5px;margin-top:4px;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-primary,inherit)}
.bp-shift svg{width:12px;height:12px;margin-top:2px;color:var(--bp-pos);flex-shrink:0}
.bp-reason{margin-top:5px;padding:3px 0 2px 9px;border-left:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));font-size:11.5px;line-height:1.45;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.95))}
.bp-callout{background:color-mix(in srgb,var(--bp-accent) 7%,transparent);border-left:2px solid var(--bp-accent);border-radius:0 7px 7px 0;padding:8px 11px}
.bp-callout.assumed{--bp-accent:var(--bp-ask)}
.bp-callout.diff{--bp-accent:var(--bp-blue)}
.bp-callout.guardrail{--bp-accent:var(--bp-warn);padding:7px 11px 5px}
.bp-callout.question{--bp-accent:var(--bp-blue)}
.bp-tag{display:inline-block;font-size:10.5px;font-weight:600;margin-bottom:3px;color:var(--bp-accent)}
.bp-triage{margin-top:8px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.bp-mini{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,transparent));color:var(--dsw-alias-label-primary,inherit);border-radius:6px;padding:4px 10px;font-size:11px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.bp-mini:disabled{opacity:.5;cursor:not-allowed}
.bp-mini.confirm{border-color:color-mix(in srgb,var(--bp-pos) 34%,transparent);color:var(--bp-pos)}
.bp-mini.confirm:hover:not(:disabled){background:color-mix(in srgb,var(--bp-pos) 8%,transparent)}
.bp-mini.kill{border-color:color-mix(in srgb,var(--bp-kill) 30%,transparent);color:var(--bp-kill)}
.bp-mini.kill:hover:not(:disabled){background:color-mix(in srgb,var(--bp-kill) 7%,transparent)}
.bp-mini.primary{border-color:color-mix(in srgb,var(--bp-blue) 34%,transparent);color:var(--bp-blue)}
.bp-mini.primary:hover:not(:disabled){background:color-mix(in srgb,var(--bp-blue) 8%,transparent)}
.bp-diff-lines{display:flex;flex-direction:column;gap:3px;font-size:12px;line-height:1.45}
.bp-diff-lines del{color:var(--bp-kill);text-decoration:line-through}
.bp-diff-lines ins{color:var(--bp-pos);text-decoration:none;font-weight:500}
.bp-opt-list{margin-top:8px;display:flex;flex-direction:column;gap:5px}
.bp-answer{display:flex;gap:6px;margin-top:8px}
.bp-answer input{flex:1;min-width:0;font:inherit;font-size:11.5px;padding:4px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:inherit}
.bp-answer input:focus-visible{outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--bp-blue) 40%,transparent)}
.bp-rule-list{display:flex;flex-direction:column}
.bp-rule{padding:5px 0;border-top:1px solid color-mix(in srgb,var(--bp-warn) 22%,transparent)}
.bp-rule:first-child{border-top:none;padding-top:1px}
.bp-rule-text{font-size:12px;line-height:1.48;word-break:break-word}
.bp-rule.off .bp-rule-text{text-decoration:line-through;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.6))}
.bp-rule-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.7));margin-top:2px}
.bp-rule-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.bp-ov-btn{appearance:none;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.7));font-size:10.5px;font-weight:500;padding:1px 6px;border-radius:4px;cursor:pointer;white-space:nowrap;flex-shrink:0}
.bp-ov-btn:hover{color:var(--bp-warn);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,transparent));border-color:color-mix(in srgb,var(--bp-warn) 34%,transparent)}
.bp-ov-btn.on{color:var(--dsw-alias-label-secondary,rgba(128,128,128,.9));border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.2))}
.bp-rule.overridden .bp-rule-text{text-decoration:line-through;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.6))}
.bp-ov-form{display:flex;gap:5px;margin-top:6px}
.bp-ov-form input{flex:1;min-width:0;font:inherit;font-size:11px;padding:3px 7px;border-radius:5px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:transparent;color:inherit}
.bp-ov-form input.invalid{border-color:var(--bp-kill)}
.bp-ov-form input:focus-visible{outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--bp-warn) 35%,transparent)}
.bp-ov-err{margin-top:4px;font-size:10.5px;color:var(--bp-kill)}
.bp-ov-audit{margin-top:3px;font-size:10.5px;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.75))}
.bp-select{font:inherit;font-size:11.5px;padding:5px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base,#fff));color:inherit}
.bp-rules-view{display:flex;flex-direction:column;gap:10px}
.bp-rule-row{border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));border-radius:8px;padding:8px 10px;display:flex;align-items:flex-start;gap:10px}
.bp-rule-row .bp-rule-text{flex:1;min-width:0}
.bp-rule-row.off{opacity:.7}
.bp-form{display:flex;flex-direction:column;gap:6px;border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.3));border-radius:8px;padding:10px}
.bp-form input{font:inherit;font-size:11.5px;padding:5px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:inherit}
.bp-form input:focus-visible{outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--bp-blue) 40%,transparent)}
.bp-form-actions{display:flex;justify-content:flex-end;gap:6px}
.bp-hint{font-size:10.5px;color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.7));line-height:1.45}
.bp-foot{flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 16px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14));font-size:11px}
.bp-status{color:var(--dsw-alias-label-secondary,rgba(128,128,128,.95));display:inline-flex;align-items:center;gap:5px}
.bp-status.attached{color:var(--bp-pos)}
.bp-dot{width:5px;height:5px;border-radius:50%;background:currentColor;display:block}
.bp-foot-actions{display:inline-flex;gap:6px}
.bp-center{padding:24px 16px;font-size:12.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.95))}
.bp-center b{display:block;margin-bottom:6px;font-size:13px;color:var(--dsw-alias-label-primary,inherit)}
.bp-err{margin:8px 0 0;font-size:11.5px;color:var(--bp-kill);word-break:break-word}
`;

    const LOGO = h(
      'svg',
      { className: 'bp-logo', viewBox: '0 0 64 64', 'aria-hidden': true },
      h(
        'g',
        { transform: 'translate(14 4)', fill: 'currentColor', shapeRendering: 'crispEdges' },
        [
          [0, 0], [0, 8], [0, 16], [0, 24], [12, 20], [20, 20], [28, 28], [28, 36],
          [20, 48], [12, 48], [0, 32], [0, 40], [0, 48], [14, 34],
        ].map(([x, y], i) => h('rect', { key: i, x, y, width: 8, height: 8 })),
        [
          [8, 24], [8, 28], [24, 28], [24, 44], [8, 48], [8, 44], [28, 24], [28, 44], [32, 44], [28, 48],
        ].map(([x, y], i) => h('rect', { key: `s${i}`, x, y, width: 4, height: 4 })),
      ),
    );

    function ShiftArrow() {
      return h(
        'svg',
        { viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 3v5a3 3 0 0 0 3 3h6', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
        h('path', {
          d: 'M9.5 8.5 12.5 11l-3 2.5',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      );
    }

    function Chevron() {
      return h(
        'svg',
        { className: 'bp-chev', viewBox: '0 0 12 12', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 4.5 6 7.5 9 4.5', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
      );
    }

    function readStoredLang() {
      try {
        const value = window.localStorage.getItem(LANG_KEY);
        if (value === 'zh' || value === 'en') return value;
      } catch {
        /* storage unavailable */
      }
      const nav = typeof navigator !== 'undefined' && navigator.language ? navigator.language : '';
      return nav.toLowerCase().startsWith('zh') ? 'zh' : 'en';
    }

    function BrifBody(props) {
      const [lang, setLang] = React.useState(readStoredLang);
      const [state, setState] = React.useState(null);
      const [error, setError] = React.useState(null);
      const [busy, setBusy] = React.useState(null);
      const [actionError, setActionError] = React.useState(null);
      const [nonce, setNonce] = React.useState(0);
      const [answer, setAnswer] = React.useState('');
      const [filter, setFilter] = React.useState('all');
      const [view, setView] = React.useState('decisions');
      const [menuOpen, setMenuOpen] = React.useState(false);
      const [renaming, setRenaming] = React.useState(false);
      const [draftTitle, setDraftTitle] = React.useState('');
      const [ruleTitle, setRuleTitle] = React.useState('');
      const [ruleWhy, setRuleWhy] = React.useState('');
      const [overridingId, setOverridingId] = React.useState(null);
      const [overrideReason, setOverrideReason] = React.useState('');
      const [overrideErrId, setOverrideErrId] = React.useState(null);
      const [deleteConfirmId, setDeleteConfirmId] = React.useState(null);
      const [ruleWhen, setRuleWhen] = React.useState('');

      const sessionId = props && props.sessionId ? String(props.sessionId) : '';
      const dict = lang === 'zh' ? zh : en;
      const tr = (key, fallback) => dict[key] ?? fallback ?? en[key] ?? key;

      React.useEffect(() => {
        try {
          window.localStorage.setItem(LANG_KEY, lang);
        } catch {
          /* storage unavailable */
        }
      }, [lang]);

      const disabled0 = busy !== null;

      const read = React.useCallback(async () => {
        const url = sessionId ? `${STATE_PATH}?sessionId=${encodeURIComponent(sessionId)}` : STATE_PATH;
        const res = await fetch(url, { headers: { accept: 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      }, [sessionId]);

      React.useEffect(() => {
        let alive = true;
        const load = async () => {
          try {
            const json = await read();
            if (!alive) return;
            setState(json);
            setError(null);
          } catch (e) {
            if (alive) setError(e && e.message ? e.message : String(e));
          }
        };
        load();
        const timer = setInterval(load, POLL_MS);
        return () => {
          alive = false;
          clearInterval(timer);
        };
      }, [nonce, read]);

      const act = async (payload, key) => {
        if (busy) return;
        setBusy(key);
        setActionError(null);
        try {
          const res = await fetch(ACTION_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...payload, sessionId }),
          });
          const json = await res.json();
          if (!res.ok || !json.ok) throw new Error(json.error ?? `request failed (HTTP ${res.status})`);
          setState(await read());
          return true;
        } catch (e) {
          setActionError(e && e.message ? e.message : String(e));
          return false;
        } finally {
          setBusy(null);
        }
      };

      const saveOverride = async (id) => {
        const reason = overrideReason.trim();
        if (!reason) {
          setOverrideErrId(id);
          return;
        }
        setOverrideErrId(null);
        setOverridingId(null);
        const ok = await act({ action: 'override_rule', id, reason }, `ov:${id}`);
        if (ok) setOverrideReason('');
      };

      const whenOptions = WHEN_OPTIONS[lang] || WHEN_OPTIONS.en;

      const commitRename = async () => {
        if (!renaming) return;
        const next = draftTitle.trim();
        setRenaming(false);
        if (!next || !state) return;
        if (next === state.brief.title) return;
        await act({ action: 'rename', title: next }, 'rename');
      };

      const style = h('style', { key: 'css', dangerouslySetInnerHTML: { __html: CSS } });

      if (error && !state) {
        return h(
          React.Fragment,
          null,
          style,
          h(
            'div',
            { className: 'bp-root' },
            h(
              'div',
              { className: 'bp-center' },
              h('b', null, tr('state.error')),
              h('div', null, error),
              h(
                'button',
                { type: 'button', className: 'bp-mini', style: { marginTop: 10 }, onClick: () => setNonce((n) => n + 1) },
                tr('state.retry'),
              ),
            ),
          ),
        );
      }

      if (!state) {
        return h(React.Fragment, null, style, h('div', { className: 'bp-root' }, h('div', { className: 'bp-center' }, tr('state.loading'))));
      }

      if (!state.available) {
        return h(
          React.Fragment,
          null,
          style,
          h(
            'div',
            { className: 'bp-root' },
            h('div', { className: 'bp-center' }, h('b', null, tr('state.unavailable')), h('div', null, tr('state.unavailableHint'))),
          ),
        );
      }

      const brief = state.brief;
      if (!brief) {
        // Unbound conversation: never show another chat's ledger, offer an explicit choice.
        return h(
          'div',
          { className: 'bp-root' },
          h(
            'div',
            { className: 'bp-center bp-empty' },
            h('b', null, tr('sess.title')),
            h('div', { className: 'bp-empty-hint' }, tr('sess.hint')),
            h(
              'div',
              { className: 'bp-empty-actions' },
              h(
                'button',
                {
                  className: 'bp-btn bp-btn-primary',
                  disabled: disabled0,
                  onClick: () => act({ action: 'create_brief', title: tr('menu.newTitle') }, 'create'),
                },
                tr('sess.create'),
              ),
              state.suggestedBrief
                ? h(
                    'button',
                    {
                      className: 'bp-btn',
                      disabled: disabled0,
                      onClick: () => act({ action: 'select_brief', id: state.suggestedBrief.id }, 'open'),
                    },
                    `${tr('sess.open')}：${state.suggestedBrief.title}`,
                  )
                : null,
            ),
          ),
        );
      }
      const allCommits = brief.commits || [];
      const commits = allCommits.filter((c) => filter === 'all' || c.type !== 'killed');
      const assumed = allCommits.filter((c) => c.type === 'assumed' && !c.supersededBy);
      const confirmed = allCommits.filter((c) => c.type === 'established');
      const dropped = allCommits.filter((c) => c.type === 'killed');
      const allRules = state.rules || [];
      const rules = allRules.filter((r) => filter === 'all' || r.status === 'active');
      const activeRules = allRules.filter((r) => r.status === 'active');
      const disabled = busy !== null;
      const attached = brief.status === 'attached';

      const nodes = [];

      if (brief.openQuestion) {
        nodes.push(
          h(
            'div',
            { className: 'bp-commit', key: 'q' },
            h('div', { className: 'bp-marker diff' }, '?'),
            h(
              'div',
              { className: 'bp-body' },
              h(
                'div',
                { className: 'bp-callout question' },
                h('span', { className: 'bp-tag' }, tr('tag.question')),
                h('p', { className: 'bp-text', style: { margin: 0 } }, brief.openQuestion.text),
                brief.openQuestion.options.length
                  ? h(
                      'div',
                      { className: 'bp-opt-list' },
                      brief.openQuestion.options.map((option, i) =>
                        h(
                          'button',
                          {
                            key: i,
                            type: 'button',
                            className: 'bp-mini',
                            disabled,
                            style: { justifyContent: 'flex-start', textAlign: 'left' },
                            onClick: () => act({ action: 'resolve_question', answer: option }, `r${i}`),
                          },
                          option,
                        ),
                      ),
                    )
                  : h(
                      'div',
                      { className: 'bp-answer' },
                      h('input', {
                        value: answer,
                        placeholder: tr('act.answerPlaceholder'),
                        onChange: (e) => setAnswer(e.target.value),
                      }),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'bp-mini primary',
                          disabled: disabled || answer.trim() === '',
                          onClick: () => act({ action: 'resolve_question', answer: answer.trim() }, 'r'),
                        },
                        tr('act.resolve'),
                      ),
                    ),
              ),
            ),
          ),
        );
      }

      if (brief.pendingDiff) {
        nodes.push(
          h(
            'div',
            { className: 'bp-commit', key: 'd' },
            h('div', { className: 'bp-marker diff' }, '±'),
            h(
              'div',
              { className: 'bp-body' },
              h(
                'div',
                { className: 'bp-callout diff' },
                h('span', { className: 'bp-tag' }, tr('tag.diff')),
                h(
                  'div',
                  { className: 'bp-diff-lines' },
                  h('del', null, brief.pendingDiff.oldValue),
                  h('ins', null, brief.pendingDiff.newValue),
                ),
                h(
                  'div',
                  { className: 'bp-triage' },
                  h('button', { type: 'button', className: 'bp-mini confirm', disabled, onClick: () => act({ action: 'apply_diff' }, 'apply') }, tr('act.apply')),
                  h('button', { type: 'button', className: 'bp-mini kill', disabled, onClick: () => act({ action: 'discard_diff' }, 'discard') }, tr('act.discard')),
                ),
              ),
            ),
          ),
        );
      }

      commits.forEach((c, i) => {
        if (c.type === 'turn') {
          nodes.push(
            h(
              'div',
              { className: 'bp-turn', key: c.id || i },
              h('div', { className: 'bp-turn-text' }, h('span', { className: 'bp-turn-mark' }, '⟳ '), c.text),
              c.reason ? h('div', { className: 'bp-turn-reason' }, c.reason) : null,
            ),
          );
          return;
        }
        if (c.type === 'established') {
          nodes.push(
            h(
              'div',
              { className: 'bp-commit', key: c.id || i },
              h('div', { className: 'bp-marker established' }, '+'),
              h('div', { className: 'bp-body' }, h('p', { className: 'bp-text' }, c.text)),
            ),
          );
          return;
        }
        if (c.type === 'assumed') {
          nodes.push(
            h(
              'div',
              { className: 'bp-commit', key: c.id || i },
              h('div', { className: 'bp-marker assumed' }, '?'),
              h(
                'div',
                { className: 'bp-body' },
                h(
                  'div',
                  { className: 'bp-callout assumed' },
                  h('span', { className: 'bp-tag' }, tr('tag.assumed')),
                  h('p', { className: 'bp-text', style: { margin: 0 } }, c.text),
                  h(
                    'div',
                    { className: 'bp-triage' },
                    h(
                      'button',
                      { type: 'button', className: 'bp-mini confirm', disabled, onClick: () => act({ action: 'confirm', id: c.id }, `c:${c.id}`) },
                      `+ ${tr('act.confirm')}`,
                    ),
                    h(
                      'button',
                      { type: 'button', className: 'bp-mini kill', disabled, onClick: () => act({ action: 'kill', id: c.id }, `k:${c.id}`) },
                      `× ${tr('act.drop')}`,
                    ),
                  ),
                ),
              ),
            ),
          );
          return;
        }
        if (c.type === 'killed') {
          nodes.push(
            h(
              'div',
              { className: 'bp-commit', key: c.id || i },
              h('div', { className: 'bp-marker killed' }, '×'),
              h(
                'div',
                { className: 'bp-body' },
                h('p', { className: 'bp-text muted' }, c.text),
                c.shift ? h('div', { className: 'bp-shift' }, h(ShiftArrow, null), h('span', null, c.shift)) : null,
                c.reason ? h('div', { className: 'bp-reason' }, `${tr('reason')}: ${c.reason}`) : null,
              ),
            ),
          );
        }
      });

      if (activeRules.length) {
        nodes.push(
          h(
            'div',
            { className: 'bp-commit', key: 'rules', style: { borderBottom: 'none' } },
            h('div', { className: 'bp-marker guardrail' }, '!'),
            h(
              'div',
              { className: 'bp-body' },
              h(
                'div',
                { className: 'bp-callout guardrail' },
                h('span', { className: 'bp-tag' }, tr('tag.rules')),
                h(
                  'div',
                  { className: 'bp-rule-list' },
                  activeRules.map((r) => {
                    const override = state.overrides && state.overrides[r.id];
                    const editing = overridingId === r.id && !override;
                    return h(
                      'div',
                      { key: r.id, className: `bp-rule${override ? ' overridden' : ''}${editing ? ' editing' : ''}` },
                      h(
                        'div',
                        { className: 'bp-rule-top' },
                        h('span', { className: 'bp-rule-text' }, r.title),
                        override
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'bp-ov-btn on',
                                disabled,
                                onClick: () => act({ action: 'restore_override', id: r.id }, `ovr:${r.id}`),
                              },
                              tr('act.restore'),
                            )
                          : h(
                              'button',
                              {
                                type: 'button',
                                className: 'bp-ov-btn',
                                onClick: () => {
                                  setOverrideErrId(null);
                                  setOverrideReason('');
                                  setOverridingId((cur) => (cur === r.id ? null : r.id));
                                },
                              },
                              editing ? tr('act.cancel') : tr('act.override'),
                            ),
                      ),
                      editing
                        ? h(
                            'div',
                            { className: 'bp-ov-form' },
                            h('input', {
                              value: overrideReason,
                              autoFocus: true,
                              placeholder: tr('ov.placeholder'),
                              className: overrideErrId === r.id ? 'invalid' : undefined,
                              onChange: (e) => setOverrideReason(e.target.value),
                              onKeyDown: (e) => {
                                if (e.key === 'Enter') saveOverride(r.id);
                                if (e.key === 'Escape') setOverridingId(null);
                              },
                            }),
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'bp-mini kill',
                                disabled,
                                onClick: () => saveOverride(r.id),
                              },
                              tr('act.save'),
                            ),
                          )
                        : null,
                      overrideErrId === r.id ? h('div', { className: 'bp-ov-err' }, tr('ov.required')) : null,
                      override ? h('div', { className: 'bp-ov-audit' }, `${tr('ov.audit')}${override.reason}`) : null,
                    );
                  }),
                ),
              ),
            ),
          ),
        );
      }

      if (nodes.length === 0) nodes.push(h('div', { className: 'bp-center', key: 'empty' }, tr('empty')));

      const rulesView = h(
        'div',
        { className: 'bp-rules-view' },
        allRules.length === 0
          ? h('div', { className: 'bp-hint' }, tr('rules.empty'))
          : allRules.map((r) => {
              const active = r.status === 'active';
              const confirming = deleteConfirmId === r.id;
              const override = state.overrides && state.overrides[r.id];
              return h(
                'div',
                { key: r.id, className: `bp-rule-row${active ? '' : ' off'}` },
                h(
                  'div',
                  { style: { flex: 1, minWidth: 0 } },
                  h('div', { className: 'bp-rule-text' }, r.title),
                  h(
                    'div',
                    { className: 'bp-rule-meta' },
                    [
                      r.why || tr('stop.noWhy'),
                      active ? tr('stop.active') : tr('stop.retired'),
                      override ? `${tr('ov.audit')}${override.reason}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  ),
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: 5, flexShrink: 0 } },
                  confirming
                    ? [
                        h(
                          'button',
                          {
                            key: 'd',
                            type: 'button',
                            className: 'bp-mini kill',
                            disabled,
                            onClick: () => {
                              setDeleteConfirmId(null);
                              act({ action: 'delete_rule', id: r.id }, `del:${r.id}`);
                            },
                          },
                          tr('stop.confirmDel'),
                        ),
                        h(
                          'button',
                          { key: 'c', type: 'button', className: 'bp-mini', onClick: () => setDeleteConfirmId(null) },
                          tr('act.cancel'),
                        ),
                      ]
                    : [
                        h(
                          'button',
                          {
                            key: 't',
                            type: 'button',
                            className: 'bp-mini',
                            disabled,
                            onClick: () =>
                              act({ action: active ? 'retire_rule' : 'restore_rule', id: r.id }, `rule:${r.id}`),
                          },
                          active ? tr('act.retire') : tr('act.enable'),
                        ),
                        h(
                          'button',
                          {
                            key: 'x',
                            type: 'button',
                            className: 'bp-mini kill',
                            disabled,
                            onClick: () => setDeleteConfirmId(r.id),
                          },
                          tr('stop.delete'),
                        ),
                      ],
                ),
              );
            }),
        h(
          'div',
          { className: 'bp-form' },
          h('input', {
            value: ruleTitle,
            placeholder: tr('stop.titlePh'),
            onChange: (e) => setRuleTitle(e.target.value),
          }),
          h('input', {
            value: ruleWhy,
            placeholder: tr('stop.whyPh'),
            onChange: (e) => setRuleWhy(e.target.value),
          }),
          h(
            'select',
            {
              className: 'bp-select',
              value: ruleWhen || whenOptions[0],
              onChange: (e) => setRuleWhen(e.target.value),
            },
            whenOptions.map((o) => h('option', { key: o, value: o }, o)),
          ),
          h(
            'div',
            { className: 'bp-form-actions' },
            h(
              'button',
              {
                type: 'button',
                className: 'bp-mini primary',
                disabled: disabled || ruleTitle.trim() === '',
                onClick: async () => {
                  const ok = await act(
                    {
                      action: 'add_rule',
                      title: ruleTitle.trim(),
                      why: ruleWhy.trim(),
                      when: ruleWhen || whenOptions[0],
                    },
                    'add_rule',
                  );
                  if (ok) {
                    setRuleTitle('');
                    setRuleWhy('');
                  }
                },
              },
              tr('stop.save'),
            ),
          ),
          h('div', { className: 'bp-hint' }, tr('rules.hint')),
        ),
      );

      const menu = menuOpen
        ? h(
            React.Fragment,
            null,
            h('div', { className: 'bp-menu-mask', onClick: () => setMenuOpen(false) }),
            h(
              'div',
              { className: 'bp-menu' },
              h('div', { className: 'bp-menu-head' }, tr('menu.select')),
              (state.briefs || []).map((b) =>
                h(
                  'button',
                  {
                    key: b.id,
                    type: 'button',
                    className: `bp-menu-item${b.id === brief.id ? ' on' : ''}`,
                    onClick: async () => {
                      setMenuOpen(false);
                      if (b.id !== brief.id) await act({ action: 'select_brief', id: b.id }, `sel:${b.id}`);
                    },
                  },
                  h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, b.title),
                  h('span', { className: 'bp-menu-meta' }, b.status === 'attached' ? tr('status.attached') : tr('status.draft')),
                ),
              ),
              h('div', { className: 'bp-menu-sep' }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'bp-menu-item',
                  onClick: async () => {
                    setMenuOpen(false);
                    await act({ action: 'create_brief', title: tr('menu.newTitle') }, 'create');
                  },
                },
                `+ ${tr('menu.new')}`,
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'bp-menu-item',
                  onClick: () => {
                    setMenuOpen(false);
                    setDraftTitle(brief.title);
                    setRenaming(true);
                  },
                },
                tr('menu.rename'),
              ),
            ),
          )
        : null;

      return h(
        React.Fragment,
        null,
        style,
        h(
          'div',
          { className: 'bp-root' },
          h(
            'div',
            { className: 'bp-head' },
            h(
              'div',
              { className: 'bp-title-row' },
              LOGO,
              renaming
                ? h('input', {
                    className: 'bp-rename',
                    value: draftTitle,
                    autoFocus: true,
                    onChange: (e) => setDraftTitle(e.target.value),
                    onKeyDown: (e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setRenaming(false);
                    },
                    onBlur: commitRename,
                  })
                : h(
                    'button',
                    {
                      type: 'button',
                      className: 'bp-title-btn',
                      onClick: () => setMenuOpen((open) => !open),
                      title: tr('menu.select'),
                    },
                    h('span', { className: 'bp-title' }, brief.title),
                    h(Chevron, null),
                  ),
              assumed.length
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'bp-pending',
                      onClick: () => {
                        setView('decisions');
                        setFilter('active');
                      },
                      title: tr('tag.assumed'),
                    },
                    `${assumed.length} ${tr('pending')}`,
                  )
                : null,
              h(
                'button',
                {
                  type: 'button',
                  className: `bp-nav${view === 'rules' ? ' on' : ''}`,
                  onClick: () => setView((v) => (v === 'rules' ? 'decisions' : 'rules')),
                },
                tr('nav.rules'),
              ),
            ),
            menu,
            h(
              'div',
              { className: 'bp-filter-row' },
              view === 'decisions'
                ? h(
                    'div',
                    { className: 'bp-seg' },
                    ['all', 'active'].map((key) =>
                      h(
                        'button',
                        {
                          key,
                          type: 'button',
                          className: `bp-seg-btn${filter === key ? ' on' : ''}`,
                          onClick: () => setFilter(key),
                        },
                        tr(`filter.${key}`),
                      ),
                    ),
                  )
                : null,
              view === 'decisions'
                ? h(
                    'div',
                    { className: 'bp-counts' },
                    h('span', { className: 'bp-count established' }, '+', ` ${confirmed.length}`),
                    h('span', { className: 'bp-count assumed' }, '?', ` ${assumed.length}`),
                    h('span', { className: 'bp-count killed' }, '×', ` ${dropped.length}`),
                  )
                : null,
              h(
                'div',
                { className: 'bp-lang' },
                ['en', 'zh'].map((code) =>
                  h(
                    'button',
                    {
                      key: code,
                      type: 'button',
                      className: `bp-lang-btn${lang === code ? ' on' : ''}`,
                      onClick: () => setLang(code),
                    },
                    code === 'en' ? 'EN' : '中',
                  ),
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'bp-rail' },
            actionError ? h('div', { className: 'bp-err' }, `${tr('act.failed')}: ${actionError}`) : null,
            view === 'rules' ? rulesView : h('div', { className: 'bp-list' }, nodes),
          ),
          h(
            'div',
            { className: 'bp-foot' },
            h(
              'span',
              { className: `bp-status${attached ? ' attached' : ''}` },
              h('span', { className: 'bp-dot' }),
              attached ? tr('status.attached') : tr('status.draft'),
            ),
            h(
              'span',
              { className: 'bp-foot-actions' },
              h(
                'button',
                { type: 'button', className: 'bp-mini', disabled, onClick: () => act({ action: 'export' }, 'export') },
                '.md',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'bp-mini',
                  disabled,
                  onClick: () => act({ action: attached ? 'detach' : 'attach' }, 'toggle'),
                },
                attached ? tr('act.detach') : tr('act.attach'),
              ),
            ),
          ),
        ),
      );
    }

    return {
      inject: ['slots', 'sidebarRightTabs', 'locale'],
      apply(ctx) {
        try {
          ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'brif-pane:locale');
        } catch (error) {
          console.warn('[brif-pane] locale registration failed:', error);
        }

        try {
          ctx.effect(
            () =>
              ctx.sidebarRightTabs.register({
                id: TAB_ID,
                kind: TAB_KIND,
                multiple: false,
                priority: 'extension',
                title: () => 'brif',
                guide: [{ id: 'brif', order: 40, title: () => 'brif', description: () => 'Decision log' }],
              }),
            'brif-pane:type',
          );
        } catch (error) {
          console.warn('[brif-pane] tab type registration failed:', error);
        }

        try {
          ctx.slots.inject('sidebar.right.pane.tab', () =>
            ctx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID, locale: NS }, BrifBody),
          );
        } catch (error) {
          console.warn('[brif-pane] body slot registration failed:', error);
        }
      },
    };
  },
});
