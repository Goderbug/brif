import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BriefStore } from '../src/store.mjs';
import { buildTurnContext } from '../src/bridge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, '..', 'src', 'server.mjs');

let pass = 0;
let fail = 0;

function startServer(dir, extraArgs = []) {
  const child = spawn(process.execPath, [SERVER, `--data_dir=${dir}`, ...extraArgs], {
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
      try { msg = JSON.parse(line); } catch { continue; }
      const resolve = pending.get(msg.id);
      if (resolve) { pending.delete(msg.id); resolve(msg); }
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

async function run(name, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brif-hook-'));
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

await run('1. MCP server 支持 params._meta.sessionId 透明隔离', async (dir) => {
  const srv = startServer(dir);
  try {
    await srv.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'agy', version: '2' } });
    const d1 = await srv.request('tools/call', {
      name: 'brief_record_delta',
      arguments: { title: 'Meta 会话 1', type: 'established', text: '通过 _meta 隔离' },
      _meta: { sessionId: 'meta-s1' },
    });
    assert.equal(d1.result.structuredContent.sessionId, 'meta-s1');
    assert.equal(d1.result.structuredContent.brief.title, 'Meta 会话 1');

    const open2 = await srv.request('tools/call', {
      name: 'brief_open',
      arguments: {},
      _meta: { sessionId: 'meta-s2' },
    });
    assert.equal(open2.result.structuredContent.unbound, true);
    assert.equal(open2.result.structuredContent.brief, null);
  } finally {
    srv.child.kill();
  }
});

await run('2. --session_mode=strict：手动打开不泄露旧 Brief，但仍可下拉续接老 Brief 接龙', async (dir) => {
  const seed = new BriefStore(dir);
  const old = seed.recordDelta({ title: '老项目 Brief', type: 'established', text: '旧对话决策 1' });

  const srv = startServer(dir, ['--session_mode=strict']);
  try {
    await srv.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'agy', version: '2' } });

    // 手动从 "+" 菜单以 {} 打开 -> 绝不泄露老项目 Brief，返回空白未绑定态 + 列表可见
    const manualOpen = await srv.request('tools/call', { name: 'brief_open', arguments: {} });
    assert.equal(manualOpen.result.structuredContent.brief, null);
    assert.equal(manualOpen.result.structuredContent.unbound, true);
    assert.equal(manualOpen.result.structuredContent.needsSessionBind, true);
    assert.equal(manualOpen.result.structuredContent.briefs.length, 1);
    assert.equal(manualOpen.result.structuredContent.briefs[0].title, '老项目 Brief');
    assert.equal(manualOpen.result.structuredContent.briefs[0].isActive, false);

    // 在新对话 conv-relay 中通过 brief_select 续接老 Brief
    const relay = await srv.request('tools/call', {
      name: 'brief_select',
      arguments: { id: old.brief.id, sessionId: 'conv-relay' },
    });
    assert.equal(relay.result.structuredContent.brief.id, old.brief.id);
    assert.equal(relay.result.structuredContent.sessionId, 'conv-relay');

    // 在 conv-relay 中继续记录 -> 追加到老 Brief（2 条）
    const next = await srv.request('tools/call', {
      name: 'brief_record_delta',
      arguments: { sessionId: 'conv-relay', type: 'established', text: '新对话接龙决策 2' },
    });
    assert.equal(next.result.structuredContent.brief.id, old.brief.id);
    assert.equal(next.result.structuredContent.brief.commits.length, 2);

    // 另一个全新对话 conv-other 打开仍是空白
    const otherOpen = await srv.request('tools/call', {
      name: 'brief_open',
      arguments: { sessionId: 'conv-other' },
    });
    assert.equal(otherOpen.result.structuredContent.brief, null);
    assert.equal(otherOpen.result.structuredContent.unbound, true);
  } finally {
    srv.child.kill();
  }
});

await run('3. L2 Workspace 隔离：无 sessionId 时按项目目录隔离，且 L3 sessionId 优先于 L2', async (dir) => {
  const store = new BriefStore(dir);
  const wsA = path.join(dir, 'project-a');
  const wsB = path.join(dir, 'project-b');

  // 项目 A 写入（仅 workspace，无 sessionId）
  const snapA = store.recordDelta({
    workspace: wsA,
    host: 'project',
    title: '项目 A Brief',
    type: 'established',
    text: '项目 A 专属决策',
  });
  assert.equal(snapA.scopeLevel, 'workspace');
  assert.equal(snapA.brief.title, '项目 A Brief');

  // 项目 B 读取 -> 未绑定，绝不串出项目 A
  const snapB = store.getSnapshot({ workspace: wsB });
  assert.equal(snapB.unbound, true);
  assert.equal(snapB.brief, null);
  assert.equal(snapB.scopeLevel, 'workspace');

  // 同在项目 A 下，如果传入 L3 sessionId，优先级高于 L2 workspace
  const snapL3 = store.getSnapshot({ sessionId: 'sess-in-a', workspace: wsA });
  assert.equal(snapL3.unbound, true);
  assert.equal(snapL3.scopeLevel, 'session');

  // L3 写入并记录 host + workspace 元数据（供未来本地 App 展示绑定来源）
  store.recordDelta({
    sessionId: 'sess-in-a',
    workspace: wsA,
    host: 'codex',
    title: '项目 A 对话 1',
    type: 'established',
    text: 'L3 独立决策',
  });
  const rawState = store.getState();
  assert.equal(rawState.sessions['sess-in-a'].host, 'codex');
  assert.equal(rawState.sessions['sess-in-a'].workspace, path.resolve(wsA));
  assert.equal(rawState.workspaces[path.resolve(wsA)].host, 'project');
});

await run('4. Core bridge buildTurnContext 支持任意宿主复用（L2 workspace 与 L3 session）', async (dir) => {
  const store = new BriefStore(dir);
  const ws = path.join(dir, 'proj-x');
  store.recordDelta({ workspace: ws, title: 'Proj X', type: 'established', text: '仅做本地优先' });
  store.attachBrief({ workspace: ws, origin: 'human' });

  // 首次构建上下文 -> 应注入
  const first = buildTurnContext({ dataDir: dir, workspace: ws, consumerId: 'test-consumer' });
  assert.equal(first.shouldInject, true);
  assert.equal(first.reason, 'attached');
  assert.match(first.text, /Proj X/);
  assert.match(first.text, /仅做本地优先/);

  // 状态未变 -> 静默去重
  const second = buildTurnContext({ dataDir: dir, workspace: ws, consumerId: 'test-consumer' });
  assert.equal(second.shouldInject, false);
  assert.equal(second.reason, 'unchanged');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
