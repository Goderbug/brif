/**
 * Host half of the brif pane.
 *
 * Reads `~/.brif/*.json` for display, and forwards pane actions to the brif MCP
 * server through `ctx.tools.execute()`. The MCP server stays the only writer of
 * `~/.brif`, so the pane and the agent never race on the same JSON file.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = 2;
const BUILD = '0.3.6';
const DATA_DIR = process.env.BRIF_DATA_DIR || path.join(os.homedir(), '.brif');
/**
 * Pushing receipts into the model context. Messages MUST be built by the host
 * factory (createUserMessage); a bare { content, source } item corrupts the
 * session log and fails the next turn. Kill switch: BRIF_MODEL_INJECT=0.
 */
const ENABLE_MODEL_INJECT = process.env.BRIF_MODEL_INJECT !== '0';
/**
 * The brif core used for session-scoped reads. Point it at the installed package's
 * store module; when absent the pane falls back to the legacy global snapshot.
 */
const STORE_MODULE_PATH = process.env.BRIF_STORE_MODULE || '';
let storeModulePromise = null;
let messageFactoryPromise = null;

/** Candidate locations for the host's own message factory (never hand-rolled). */
function messageFactoryCandidates() {
  const out = [];
  if (process.env.BRIF_DSH_LLM) out.push(process.env.BRIF_DSH_LLM);
  try {
    out.push(
      path.join(
        path.dirname(process.execPath),
        '..',
        'Resources',
        'app.asar',
        'dsh',
        'node_modules',
        '@deepseek-ai',
        'dsh-llm',
        'lib',
        'index.js',
      ),
    );
  } catch {
    /* execPath may be unavailable in tests */
  }
  return out;
}

/** Resolve createUserMessage lazily; a profile bundle linked from outside the install cannot resolve it statically. */
async function loadCreateUserMessage() {
  messageFactoryPromise = messageFactoryPromise || (async () => {
    const { pathToFileURL } = await import('node:url');
    for (const candidate of messageFactoryCandidates()) {
      try {
        if (!fs.existsSync(candidate)) continue;
        const mod = await import(pathToFileURL(candidate).href);
        if (mod && typeof mod.createUserMessage === 'function') return mod.createUserMessage;
      } catch {
        /* try the next candidate */
      }
    }
    return null;
  })();
  return messageFactoryPromise;
}
const BRIEF_FILE = path.join(DATA_DIR, 'brief-state.json');
const RULES_FILE = path.join(DATA_DIR, 'stop-doing.json');

const TOOL_TIMEOUT_MS = 20000;
const MAX_BODY_BYTES = 64 * 1024;

/**
 * The route prefix carries the bundle version. A reloaded Host module cannot
 * dispose the previous generation's webServer registrations, so reusing a path
 * would leave the browser talking to a disposed context — every action would
 * fail with "cannot get required service". Bumping BUILD on each release keeps
 * registrations collision-free; stale routes disappear on the next restart.
 */
const ROUTE_STATE = `/api/brif-pane/${BUILD}/state`;
const ROUTE_ACTION = `/api/brif-pane/${BUILD}/action`;

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function pickCommit(commit) {
  return {
    id: String(commit?.id ?? ''),
    type: String(commit?.type ?? 'established'),
    text: String(commit?.text ?? ''),
    shift: commit?.shift ? String(commit.shift) : '',
    reason: commit?.reason ? String(commit.reason) : '',
    supersededBy: commit?.supersededBy ?? null,
    phase: commit?.phase ? String(commit.phase) : '',
  };
}

function pickRule(rule) {
  return {
    id: String(rule?.id ?? ''),
    title: String(rule?.title ?? ''),
    when: rule?.when ? String(rule.when) : '',
    why: rule?.why ? String(rule.why) : '',
    status: String(rule?.status ?? 'active'),
  };
}

/** Build the pane view model from the two files the brif server maintains. */
/** Project one brief into the pane's view shape. */
function briefView(brief, statusOverride = null) {
  return {
    id: String(brief.id ?? ''),
    title: String(brief.title ?? ''),
    from: brief.from ? String(brief.from) : '',
    status: statusOverride || String(brief.status ?? 'draft'),
    updatedAt: brief.updatedAt ?? null,
    commits: Array.isArray(brief.commits) ? brief.commits.map(pickCommit) : [],
    openQuestion:
      brief.openQuestion?.status === 'open'
        ? {
            text: String(brief.openQuestion.text ?? ''),
            options: Array.isArray(brief.openQuestion.options) ? brief.openQuestion.options.map(String) : [],
          }
        : null,
    pendingDiff: brief.pendingDiff
      ? {
          commitId: String(brief.pendingDiff.commitId ?? ''),
          oldValue: String(brief.pendingDiff.oldValue ?? ''),
          newValue: String(brief.pendingDiff.newValue ?? ''),
          reason: brief.pendingDiff.reason ? String(brief.pendingDiff.reason) : '',
        }
      : null,
  };
}

function snapshot() {
  const state = readJson(BRIEF_FILE, null);
  const rawRules = readJson(RULES_FILE, []);
  const rules = Array.isArray(rawRules) ? rawRules.map(pickRule) : [];

  if (!state || !Array.isArray(state.briefs) || state.briefs.length === 0) {
    return {
      version: VERSION,
      build: BUILD,
      skillStatus,
      available: false,
      dataDir: DATA_DIR,
      activeBriefId: null,
      briefs: [],
      brief: null,
      rules,
      overrides: {},
      readAt: Date.now(),
    };
  }

  const active =
    state.briefs.find((brief) => brief.id === state.activeBriefId) || state.briefs[0];

  return {
    version: VERSION,
    build: BUILD,
    skillStatus,
    injectionLog,
    liveSessions: liveSessionIds(),
    available: true,
    dataDir: DATA_DIR,
    activeBriefId: active.id,
    briefs: state.briefs.map((brief) => ({
      id: String(brief.id ?? ''),
      title: String(brief.title ?? ''),
      status: String(brief.status ?? 'draft'),
    })),
    brief: briefView(active),
    rules,
    overrides: active.overrides && typeof active.overrides === 'object' ? active.overrides : {},
    readAt: Date.now(),
  };
}

/**
 * Tool names on the registry are server-qualified by the MCP client, using the
 * `serverName` from that connection's config. Keep the prefix adjustable so a
 * different server name does not require editing the mapping below.
 */
const MCP_PREFIX = process.env.BRIF_MCP_PREFIX || 'mcp__brif__';

/**
 * Pane action vocabulary mapped to brif MCP tool calls.
 * Each entry returns `{ name, arguments }` or throws for an unknown action.
 */
/** Attach the pane's conversation id so brif binds and isolates per session. */
function toToolCall(action) {
  const call = buildToolCall(action);
  const sessionId = action && action.sessionId ? String(action.sessionId) : '';
  if (!sessionId || !call || !call.name) return call;
  return { ...call, arguments: { ...(call.arguments || {}), sessionId } };
}

function buildToolCall(action) {
  const tool = (raw) => `${MCP_PREFIX}${raw}`;
  switch (action.action) {
    case 'confirm':
      return { name: tool('brief_triage_commit'), arguments: { id: action.id, action: 'confirm' } };
    case 'kill':
      return {
        name: tool('brief_triage_commit'),
        arguments: {
          id: action.id,
          action: 'kill',
          reason: action.reason ? String(action.reason) : undefined,
        },
      };
    case 'restore':
      return { name: tool('brief_triage_commit'), arguments: { id: action.id, action: 'restore_assumed' } };
    case 'apply_diff':
      return { name: tool('brief_apply_diff'), arguments: {} };
    case 'discard_diff':
      return { name: tool('brief_discard_diff'), arguments: {} };
    case 'resolve_question':
      return { name: tool('brief_resolve_question'), arguments: { answer: String(action.answer ?? '') } };
    case 'export':
      return { name: tool('brief_export_md'), arguments: {} };
    case 'detach':
      return { name: tool('brief_detach'), arguments: {} };
    case 'attach':
      return { name: tool('brief_attach'), arguments: {} };
    case 'create_brief':
      return { name: tool('brief_create'), arguments: { title: action.title ? String(action.title) : undefined } };
    case 'select_brief':
      return { name: tool('brief_select'), arguments: { id: String(action.id ?? '') } };
    case 'rename':
      return { name: tool('brief_upsert'), arguments: { title: String(action.title ?? '') } };
    case 'add_rule':
      return {
        name: tool('stop_doing_add'),
        arguments: {
          title: String(action.title ?? ''),
          why: action.why ? String(action.why) : undefined,
          when: action.when ? String(action.when) : undefined,
        },
      };
    case 'delete_rule':
      return { name: tool('stop_doing_update'), arguments: { id: String(action.id ?? ''), action: 'delete' } };
    case 'override_rule':
      return {
        name: tool('guardrail_override'),
        arguments: { id: String(action.id ?? ''), reason: String(action.reason ?? '') },
      };
    case 'restore_override':
      return { name: tool('guardrail_override'), arguments: { id: String(action.id ?? ''), restore: true } };
    case 'retire_rule':
      return { name: tool('stop_doing_update'), arguments: { id: String(action.id ?? ''), action: 'retire' } };
    case 'restore_rule':
      return { name: tool('stop_doing_update'), arguments: { id: String(action.id ?? ''), action: 'restore' } };
    default:
      throw new Error(`unknown action: ${action.action}`);
  }
}

/** Pull model-facing text out of one settled batch result without assuming one shape. */
function describeResult(settled) {
  const first = Array.isArray(settled)
    ? settled[0]
    : Array.isArray(settled?.results)
      ? settled.results[0]
      : settled;

  const value = first?.value ?? first?.result ?? first;
  const content = value?.content ?? first?.content;

  if (Array.isArray(content)) {
    const text = content
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n');
    if (text) return text;
  }
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value ?? first ?? null).slice(0, 2000);
  } catch {
    return '[unserializable result]';
  }
}

/** Session-scoped snapshot straight from the brif core, so hosts share one implementation. */
/**
 * Read-only session projection mirroring brif's getSnapshot({ sessionId }) read path:
 * bound brief wins, otherwise the conversation is unbound and gets a suggestion.
 */
function sessionSnapshotLocal(sessionId) {
  const base = snapshot();
  if (!base.available) return base;
  const state = readJson(BRIEF_FILE, null);
  if (!state || !Array.isArray(state.briefs)) return base;
  const binding = state.sessions && typeof state.sessions === 'object' ? state.sessions[sessionId] : null;
  const bound = binding ? state.briefs.find((b) => b.id === binding.briefId) : null;
  if (!bound) {
    const latest = [...state.briefs].sort((a, b) =>
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')),
    )[0];
    return {
      ...base,
      sessionId,
      unbound: true,
      activeBriefId: null,
      brief: null,
      overrides: {},
      suggestedBrief: latest
        ? { id: String(latest.id ?? ''), title: String(latest.title ?? ''), updatedAt: latest.updatedAt ?? null }
        : null,
    };
  }
  return {
    ...base,
    sessionId,
    unbound: false,
    activeBriefId: bound.id,
    brief: briefView(bound, binding.attached ? 'attached' : 'draft'),
    overrides: bound.overrides && typeof bound.overrides === 'object' ? bound.overrides : {},
  };
}

async function sessionSnapshot(sessionId) {
  // Optional: point at the real core when a stable path exists; otherwise the
  // read-only projection above keeps the pane correct without any package import.
  if (STORE_MODULE_PATH) {
    try {
      const { pathToFileURL } = await import('node:url');
      storeModulePromise = storeModulePromise || import(pathToFileURL(STORE_MODULE_PATH).href);
      const mod = await storeModulePromise;
      if (mod && typeof mod.BriefStore === 'function') {
        return new mod.BriefStore(DATA_DIR).getSnapshot({ sessionId });
      }
    } catch (error) {
      console.warn('[brif] store module unavailable, using local projection:', error && error.message);
    }
  }
  try {
    return sessionSnapshotLocal(sessionId);
  } catch (error) {
    console.warn('[brif] session snapshot failed:', error && error.message ? error.message : error);
    return null;
  }
}

async function callTool(ctx, name, args) {
  // A reloaded bundle keeps serving through the previous fiber's route until the
  // Harness restarts; that context is disposed, so prefer the root context.
  const tools = ctx.root && ctx.root.tools ? ctx.root.tools : ctx.tools;
  if (!tools || typeof tools.execute !== 'function') {
    throw new Error('tools service unavailable');
  }
  const cleaned = {};
  for (const [key, value] of Object.entries(args || {})) {
    if (value !== undefined) cleaned[key] = value;
  }
  const settled = await tools.execute({
    calls: [
      {
        type: 'tool-call',
        id: `brif-pane-${Date.now().toString(36)}`,
        name,
        arguments: JSON.stringify(cleaned),
      },
    ],
    signal: AbortSignal.timeout(TOOL_TIMEOUT_MS),
  });

  const text = describeResult(settled);
  // A failed lookup or a refused call can settle normally while carrying the
  // error as text, so the text is the only reliable failure signal here.
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (/^error:/i.test(trimmed)) throw new Error(trimmed);
  return text;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(payload);
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw new Error('request body too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  return text.trim() ? JSON.parse(text) : {};
}

/** Locate files inside this installed bundle without depending on the process cwd. */
const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_FILE = path.join(SELF_DIR, 'skills', 'brief', 'SKILL.md');

/**
 * Split a SKILL.md into frontmatter and body. Only the keys the registry needs are
 * read; the `>-` folded form the brif skill uses is supported.
 */
function parseSkillMarkdown(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  if (!match) return { meta: {}, content: raw };
  const lines = match[1].split(/\r?\n/);
  const meta = {};
  for (let i = 0; i < lines.length; i += 1) {
    const found = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!found) continue;
    const [, key, rawValue] = found;
    if (rawValue === '>-' || rawValue === '>' || rawValue === '|' || rawValue === '|-') {
      const parts = [];
      let j = i + 1;
      while (j < lines.length && /^\s+\S/.test(lines[j])) {
        parts.push(lines[j].trim());
        j += 1;
      }
      i = j - 1;
      meta[key] = parts.join(rawValue.startsWith('>') ? ' ' : '\n');
    } else {
      meta[key] = rawValue.replace(/^['"]|['"]$/g, '');
    }
  }
  return { meta, content: raw.slice(match[0].length) };
}

/**
 * Register brif's decision-log protocol as an embedded skill.
 *
 * The protocol is half the product: without it an agent has the tools but no rule
 * for what counts as a decision, and the log fills with restated conversation. The
 * skill ships inside this bundle so a DSH install gets both halves in one step.
 */
let skillStatus = { registered: false, reason: 'not attempted' };

function registerBundledSkill(ctx) {
  let skills;
  try {
    skills = ctx.skills;
  } catch (error) {
    skillStatus = { registered: false, reason: `service access failed: ${error && error.message ? error.message : error}` };
    console.warn('[brif] skill service unavailable; brief protocol not registered:', error);
    return;
  }
  if (!skills || typeof skills.register !== 'function') {
    skillStatus = { registered: false, reason: `service missing (${typeof skills})` };
    console.warn('[brif] skill service missing; brief protocol not registered');
    return;
  }
  try {
    const { meta, content } = parseSkillMarkdown(fs.readFileSync(SKILL_FILE, 'utf8'));
    const registration = {
      name: meta.name || 'brief',
      description: meta.description || 'Append-only decision log and auditable rules protocol.',
      content,
      // Required by the registry: origin bucket reported to discovery consumers.
      source: 'bundled',
      path: SKILL_FILE,
    };
    if (meta.whenToUse) registration.whenToUse = meta.whenToUse;
    skills.register(registration);
    skillStatus = { registered: true, name: registration.name, chars: registration.content.length };
    console.log(`[brif] registered skill "${registration.name}" from the bundle`);
  } catch (error) {
    skillStatus = { registered: false, reason: `register threw: ${error && error.message ? error.message : error}` };
    console.warn('[brif] skill registration failed:', error);
  }
}

/** Ring buffer of recent inject attempts, exposed on the state route for verification. */
const injectionLog = [];
/** Set during apply(); snapshot() has no ctx parameter. */
let hostCtx = null;
const COALESCE_MS = 1500;
const pendingBySession = new Map();

const ACTION_LABEL = {
  confirm: '确认了',
  kill: '排除了',
  restore: '恢复为假设',
  apply_diff: '采纳了建议修改',
  discard_diff: '忽略了建议修改',
  resolve_question: '解决了待决策问题',
  override_rule: '给规则记了例外',
  restore_override: '撤销了规则例外',
  add_rule: '新增了规则',
  retire_rule: '暂停了规则',
  restore_rule: '启用了规则',
  delete_rule: '删除了规则',
};

function noteInjection(sessionId, kind, text, outcome) {
  injectionLog.unshift({ at: new Date().toISOString(), sessionId, kind, chars: text ? text.length : 0, outcome });
  if (injectionLog.length > 8) injectionLog.length = 8;
}

function budgetNote(brief) {
  const commits = brief.commits || [];
  const established = commits.filter((c) => c.type === 'established').length;
  const assumed = commits.filter((c) => c.type === 'assumed' && !c.supersededBy).length;
  return `已确认 ${established} · 假设 ${assumed}`;
}

/** Concise baseline pushed on Attach, so a mid-conversation attach is not missing context. */
function baselineText(snapshot) {
  const brief = snapshot.brief;
  const established = (brief.commits || []).filter((c) => c.type === 'established').slice(-20);
  const rules = (snapshot.rules || []).filter((r) => r.status === 'active');
  const lines = [`[brif] 当前 Brief「${brief.title}」已应用到本对话。`];
  if (established.length) {
    lines.push('已确认：');
    for (const c of established) lines.push(`- ${c.text}`);
  }
  if (rules.length) {
    lines.push('生效规则：');
    for (const r of rules) lines.push(`- ${r.title}${r.when ? `（${r.when}）` : ''}`);
  }
  return lines.join('\n');
}

async function deliver(ctx, sessionId, kind, text) {
  if (!ENABLE_MODEL_INJECT) {
    // Receipts stay in the event log; the agent still sees them on its next brif call.
    noteInjection(sessionId, kind, text, 'skipped-disabled');
    return;
  }
  try {
    const agent = ctx.agents && typeof ctx.agents.get === 'function' ? ctx.agents.get(sessionId) : undefined;
    if (!agent || typeof agent.inject !== 'function') {
      noteInjection(sessionId, kind, text, 'no-live-agent');
      return;
    }
    // Session format v4 validates every surfaced message at persistence and
    // restore time: it needs an identity, the role matching the event type, and
    // a producer-owned source kind. A bare { content, source } object is stored
    // verbatim as a user/message, then the provider serializer drops its
    // undefined role and the API rejects the whole request (422 INVALID_REQUEST,
    // "missing field role").
    //
    // Build the message with the host's factory rather than hand-rolling the
    // fields: it owns the identity/role invariants, so a future DSH message-shape
    // change reaches this plugin instead of silently producing an invalid event.
    // The factory resolves from the dsh installation for profile bundles.
    const createUserMessage = await loadCreateUserMessage();
    if (typeof createUserMessage !== 'function') {
      noteInjection(sessionId, kind, text, 'skipped-no-message-factory');
      return;
    }
    agent.inject(
      createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: 'brif-dsh' },
      }),
    );
    noteInjection(sessionId, kind, text, 'injected');
  } catch (error) {
    noteInjection(sessionId, kind, text, `error: ${error && error.message ? error.message : error}`);
  }
}

/** Coalesce rapid triage clicks into one receipt per session. */
function queueDelta(ctx, sessionId, line) {
  const entry = pendingBySession.get(sessionId) || { lines: [], timer: null };
  entry.lines.push(line);
  if (!entry.timer) {
    entry.timer = setTimeout(() => flushDelta(ctx, sessionId), COALESCE_MS);
    if (typeof entry.timer.unref === 'function') entry.timer.unref();
  }
  pendingBySession.set(sessionId, entry);
}

function flushDelta(ctx, sessionId) {
  const entry = pendingBySession.get(sessionId);
  pendingBySession.delete(sessionId);
  if (!entry || entry.lines.length === 0) return;
  // Boundary 1: never inject while the brief is not attached to the conversation.
  const snap = snapshot();
  if (!snap.available || snap.brief.status !== 'attached') {
    noteInjection(sessionId, 'delta', '', 'skipped-not-attached');
    return;
  }
  const body = entry.lines.length === 1
    ? `[brif] 用户${entry.lines[0]}`
    : `[brif] 用户更新了决策：${entry.lines.join('；')}`;
  deliver(ctx, sessionId, 'delta', `${body}（${budgetNote(snap.brief)}）`);
}

function findCommitText(snapshot, id) {
  if (!id) return '';
  const found = (snapshot.brief.commits || []).find((c) => c.id === id);
  return found ? found.text : '';
}

/** Boundary 2: attach pushes a baseline, detach a short receipt, single actions a delta. */
function notifyModel(ctx, action) {
  noteInjection('(entry)', 'enter', '', `action=${action && action.action} sid=${action && action.sessionId}`);
  try {
    notifyInner(ctx, action);
  } catch (error) {
    noteInjection('(entry)', 'enter', '', `THREW: ${error && error.stack ? String(error.stack).split('\n').slice(0, 2).join(' | ') : error}`);
  }
}

function notifyInner(ctx, action) {
  const sessionId = action.sessionId ? String(action.sessionId) : '';
  if (!sessionId) return;
  const snap = snapshot();
  noteInjection('(entry)', 'enter', '', `snap available=${snap.available} status=${snap.brief ? snap.brief.status : 'n/a'}`);
  if (!snap.available) return;

  if (action.action === 'detach') {
    deliver(ctx, sessionId, 'detach', '[brif] 已停止应用当前 Brief。');
    return;
  }
  const isAttach = action.action === 'attach' || action.action === 'select_brief';
  if (isAttach) {
    if (snap.brief.status !== 'attached') {
      noteInjection(sessionId, 'attach', '', 'skipped-not-attached');
      return;
    }
    deliver(ctx, sessionId, 'attach', baselineText(snap));
    return;
  }
  const label = ACTION_LABEL[action.action];
  if (!label) return;
  if (snap.brief.status !== 'attached') {
    noteInjection(sessionId, 'delta', '', 'skipped-not-attached');
    return;
  }
  queueDelta(ctx, sessionId, `${label}：${findCommitText(snap, action.id) || action.title || ''}`.trim());
}

export const inject = ['webServer', 'tools', 'skills', 'agents'];

function liveSessionIds() {
  try {
    const list = hostCtx && hostCtx.agents && typeof hostCtx.agents.list === 'function' ? hostCtx.agents.list() : [];
    return list.map((agent) => String(agent.id ?? '')).filter(Boolean);
  } catch {
    return [];
  }
}

function registerRoute(ctx, path, handler) {
  try {
    ctx.webServer.register({ kind: 'exact', path, handler });
  } catch (error) {
    console.warn(`[brif-pane] route ${path} not registered:`, error);
  }
}

export function apply(ctx) {
  hostCtx = ctx;
  registerBundledSkill(ctx);

  registerRoute(ctx, ROUTE_STATE, async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method not allowed' });
      return;
    }
    let sessionId = '';
    try {
      sessionId = (new URL(req.url, 'http://localhost').searchParams.get('sessionId') || '').trim();
    } catch {
      sessionId = '';
    }
    // The pane always reports its own conversation; without one we keep the legacy global view.
    if (sessionId) {
      const remote = await sessionSnapshot(sessionId);
      if (remote && typeof remote === 'object') {
        const local = snapshot();
        sendJson(res, 200, { ...local, ...remote, available: true, sessionId });
        return;
      }
    }
    try {
      sendJson(res, 200, snapshot());
    } catch (error) {
      sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  registerRoute(ctx, ROUTE_ACTION, async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method not allowed' });
      return;
    }
    let action;
    try {
      action = await readBody(req);
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
      return;
    }
    try {
      const call = toToolCall(action);
      const text = await callTool(ctx, call.name, call.arguments);
      sendJson(res, 200, { ok: true, tool: call.name, text });
      try {
        notifyModel(ctx, action);
      } catch (error) {
        console.warn('[brif] notify failed:', error);
      }
    } catch (error) {
      sendJson(res, 500, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
