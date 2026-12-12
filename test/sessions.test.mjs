/**
 * v0.4.0 Session → Brief 隔离测试：
 * - 新会话打开不泄露旧对话 Brief，也不自动污染 0 条空 Brief 到磁盘
 * - 首次写入按会话自动创建并绑定独立 Brief，不覆盖全局 activeBriefId
 * - 多会话可同时 attached 互不挤掉
 * - 跨会话显式 selectBrief 续接已有 Brief
 * - 空会话直接 attachBrief 自动建空 Brief 并挂载
 * - 按会话 attached 状态决定人类操作事件是否写入（NOTIFY_POLICY）
 * - MCP stdio server `--session_id=...` 与单次调用 `sessionId` 隔离
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BriefStore } from '../src/store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, '..', 'src', 'server.mjs');

let pass = 0;
let fail = 0;

function startServer(dir, args = []) {
  const child = spawn(process.execPath, [SERVER, `--data_dir=${dir}`, ...args], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let buf = '';
  let seq = 0;
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString();
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      const resolve = pending.get(msg.id);
      if (resolve) {
        pending.delete(msg.id);
        resolve(msg);
      }
    }
  });
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      setTimeout(() => reject(new Error(`${method} timeout`)), 5000);
    });
  return { child, request };
}

const textOf = (reply) => (reply.result?.content || []).map((c) => c.text).join('');

async function run(name, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brif-sess-'));
  try {
    await fn(dir);
    pass += 1;
    console.log(`PASS  ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`FAIL  ${name}\n      ${error && (error.stack || error.message)}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

await run('1. 新会话打开返回 unbound 且不泄露旧 Brief、不污染磁盘', async (dir) => {
  const store = new BriefStore(dir);
  const legacy = store.recordDelta({
    title: '旧对话 Brief',
    type: 'established',
    text: '旧决策 A',
  });
  assert.equal(legacy.brief.title, '旧对话 Brief');

  const s1 = store.getSnapshot({ sessionId: 'sess-new-1' });
  assert.equal(s1.brief, null);
  assert.equal(s1.unbound, true);
  assert.equal(s1.sessionId, 'sess-new-1');
  assert.equal(s1.suggestedBrief?.id, legacy.brief.id);

  // 读取不会自动写入新的 0-commit Brief
  const list = store.listBriefs({ sessionId: 'sess-new-1' });
  assert.equal(list.length, 1);
  assert.equal(list[0].isActive, false);
});

await run('2. 首次写入按 session 自动创建并绑定，不影响其他 session 与全局指针', async (dir) => {
  const store = new BriefStore(dir);
  const legacy = store.recordDelta({
    title: '全局旧 Brief',
    type: 'established',
    text: '全局项',
  });

  const s1Snap = store.recordDelta({
    sessionId: 'sess-1',
    title: '会话 1 的 Brief',
    type: 'established',
    text: '会话 1 决策',
  });
  assert.equal(s1Snap.brief.title, '会话 1 的 Brief');
  assert.equal(s1Snap.unbound, false);
  assert.notEqual(s1Snap.brief.id, legacy.brief.id);

  // sess-2 仍是未绑定状态
  const s2Snap = store.getSnapshot({ sessionId: 'sess-2' });
  assert.equal(s2Snap.brief, null);
  assert.equal(s2Snap.unbound, true);

  // 无 sessionId 的旧宿主仍然指向全局旧 Brief
  const globalSnap = store.getSnapshot();
  assert.equal(globalSnap.brief.id, legacy.brief.id);
});

await run('3. 两个会话同时 attachBrief 互不挤掉对方状态', async (dir) => {
  const store = new BriefStore(dir);
  store.recordDelta({ sessionId: 's1', title: 'S1 Brief', type: 'established', text: 'S1 决策' });
  store.recordDelta({ sessionId: 's2', title: 'S2 Brief', type: 'established', text: 'S2 决策' });

  const a1 = store.attachBrief({ sessionId: 's1', origin: 'human' });
  assert.equal(a1.brief.status, 'attached');

  const a2 = store.attachBrief({ sessionId: 's2', origin: 'human' });
  assert.equal(a2.brief.status, 'attached');

  // 重新读取 s1，仍然保持 attached
  const s1Check = store.getSnapshot({ sessionId: 's1' });
  assert.equal(s1Check.brief.status, 'attached');
  assert.equal(s1Check.brief.title, 'S1 Brief');

  // detach s1 不影响 s2
  const d1 = store.detachBrief({ sessionId: 's1', origin: 'human' });
  assert.equal(d1.brief.status, 'draft');
  const s2Check = store.getSnapshot({ sessionId: 's2' });
  assert.equal(s2Check.brief.status, 'attached');
});

await run('4. selectBrief 支持跨会话续接已有 Brief', async (dir) => {
  const store = new BriefStore(dir);
  const s1 = store.recordDelta({ sessionId: 's1', title: '可续接 Brief', type: 'established', text: '初始方向' });

  const s3 = store.selectBrief(s1.brief.id, { sessionId: 's3' });
  assert.equal(s3.brief.id, s1.brief.id);
  assert.equal(s3.unbound, false);
  assert.equal(s3.brief.status, 'draft');

  // s3 写入应追加到同一个 Brief
  const s3Next = store.recordDelta({ sessionId: 's3', type: 'established', text: '续接新增' });
  assert.equal(s3Next.brief.id, s1.brief.id);
  assert.equal(s3Next.brief.commits.length, 2);
});

await run('5. 未绑定会话直接 attachBrief 自动建空 Brief 并挂载', async (dir) => {
  const store = new BriefStore(dir);
  store.recordDelta({ title: '已有 Brief', type: 'established', text: '旧内容' });

  // 先注册消费者游标（新消费者从当前 revision 开始）
  store.consumeEvents('agent-s4');

  const s4 = store.attachBrief({ sessionId: 's4', origin: 'human' });
  assert.ok(s4.brief);
  assert.equal(s4.unbound, false);
  assert.equal(s4.brief.status, 'attached');
  assert.equal(s4.brief.commits.length, 0);

  const consumed = store.consumeEvents('agent-s4', { briefId: s4.brief.id });
  assert.ok(consumed.some((e) => e.action === 'attach'));
});

await run('6. 同一 Brief 下按会话 attached 状态决定人类操作事件（NOTIFY_POLICY）', async (dir) => {
  const store = new BriefStore(dir);
  const s1 = store.recordDelta({
    sessionId: 's1',
    title: '共享 Brief',
    items: [
      { type: 'assumed', text: '假设 1' },
      { type: 'assumed', text: '假设 2' },
    ],
  });
  const c1 = s1.brief.commits[0].id;
  const c2 = s1.brief.commits[1].id;

  // s1 挂载，s2 仅选择但不挂载（draft）
  store.attachBrief({ sessionId: 's1', origin: 'human' });
  store.selectBrief(s1.brief.id, { sessionId: 's2' });

  // 先消费掉 attach 事件
  store.consumeEvents('agent-check', { briefId: s1.brief.id });

  // s2（draft）中人类确认 c1 -> 不应产生事件
  store.triageCommit({ id: c1, action: 'confirm', origin: 'human', sessionId: 's2' });
  const afterS2 = store.consumeEvents('agent-check', { briefId: s1.brief.id });
  assert.equal(afterS2.length, 0);

  // s1（attached）中人类确认 c2 -> 应产生事件
  store.triageCommit({ id: c2, action: 'confirm', origin: 'human', sessionId: 's1' });
  const afterS1 = store.consumeEvents('agent-check', { briefId: s1.brief.id });
  assert.equal(afterS1.length, 1);
  assert.equal(afterS1[0].action, 'confirm');
});

await run('7. MCP stdio server --session_id 与单次 sessionId 隔离验证', async (dir) => {
  // 先写一条全局 Brief 模拟旧对话遗留
  const seedStore = new BriefStore(dir);
  seedStore.recordDelta({ title: '历史遗留 Brief', type: 'established', text: '旧规则' });

  const srv1 = startServer(dir, ['--session_id=cli-1']);
  const srv2 = startServer(dir, ['--session_id=cli-2']);
  try {
    await srv1.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't1', version: '1' } });
    await srv2.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't2', version: '1' } });

    // cli-1 打开应为 [UNBOUND]
    const open1 = await srv1.request('tools/call', { name: 'brief_open', arguments: {} });
    assert.equal(open1.result.structuredContent.unbound, true);
    assert.equal(open1.result.structuredContent.brief, null);
    assert.match(textOf(open1), /\[UNBOUND\]/);

    // cli-1 记录决策 -> 创建独立 Brief
    const delta1 = await srv1.request('tools/call', {
      name: 'brief_record_delta',
      arguments: { title: 'CLI-1 任务', type: 'established', text: 'CLI-1 确认项' },
    });
    assert.equal(delta1.result.structuredContent.brief.title, 'CLI-1 任务');
    assert.equal(delta1.result.structuredContent.unbound, false);

    // cli-2 打开仍应为 [UNBOUND]，不受 cli-1 影响
    const open2 = await srv2.request('tools/call', { name: 'brief_open', arguments: {} });
    assert.equal(open2.result.structuredContent.unbound, true);
    assert.equal(open2.result.structuredContent.brief, null);

    // 通过单次参数传入 sessionId='ephemeral-9' 也能独立隔离
    const delta9 = await srv2.request('tools/call', {
      name: 'brief_record_delta',
      arguments: { sessionId: 'ephemeral-9', title: '临时会话 9', type: 'established', text: '临时确认' },
    });
    assert.equal(delta9.result.structuredContent.brief.title, '临时会话 9');
    assert.notEqual(delta9.result.structuredContent.brief.id, delta1.result.structuredContent.brief.id);

    // cli-2 自身依然未绑定
    const open2Again = await srv2.request('tools/call', { name: 'brief_open', arguments: {} });
    assert.equal(open2Again.result.structuredContent.unbound, true);
  } finally {
    srv1.child.kill();
    srv2.child.kill();
  }
});

await run('8. 同一 clientInfo 下多会话事件回执不跨会话泄漏、不互相吞游标', async (dir) => {
  const store = new BriefStore(dir);
  const sA = store.recordDelta({
    sessionId: 'session-A',
    title: 'Brief A',
    type: 'assumed',
    text: 'A 的假设',
  });
  store.attachBrief({ sessionId: 'session-A', origin: 'human' });
  store.recordDelta({
    sessionId: 'session-B',
    title: 'Brief B',
    type: 'established',
    text: 'B 的决策',
  });

  // 模拟 DSH 所有会话共用同一个 clientInfo
  store.registerConsumer('mcp:same-client');
  store.registerConsumer('legacy-no-session');

  // 会话 A 中人类确认一条
  const commitId = sA.brief.commits[0].id;
  store.triageCommit({ id: commitId, action: 'confirm', origin: 'human', sessionId: 'session-A' });

  // 会话 B（已绑定 Brief B）消费 -> 必须是 0 条，不得泄漏 A 的事件
  const bEvents = store.consumeEvents('mcp:same-client', { sessionId: 'session-B' });
  assert.equal(bEvents.length, 0);

  // 未绑定的会话 C 消费 -> 也必须是 0 条
  const cEvents = store.consumeEvents('mcp:same-client', { sessionId: 'session-C' });
  assert.equal(cEvents.length, 0);

  // 会话 A 随后消费 -> 必须完整收到自己的 1 条确认事件（未被 B/C 吞掉游标）
  const aEvents = store.consumeEvents('mcp:same-client', { sessionId: 'session-A' });
  assert.equal(aEvents.length, 1);
  assert.equal(aEvents[0].action, 'confirm');
  assert.equal(aEvents[0].text, 'A 的假设');

  // 再次消费应为空
  const aEventsAgain = store.consumeEvents('mcp:same-client', { sessionId: 'session-A' });
  assert.equal(aEventsAgain.length, 0);

  // 无 sessionId 的旧宿主仍保持跨 brief 投递行为
  const legacyEvents = store.consumeEvents('legacy-no-session', { briefId: 'other-brief' });
  assert.equal(legacyEvents.length, 1);
  assert.equal(legacyEvents[0].foreign, true);
  assert.equal(legacyEvents[0].briefTitle, 'Brief A');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
