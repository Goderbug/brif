import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(__dirname, '..', 'bin', 'brief-card-server');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-card-mcp-test-'));

function startClient(dataDir, ...args) {
  const proc = spawn('bash', [BIN, `--data_dir=${dataDir}`, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  const rl = readline.createInterface({ input: proc.stdout });
  const pending = new Map();
  let nextId = 1;

  rl.on('line', (line) => {
    const msg = JSON.parse(line);
    if (msg.id != null && pending.has(msg.id)) {
      const { resolve } = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  });

  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });

  const close = () => new Promise((r) => { proc.once('exit', r); proc.kill(); });
  return { rpc, close };
}

async function main() {
  const c1 = startClient(tmpDir);
  try {
    // 1. Initialize & protocol version negotiation
    const init = await c1.rpc('initialize', { protocolVersion: '2099-01-01', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } });
    assert.ok(init.result.capabilities.tools);
    assert.ok(init.result.capabilities.resources);
    assert.equal(init.result.protocolVersion, '2025-06-18');

    // 2. Resources & resource templates
    const rList = await c1.rpc('resources/list');
    assert.equal(rList.result.resources[0].uri, 'ui://brief-card/app.html');
    assert.equal(rList.result.resources[0].mimeType, 'text/html;profile=mcp-app');

    const rTemplates = await c1.rpc('resources/templates/list');
    assert.deepEqual(rTemplates.result.resourceTemplates, []);

    const rRead = await c1.rpc('resources/read', { uri: 'ui://brief-card/app.html' });
    assert.ok(rRead.result.contents[0].text.includes('<!doctype html>'));

    // 3. Tools metadata
    const tList = await c1.rpc('tools/list');
    const openTool = tList.result.tools.find((t) => t.name === 'brief_open');
    assert.equal(openTool._meta.ui.resourceUri, 'ui://brief-card/app.html');
    assert.ok(tList.result.tools.some((t) => t.name === 'brief_record_delta'));
    assert.ok(tList.result.tools.some((t) => t.name === 'brief_export_md'));

    assert.equal(openTool._meta['openai/ui'], undefined);
    const codex = startClient(path.join(tmpDir, 'codex'), '--host=codex', '--workspace=/shared');
    try {
      const { result: { tools } } = await codex.rpc('tools/list');
      const pane = tools.find(t => t.name === 'brief_open');
      assert.match(pane._meta.ui.resourceUri, /^ui:\/\/brief-card\/app-[a-f0-9]{12}\.html$/);
      for (const uri of [pane._meta.ui.resourceUri, 'ui://brief-card/app.html']) {
        const read = await codex.rpc('resources/read', { uri });
        assert.equal(read.result.contents[0].uri, uri);
      }
      assert.equal(pane._meta['openai/ui'].preferredModelDisplayMode, 'fullscreen');
      assert.deepEqual(pane._meta['openai/ui'].entrypoints, [{ type: 'thread' }]);
      const openedFromTab = await codex.rpc('tools/call', { name: 'brief_open', arguments: {} });
      assert.ok(openedFromTab.result.structuredContent);
      assert.equal(openedFromTab.result.structuredContent.unbound, true);
      const panel = async (threadId, name, args = {}) => {
        const { result } = await codex.rpc('tools/call', { name, arguments: args, _meta: { threadId } });
        assert.ok(!result.isError, result.content[0].text);
        assert.equal(result.structuredContent.sessionId, threadId);
        return result.structuredContent;
      };
      const first = await panel('A', 'brief_record_delta', { type: 'established', text: 'From A' });
      await panel('A', 'brief_attach');
      assert.equal((await panel('B', 'brief_get_state')).unbound, true);
      const second = await panel('B', 'brief_create', { title: 'Another draft' });
      await panel('B', 'brief_attach');
      await panel('A','brief_clip_save',{expectedBriefId:first.brief.id,title:'Sample',text:'PRIVATE CLIP BODY', origin:'human'});
      const beforePreview = await panel('B','brief_get_state');
      const {preview} = await panel('B','brief_get_state',{previewId:first.brief.id});
      assert.equal(preview.commits[0].text,'From A');
      assert.deepEqual(preview.clips,[{title:'Sample'}]);
      assert(!JSON.stringify(preview).includes('PRIVATE CLIP BODY'));
      assert.deepEqual(await panel('B','brief_get_state'),beforePreview);
      const confirm = {id:first.brief.id, origin:'human', sessionId:'A', expectedSessionId:'B',
        expectedBriefId:second.brief.id, expectedRevision:preview.revision};
      for (const change of [{expectedSessionId:'A'}, {expectedBriefId:''}, {expectedRevision:-1}]) {
        const {result}=await codex.rpc('tools/call',{name:'brief_select',arguments:{...confirm,...change},_meta:{threadId:'B'}});
        assert(result.isError);
        assert.match(result.content[0].text,/STALE_/);
        assert.deepEqual(await panel('B','brief_get_state'),beforePreview);
      }
      const picked = await panel('B', 'brief_select', confirm);
      assert.equal(picked.brief.commits[0].text, 'From A');
      assert.equal(picked.brief.status, 'draft');
      assert.equal((await panel('A', 'brief_open')).brief.status, 'attached');
      await panel('B', 'brief_attach');
      await panel('B', 'brief_record_delta', { type: 'established', text: 'From B' });
      assert.deepEqual((await panel('A', 'brief_get_state')).brief.commits.map(c => c.text), ['From A', 'From B']);
      await panel('B', 'brief_detach');
      assert.equal((await panel('A', 'brief_open')).brief.status, 'attached');
      assert.equal((await panel('B', 'brief_select', { id: second.brief.id })).brief.commits.length, 0);
      assert.equal((await panel('A', 'brief_get_state')).brief.id, first.brief.id);
      assert.deepEqual(tools.filter(t => t._meta?.['openai/ui']).map(t => t.name), ['brief_open']);
    } finally {
      await codex.close();
    }

    // 4. Open clean blank state
    const opened = await c1.rpc('tools/call', { name: 'brief_open', arguments: {} });
    assert.equal(opened.result.structuredContent.brief.status, 'draft');
    assert.equal(opened.result.structuredContent.brief.commits.length, 0);
    assert.equal(opened.result.structuredContent.activeGuardrails.length, 0);

    // 5. Record batch deltas (established + assumed + killed with shift & reason)
    const recorded = await c1.rpc('tools/call', {
      name: 'brief_record_delta',
      arguments: {
        title: '桌面截图整理工具',
        items: [
          { type: 'established', text: '目标：每天自动归档桌面截图到按日期分类的文件夹' },
          { type: 'assumed', text: '仅处理 PNG 格式截图，忽略录屏文件' },
          { type: 'killed', text: '常驻菜单栏悬浮窗', shift: '改为纯后台 launchd 定时任务', reason: '减少视觉打扰与内存占用' },
        ],
      },
    });
    const commits = recorded.result.structuredContent.brief.commits;
    assert.equal(recorded.result.structuredContent.brief.title, '桌面截图整理工具');
    assert.equal(commits.length, 3);
    assert.equal(commits[2].shift, '改为纯后台 launchd 定时任务');
    const estId = commits[0].id;
    const assumedId = commits[1].id;

    // 5b. Text-host Markdown summary includes reason on dropped items
    const summaryMd = recorded.result.content[0].text;
    assert.ok(summaryMd.includes('## Confirmed (1)'));
    assert.ok(summaryMd.includes('## Assumed (1)'));
    assert.ok(summaryMd.includes('## Dropped (1)'));
    assert.ok(summaryMd.includes('Reason: 减少视觉打扰与内存占用'));

    // 5c. Resolving when no open question exists returns isError
    const badResolve = await c1.rpc('tools/call', { name: 'brief_resolve_question', arguments: { answer: 'anything' } });
    assert.equal(badResolve.result.isError, true);

    // 6. Triage commit (confirm -> restore_assumed -> kill -> confirm)
    const confirmed = await c1.rpc('tools/call', { name: 'brief_triage_commit', arguments: { id: assumedId, action: 'confirm' } });
    assert.equal(confirmed.result.structuredContent.brief.commits.find((c) => c.id === assumedId).type, 'established');
    const restored = await c1.rpc('tools/call', { name: 'brief_triage_commit', arguments: { id: assumedId, action: 'restore_assumed' } });
    assert.equal(restored.result.structuredContent.brief.commits.find((c) => c.id === assumedId).type, 'assumed');

    // 7. Diff lifecycle on a real commitId (propose -> apply -> undo)
    const diffRes = await c1.rpc('tools/call', {
      name: 'brief_propose_diff',
      arguments: { commitId: estId, newValue: '目标：每小时自动归档桌面截图并按项目归类' },
    });
    assert.equal(diffRes.result.structuredContent.brief.pendingDiff.commitId, estId);
    assert.ok(diffRes.result.structuredContent.brief.commits[0].text.includes('每天')); // not silently overwritten

    const applied = await c1.rpc('tools/call', { name: 'brief_apply_diff', arguments: {} });
    assert.ok(applied.result.structuredContent.brief.commits[0].text.includes('每小时'));

    const undone = await c1.rpc('tools/call', { name: 'brief_undo_diff', arguments: {} });
    assert.ok(undone.result.structuredContent.brief.commits[0].text.includes('每天'));

    // 8. Guardrail add + override requires non-empty reason
    const addedG = await c1.rpc('tools/call', {
      name: 'stop_doing_add',
      arguments: { title: '工具界面禁止放置营销 Hero 区块', why: '拖慢首次操作', when: 'Tool surface' },
    });
    const heroId = addedG.result.structuredContent.activeGuardrails[0].id;
    const badOv = await c1.rpc('tools/call', { name: 'guardrail_override', arguments: { id: heroId, reason: '   ' } });
    assert.equal(badOv.result.isError, true);
    const goodOv = await c1.rpc('tools/call', { name: 'guardrail_override', arguments: { id: heroId, reason: '演示落地页需要视觉头图' } });
    assert.equal(goodOv.result.structuredContent.brief.overrides[heroId].reason, '演示落地页需要视觉头图');

    // 8b. stop_doing_list text output exposes rule id, title, when, and override
    const rulesList = await c1.rpc('tools/call', { name: 'stop_doing_list', arguments: {} });
    const rulesText = rulesList.result.content[0].text;
    assert.ok(rulesText.includes(`[${heroId}]`));
    assert.ok(rulesText.includes('工具界面禁止放置营销 Hero 区块'));
    assert.ok(rulesText.includes('Tool surface'));
    assert.ok(rulesText.includes('Override: 演示落地页需要视觉头图'));

    // 9. Export Markdown (.md) directly to disk
    const exported = await c1.rpc('tools/call', { name: 'brief_export_md', arguments: { outputDir: tmpDir } });
    const md = exported.result.structuredContent.markdown;
    const savedPath = exported.result.structuredContent.savedPath;
    assert.equal(exported.result.structuredContent.filename, '桌面截图整理工具.md');
    assert.ok(savedPath && fs.existsSync(savedPath));
    assert.equal(fs.readFileSync(savedPath, 'utf8'), md);
    assert.ok(md.includes('# 桌面截图整理工具'));
    assert.ok(md.includes('## 已确认'));
    assert.ok(md.includes('## 待确认'));
    assert.ok(md.includes('~~常驻菜单栏悬浮窗~~ → 改为纯后台 launchd 定时任务'));
    assert.ok(md.includes('例外：演示落地页需要视觉头图'));

    // 9b. Export Markdown in English explicitly
    const exportedEn = await c1.rpc('tools/call', { name: 'brief_export_md', arguments: { outputDir: tmpDir, lang: 'en', save: false } });
    const mdEn = exportedEn.result.structuredContent.markdown;
    assert.equal(exportedEn.result.structuredContent.lang, 'en');
    assert.ok(mdEn.includes('## Confirmed'));
    assert.ok(mdEn.includes('## Rules'));

    // 10. Attach Brief
    const attached = await c1.rpc('tools/call', { name: 'brief_attach', arguments: {} });
    assert.equal(attached.result.structuredContent.brief.status, 'attached');
  } finally {
    await c1.close();
  }

  // 11. Restart server on same dataDir and verify persistence + multi-brief + detach
  const c2 = startClient(tmpDir);
  try {
    const reopened = await c2.rpc('tools/call', { name: 'brief_open', arguments: {} });
    const firstId = reopened.result.structuredContent.brief.id;
    assert.equal(reopened.result.structuredContent.brief.status, 'attached');
    assert.equal(reopened.result.structuredContent.brief.commits.length, 3);

    const created = await c2.rpc('tools/call', { name: 'brief_create', arguments: { title: '第二个 Brief', making: '验证多 Brief 隔离' } });
    assert.equal(created.result.structuredContent.briefs.length, 2);
    // Upserting making on a brief created with making updates in place (no duplicate commit)
    const upserted = await c2.rpc('tools/call', { name: 'brief_upsert', arguments: { making: '验证多 Brief 隔离（已更新）' } });
    assert.equal(upserted.result.structuredContent.brief.commits.filter((c) => c.id === 'making').length, 1);

    await c2.rpc('tools/call', { name: 'brief_attach', arguments: {} });

    const listed = await c2.rpc('tools/call', { name: 'brief_list', arguments: {} });
    assert.equal(listed.result.structuredContent.briefs.find((b) => b.id === firstId).status, 'draft');
    assert.ok(listed.result.content[0].text.includes('验证多 Brief 隔离（已更新）'));
    assert.ok(!listed.result.content[0].text.includes('未填写目标'));

    const detached = await c2.rpc('tools/call', { name: 'brief_detach', arguments: {} });
    assert.equal(detached.result.structuredContent.brief.status, 'draft');

    const switched = await c2.rpc('tools/call', { name: 'brief_select', arguments: { id: firstId } });
    assert.equal(switched.result.structuredContent.brief.id, firstId);

    // 12. v0.3.0: Unknown commit type rejected atomically on write
    const beforeLen = switched.result.structuredContent.brief.commits.length;
    const badType = await c2.rpc('tools/call', {
      name: 'brief_record_delta',
      arguments: {
        items: [
          { type: 'established', text: '不应该被部分写入' },
          { type: 'bogus_type', text: '非法类型' },
        ],
      },
    });
    assert.equal(badType.result.isError, true);
    const afterBad = await c2.rpc('tools/call', { name: 'brief_open', arguments: {} });
    assert.equal(afterBad.result.structuredContent.brief.commits.length, beforeLen);

    // 13. v0.3.0: turn phase divider + triage protection + proposeDiff label + summarizeText + exportMarkdown
    const turnBrief = await c2.rpc('tools/call', { name: 'brief_create', arguments: { title: 'Phase Turn Verification' } });
    assert.equal(turnBrief.result.structuredContent.brief.revision, 0);

    // Leading turn with ZERO established commits still renders cleanly with no ghost header and no Chinese text
    const leadTurn = await c2.rpc('tools/call', {
      name: 'brief_record_delta',
      arguments: { type: 'turn', text: 'Phase 1: Architecture', reason: 'Start with core protocol' },
    });
    const turnId = leadTurn.result.structuredContent.brief.commits[0].id;
    assert.equal(leadTurn.result.structuredContent.brief.revision, 1);
    const leadText = leadTurn.result.content[0].text;
    assert.ok(leadText.includes(`## ⟳ [${turnId}] Phase 1: Architecture — Start with core protocol`));
    assert.ok(leadText.includes('No confirmed decisions in this phase yet'));
    assert.ok(!leadText.includes('本阶段还没有确认条目'));
    assert.ok(!leadText.includes('\n## Confirmed (0)'));

    // triageCommit protects turn from confirm/kill/restore_assumed
    const badConfirmTurn = await c2.rpc('tools/call', { name: 'brief_triage_commit', arguments: { id: turnId, action: 'confirm' } });
    assert.equal(badConfirmTurn.result.isError, true);
    const badKillTurn = await c2.rpc('tools/call', { name: 'brief_triage_commit', arguments: { id: turnId, action: 'kill' } });
    assert.equal(badKillTurn.result.isError, true);

    // proposeDiff labels turn as 'Phase'
    const turnDiff = await c2.rpc('tools/call', { name: 'brief_propose_diff', arguments: { commitId: turnId, newValue: 'Phase 1: Core Architecture' } });
    assert.equal(turnDiff.result.structuredContent.brief.pendingDiff.label, 'Phase');
    await c2.rpc('tools/call', { name: 'brief_discard_diff', arguments: {} });

    // Add confirmed items + second turn + exportMarkdown includes phases
    const withItems = await c2.rpc('tools/call', {
      name: 'brief_record_delta',
      arguments: {
        items: [
          { type: 'established', text: 'Keep core storage host-agnostic' },
          { type: 'turn', text: 'Phase 2: Multi-Host Sync', reason: 'Support CLI and GUI uniformly' },
          { type: 'established', text: 'Drain human events on next agent tool call' },
          { type: 'assumed', text: 'Debounce rapid clicks for 1.5s' },
        ],
      },
    });
    const assumedForSync = withItems.result.structuredContent.brief.commits.find((c) => c.type === 'assumed').id;
    const turnMdRes = await c2.rpc('tools/call', { name: 'brief_export_md', arguments: { save: false, lang: 'en' } });
    assert.ok(turnMdRes.result.structuredContent.markdown.includes('## ⟳ Phase 1: Architecture'));
    assert.ok(turnMdRes.result.structuredContent.markdown.includes('## ⟳ Phase 2: Multi-Host Sync'));

    // openQuestion gets createdAt timestamp
    const withQ = await c2.rpc('tools/call', {
      name: 'brief_upsert',
      arguments: { openQuestion: { text: 'Ship CLI watch in v0.5?', options: ['Yes', 'Later'] } },
    });
    assert.ok(withQ.result.structuredContent.brief.openQuestion.createdAt);
    await c2.rpc('tools/call', { name: 'brief_resolve_question', arguments: { answer: 'Yes' } });

    // 14. v4: 事件内核 —— 草稿静默、attached 入环、轮询不消费、agent 调用合并回执一次
    const draftClick = await c2.rpc('tools/call', {
      name: 'brief_triage_commit',
      arguments: { id: assumedForSync, action: 'confirm', origin: 'human' },
    });
    assert.equal(draftClick.result.structuredContent.summary.eventsCount, 0);

    const humanAttach = await c2.rpc('tools/call', { name: 'brief_attach', arguments: { origin: 'human' } });
    assert.equal(humanAttach.result.structuredContent.summary.eventsCount, 1);
    const humanKill = await c2.rpc('tools/call', {
      name: 'brief_triage_commit',
      arguments: { id: assumedForSync, action: 'kill', reason: 'Changed mind in panel', origin: 'human' },
    });
    assert.equal(humanKill.result.structuredContent.summary.eventsCount, 2);

    // 轮询工具不消费，也不推进游标
    const polled = await c2.rpc('tools/call', { name: 'brief_get_state', arguments: {} });
    assert.equal(polled.result.structuredContent.summary.eventsCount, 2);

    // 下一次 agent 调用收到合并回执
    const agentCall1 = await c2.rpc('tools/call', { name: 'brief_open', arguments: {} });
    const firstText = agentCall1.result.content[0].text;
    assert.ok(firstText.includes('[brif]'), firstText.slice(0, 160));
    assert.ok(firstText.includes('应用了 Brief'), firstText.slice(0, 160));
    assert.ok(firstText.includes('排除了'), firstText.slice(0, 160));
    // v4：事件不删除，只推进该消费者的游标
    assert.equal(agentCall1.result.structuredContent.summary.eventsCount, 2);

    // 同一消费者不会再收到第二遍
    const agentCall2 = await c2.rpc('tools/call', { name: 'brief_open', arguments: {} });
    assert.ok(!agentCall2.result.content[0].text.includes('[brif]'));

    // Deleting a turn is allowed
    const delTurn = await c2.rpc('tools/call', { name: 'brief_triage_commit', arguments: { id: turnId, action: 'delete' } });
    assert.ok(!delTurn.result.structuredContent.brief.commits.some((c) => c.id === turnId));
  } finally {
    await c2.close();
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('PASS MCP server suite including Codex thread relay');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
