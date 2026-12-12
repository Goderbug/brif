/**
 * v4 事件内核测试：多消费者游标、NOTIFY_POLICY、合并回执、迁移。
 * 0.3.0 基线包未附测试，本文件按验收清单编写。
 */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BriefStore, formatEventSummary, NOTIFY_POLICY } from '../src/store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, '..', 'src', 'server.mjs');

let pass = 0;
let fail = 0;

function seedV3(dir, { attached = true, legacyEvents = [] } = {}) {
  const brief = {
    id: 'b1',
    title: '测试',
    from: 'x',
    commits: [{ id: 'c1', type: 'assumed', text: '一条假设', shift: '', reason: '', supersededBy: null, createdAt: '2026-01-01T00:00:00Z' }],
    openQuestion: null,
    overrides: {},
    status: attached ? 'attached' : 'draft',
    attachedAt: null,
    pendingDiff: null,
    lastAppliedDiff: null,
    revision: 3,
    pendingHumanEvents: legacyEvents,
    updatedAt: '2026-01-01T00:00:00Z',
  };
  fs.writeFileSync(path.join(dir, 'brief-state.json'), JSON.stringify({ version: 3, activeBriefId: 'b1', briefs: [brief] }, null, 2));
}

function startServer(dir, args = []) {
  const child = spawn(process.execPath, [SERVER, `--data_dir=${dir}`, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brif-v4-'));
  try {
    await fn(dir);
    pass += 1;
    console.log(`PASS  ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`FAIL  ${name}\n      ${error && error.message}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  await run('v3 → v4 迁移：legacy 队列摊平为 events，字段被移除', (dir) => {
    seedV3(dir, {
      legacyEvents: [
        { action: 'confirm', text: 'A', reason: '', notify: true, at: '2026-01-01T01:00:00Z' },
        { action: 'kill', text: 'B', reason: '', notify: true, at: '2026-01-01T02:00:00Z' },
      ],
    });
    const state = new BriefStore(dir).getState();
    assert.equal(state.version, 4);
    assert.equal(state.events.length, 2);
    // 顶层事件时钟是新的：v3 的 revision 是 per-brief 的 UI 计数器，不复用
    assert.deepEqual(state.events.map((e) => e.seq), [1, 2]);
    assert.equal(state.events[0].briefId, 'b1');
    assert.equal(state.briefs[0].pendingHumanEvents, undefined);
  });

  await run('新消费者初始游标 = 当前 revision，不重播历史', (dir) => {
    seedV3(dir, { legacyEvents: [{ action: 'confirm', text: 'A', notify: true, at: '2026-01-01T01:00:00Z' }] });
    const store = new BriefStore(dir);
    store.registerConsumer('mcp:cursor', { label: 'cursor' });
    assert.deepEqual(store.consumeEvents('mcp:cursor'), []);
  });

  await run('多消费者隔离：一个消费后另一个仍能读到', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    store.registerConsumer('mcp:a', {});
    store.registerConsumer('mcp:b', {});
    store.appendEvent('b1', { action: 'confirm', text: 'X' });
    assert.equal(store.consumeEvents('mcp:a').length, 1);
    assert.equal(store.consumeEvents('mcp:a').length, 0, '同一消费者不应重复收到');
    assert.equal(store.consumeEvents('mcp:b').length, 1, '另一个消费者必须仍能收到');
  });

  await run('游标推进后不再重复投递', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    store.registerConsumer('mcp:a', {});
    store.appendEvent('b1', { action: 'confirm', text: 'X' });
    store.appendEvent('b1', { action: 'kill', text: 'Y' });
    assert.equal(store.consumeEvents('mcp:a').length, 2);
    assert.equal(store.consumeEvents('mcp:a').length, 0);
  });

  await run('跨 brief 事件仍投递，并带标题标注', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    const state = store.getState();
    state.briefs.push({ ...state.briefs[0], id: 'b2', title: '另一个' });
    store.saveState(state);
    store.registerConsumer('mcp:a', {});
    store.appendEvent('b2', { action: 'confirm', text: '属于 b2' });
    const events = store.consumeEvents('mcp:a', { briefId: 'b1' });
    assert.equal(events.length, 1, '切 Brief 不应漏事件');
    assert.equal(events[0].foreign, true);
    assert.equal(events[0].briefTitle, '另一个');
    const summary = formatEventSummary(events);
    assert.ok(summary.includes('《另一个》'), summary);
  });

  await run('NOTIFY_POLICY：草稿不产生事件，attach 强制产生', (dir) => {
    seedV3(dir, { attached: false });
    const store = new BriefStore(dir);
    assert.equal(store.appendEvent('b1', { action: 'confirm', text: 'X' }), null, '草稿状态不应通知');
    assert.ok(store.appendEvent('b1', { action: 'attach', text: 'X' }), 'attach 应强制产生事件');
    assert.equal(store.getState().events.length, 1);
  });

  await run('rename / 规则类动作永不产生事件', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    for (const action of ['rename', 'create_brief', 'select_brief', 'add_rule', 'retire_rule', 'delete_rule']) {
      assert.equal(NOTIFY_POLICY[action].notify, false, `${action} 应标记为不通知`);
      assert.equal(store.appendEvent('b1', { action, text: 'x' }), null);
    }
  });

  await run('事件定长 50，超出淘汰最旧', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    for (let i = 0; i < 60; i += 1) store.appendEvent('b1', { action: 'confirm', text: `第${i}条` });
    const state = store.getState();
    assert.equal(state.events.length, 50);
    assert.equal(state.revision, 60);
    assert.equal(state.events[0].seq, 11);
  });

  await run('合并摘要：单条与多条格式', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    store.registerConsumer('mcp:a', {});
    store.appendEvent('b1', { action: 'confirm', text: '鉴权用 cookie' });
    assert.equal(formatEventSummary(store.consumeEvents('mcp:a')), '[brif] 用户确认了：鉴权用 cookie');
    store.appendEvent('b1', { action: 'confirm', text: 'A' });
    store.appendEvent('b1', { action: 'kill', text: 'B' });
    store.appendEvent('b1', { action: 'confirm', text: 'C' });
    const many = formatEventSummary(store.consumeEvents('mcp:a'));
    assert.ok(many.startsWith('[brif] 用户更新了决策：'), many);
    assert.ok(many.includes('确认了 2 条（A；C）'), many);
    assert.ok(many.includes('排除了 1 条（B）'), many);
  });

  await run('合并摘要有长度预算', () => {
    const events = Array.from({ length: 12 }, (_, i) => ({ action: 'confirm', text: `第${i}号决策`.padEnd(58, '字') }));
    const out = formatEventSummary(events);
    assert.ok(out.length <= 401, `实际 ${out.length}`);
    assert.ok(out.endsWith('…'));
  });

  await run('server：agent 调用带回执并推进游标；origin=human 不吃游标', async (dir) => {
    seedV3(dir);
    const { child, request } = startServer(dir);
    try {
      await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } });
      const store = new BriefStore(dir);
      const entry = store.getConsumers().consumers['mcp:claude-code'];
      assert.ok(entry, `应登记 mcp:claude-code，实际 ${Object.keys(store.getConsumers().consumers)}`);
      assert.equal(entry.lastSeq, store.getState().revision, '初始游标应等于当前 revision');

      store.appendEvent('b1', { action: 'confirm', text: '鉴权用 cookie' });

      const human = await request('tools/call', { name: 'brief_open', arguments: { origin: 'human' } });
      assert.ok(!textOf(human).includes('[brif]'), 'origin=human 不应附带回执');
      assert.equal(new BriefStore(dir).getConsumers().consumers['mcp:claude-code'].lastSeq, entry.lastSeq, 'origin=human 不应推进游标');

      const agent = await request('tools/call', { name: 'brief_open', arguments: {} });
      assert.ok(textOf(agent).includes('[brif] 用户确认了：鉴权用 cookie'), textOf(agent).slice(0, 160));
      assert.ok(new BriefStore(dir).getConsumers().consumers['mcp:claude-code'].lastSeq > entry.lastSeq, 'agent 调用应推进游标');

      const again = await request('tools/call', { name: 'brief_open', arguments: {} });
      assert.ok(!textOf(again).includes('[brif]'), '回执只投递一次');
    } finally {
      child.kill();
    }
  });

  await run('server：brief_get_state 不消费回执', async (dir) => {
    seedV3(dir);
    const { child, request } = startServer(dir);
    try {
      await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pane', version: '1' } });
      const before = new BriefStore(dir).getConsumers().consumers['mcp:pane'].lastSeq;
      new BriefStore(dir).appendEvent('b1', { action: 'confirm', text: 'X' });
      await request('tools/call', { name: 'brief_get_state', arguments: {} });
      assert.equal(new BriefStore(dir).getConsumers().consumers['mcp:pane'].lastSeq, before, '轮询工具不应推进游标');
    } finally {
      child.kill();
    }
  });

  await run('server：--consumer_id 覆盖默认身份', async (dir) => {
    seedV3(dir);
    const { child, request } = startServer(dir, ['--consumer_id=explicit-1']);
    try {
      await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } });
      assert.ok(new BriefStore(dir).getConsumers().consumers['explicit-1']);
    } finally {
      child.kill();
    }
  });

  await run('回归：turn 仍可写入', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    const snapshot = store.recordDelta({ type: 'turn', text: '转向：测试', origin: 'agent' });
    const turn = snapshot.brief.commits.at(-1);
    assert.equal(turn.type, 'turn');
  });

  await run('attachBrief({origin:"human"}) 的事件不被覆写（回归）', (dir) => {
    seedV3(dir, { attached: false });
    const store = new BriefStore(dir);
    const before = store.getState().events.length;
    store.attachBrief({ origin: 'human' });
    const state = store.getState();
    assert.equal(state.events.length, before + 1, 'attach 事件必须落盘且不被旧 state 覆写');
    assert.equal(state.events.at(-1).action, 'attach');
    assert.equal(state.events.at(-1).briefId, 'b1');
    assert.equal(state.briefs[0].status, 'attached');
  });

  await run('CAS：事务期间文件被改动则整体重跑', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    const outside = { ...store.getState(), revision: 99, events: [] };
    let calls = 0;
    store.transact((state) => {
      calls += 1;
      if (calls === 1) {
        fs.writeFileSync(path.join(dir, 'brief-state.json'), JSON.stringify(outside, null, 2));
      }
      state.revision += 1;
    });
    assert.equal(calls, 2, '应当重跑一次');
    assert.equal(store.getState().revision, 100, '重跑必须基于磁盘最新 state 而非旧内存对象');
  });

  await run('CAS：连续冲突 3 次后放弃且不写入', (dir) => {
    seedV3(dir);
    const store = new BriefStore(dir);
    let calls = 0;
    assert.throws(
      () => store.transact((state) => {
        calls += 1;
        fs.writeFileSync(path.join(dir, 'brief-state.json'), JSON.stringify({ ...state, revision: state.revision + 50 }, null, 2));
      }),
      /Concurrent modification/,
    );
    assert.equal(calls, 3);
  });

  await run('v3 首次迁移立即落盘，v4 读取不再写盘', (dir) => {
    seedV3(dir, { legacyEvents: [{ action: 'confirm', text: 'A', notify: true, at: '2026-01-01T01:00:00Z' }] });
    const store = new BriefStore(dir);
    store.getState();
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'brief-state.json'), 'utf8'));
    assert.equal(onDisk.version, 4, '迁移应立即落盘');
    const stamp = store.fileStamp();
    store.getState();
    assert.equal(store.fileStamp(), stamp, 'v4 读取不应写盘');
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main();
