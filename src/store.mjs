import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { withFileLock } from './file-lock.mjs';
import os from 'node:os';
import path from 'node:path';

function formatLocalTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const VALID_COMMIT_TYPES = new Set(['established', 'assumed', 'killed', 'turn']);
const VALID_PROVENANCE = new Set(['assumed', 'you_said', 'edited']);
const STATE_VERSION = 4;
const CAS_ATTEMPTS = 3;
const MAX_EVENTS = 50;
const MAX_EVENT_TEXT = 160;
const MAX_SUMMARY_CHARS = 400;

/**
 * Which human actions produce a model-facing receipt, and under what condition.
 * Lives in the core so every host shares one policy and one format.
 */
export const NOTIFY_POLICY = {
  edit: { notify: true, verb: '修改了已确认内容，现为' },
  move_clip: { notify: true, verb: '将决定转为参考摘录，不再作为决定' },
  undo_delete: { notify: true, verb: '恢复了已删除的决定' },
  confirm: { notify: true, verb: '确认了' },
  kill: { notify: true, verb: '排除了' },
  restore_assumed: { notify: true, verb: '恢复为假设' },
  delete: { notify: true, verb: '删除了' },
  apply_diff: { notify: true, verb: '采纳了建议修改' },
  discard_diff: { notify: true, verb: '忽略了建议修改' },
  resolve_question: { notify: true, verb: '解决了待决策问题' },
  override_rule: { notify: true, verb: '给规则记了例外' },
  restore_override: { notify: true, verb: '撤销了规则例外' },
  restore_rule: { notify: true, verb: '撤销了规则例外' },
  attach: { notify: true, verb: '应用了 Brief', force: true },
  detach: { notify: true, verb: '停止了应用', force: true },
  rename: { notify: false },
  create_brief: { notify: false },
  select_brief: { notify: false },
  add_rule: { notify: false },
  retire_rule: { notify: false },
  delete_rule: { notify: false },
};

const clipText = (value, max) => {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max)}…`;
};

/** One merged receipt for any number of human events; same text on every host. */
export function formatEventSummary(events = []) {
  const rows = (Array.isArray(events) ? events : []).filter(
    (ev) => ev && ev.action && NOTIFY_POLICY[ev.action] && NOTIFY_POLICY[ev.action].notify !== false,
  );
  if (rows.length === 0) return '';
  const scopeOf = (ev) => (ev.foreign && ev.briefTitle ? `《${ev.briefTitle}》` : '');
  if (rows.length === 1) {
    const ev = rows[0];
    const reason = ev.reason ? `（${clipText(ev.reason, 40)}）` : '';
    return `[brif] 用户${NOTIFY_POLICY[ev.action].verb}：${scopeOf(ev)}${clipText(ev.text, MAX_EVENT_TEXT)}${reason}`;
  }
  const groups = new Map();
  for (const ev of rows) {
    const verb = NOTIFY_POLICY[ev.action] ? NOTIFY_POLICY[ev.action].verb : String(ev.action);
    if (!groups.has(verb)) groups.set(verb, []);
    groups.get(verb).push(`${scopeOf(ev)}${clipText(ev.text, 60)}`);
  }
  const parts = [...groups.entries()].map(([verb, texts]) => `${verb} ${texts.length} 条（${texts.join('；')}）`);
  let out = `[brif] 用户更新了决策：${parts.join('，')}`;
  if (out.length > MAX_SUMMARY_CHARS) out = `${out.slice(0, MAX_SUMMARY_CHARS)}…`;
  return out;
}

/** Upgrade a v1/v2/v3 state to v4: top-level revision + events[], legacy per-brief queue flattened. */
function upgradeToV4(input) {
  const state = input && typeof input === 'object' ? input : defaultState();
  state.version = STATE_VERSION;
  if (!Array.isArray(state.events)) state.events = [];
  if (!Number.isInteger(state.revision) || state.revision < 0) state.revision = 0;
  if (!state.sessions || typeof state.sessions !== 'object' || Array.isArray(state.sessions)) {
    state.sessions = {};
  }
  if (!state.workspaces || typeof state.workspaces !== 'object' || Array.isArray(state.workspaces)) {
    state.workspaces = {};
  }
  for (const brief of state.briefs || []) {
    const legacy = brief && Array.isArray(brief.pendingHumanEvents) ? brief.pendingHumanEvents : [];
    for (const ev of legacy) {
      if (!ev || ev.notify === false) continue;
      state.revision += 1;
      state.events.push({
        seq: state.revision,
        at: ev.at || new Date().toISOString(),
        briefId: brief.id,
        action: ev.action,
        text: String(ev.text || '').slice(0, 200),
        reason: String(ev.reason || '').slice(0, 120),
        notify: true,
      });
    }
    if (brief) delete brief.pendingHumanEvents;
  }
  if (state.events.length > MAX_EVENTS) state.events = state.events.slice(-MAX_EVENTS);
  return state;
}

export const DEFAULT_TITLE = 'New Brief';
const DEFAULT_TITLES = new Set(['New Brief', '新 Brief']);
export function isDefaultTitle(t) {
  return !t || DEFAULT_TITLES.has(String(t).trim());
}

function defaultStopDoing() {
  return [];
}

function makeCommitId() {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeCommit(raw = {}, { strict = false } = {}) {
  const rawType = raw.type === undefined ? 'established' : String(raw.type);
  if (!VALID_COMMIT_TYPES.has(rawType)) {
    if (strict) {
      throw new Error(`Unknown commit type "${rawType}". Use established, assumed, killed, or turn.`);
    }
  }
  const type = VALID_COMMIT_TYPES.has(rawType) ? rawType : 'established';
  const text = String(raw.text || '').trim();
  if (!text) return null;
  return {
    id: String(raw.id || makeCommitId()),
    type,
    text,
    shift: raw.shift ? String(raw.shift).trim() : '',
    reason: raw.reason ? String(raw.reason).trim() : '',
    supersededBy: raw.supersededBy ? String(raw.supersededBy) : null,
    createdAt: raw.createdAt || new Date().toISOString(),
  };
}

function normalizeSessionId(sessionId) {
  const s = typeof sessionId === 'string' ? sessionId.trim() : '';
  return s || null;
}

function normalizeWorkspace(workspace) {
  const s = typeof workspace === 'string' ? workspace.trim() : '';
  return s ? path.resolve(s) : null;
}

function normalizeHost(host) {
  const s = typeof host === 'string' ? host.trim() : '';
  return s || null;
}

function normalizeScope(raw = null) {
  if (typeof raw === 'string') {
    const sid = normalizeSessionId(raw);
    return { level: sid ? 'session' : 'global', sessionId: sid, workspace: null, host: null, key: sid };
  }
  const obj = raw && typeof raw === 'object' ? raw : {};
  const sid = normalizeSessionId(obj.sessionId);
  const ws = normalizeWorkspace(obj.workspace);
  const host = normalizeHost(obj.host);
  if (sid) return { level: 'session', sessionId: sid, workspace: ws, host, key: sid };
  if (ws) return { level: 'workspace', sessionId: null, workspace: ws, host, key: ws };
  return { level: 'global', sessionId: null, workspace: null, host, key: null };
}

function getScopeEntry(state, rawScope) {
  const scope = normalizeScope(rawScope);
  if (scope.level === 'session') {
    if (!state.sessions || typeof state.sessions !== 'object') state.sessions = {};
    return { scope, map: state.sessions, binding: state.sessions[scope.key] || null };
  }
  if (scope.level === 'workspace') {
    if (!state.workspaces || typeof state.workspaces !== 'object') state.workspaces = {};
    return { scope, map: state.workspaces, binding: state.workspaces[scope.key] || null };
  }
  return { scope, map: null, binding: null };
}

function writeScopeEntry(state, rawScope, briefId, { attached, updatedAt } = {}) {
  const { scope, map, binding: prev } = getScopeEntry(state, rawScope);
  if (!map || !scope.key) return null;
  const nextAttached =
    typeof attached === 'boolean'
      ? attached
      : Boolean(prev && prev.briefId === briefId && prev.attached);
  const host = scope.host || prev?.host || null;
  const workspace = scope.level === 'session' ? (scope.workspace || prev?.workspace || null) : null;
  const entry = {
    briefId,
    attached: nextAttached,
    ...(host ? { host } : {}),
    ...(workspace ? { workspace } : {}),
    updatedAt: updatedAt || new Date().toISOString(),
  };
  map[scope.key] = entry;
  return entry;
}

function isEffectiveAttached(state, brief, rawScope = null) {
  if (!brief) return false;
  const { scope, binding } = getScopeEntry(state, rawScope);
  if (scope.level !== 'global') {
    return Boolean(binding && binding.briefId === brief.id && binding.attached);
  }
  return brief.status === 'attached';
}

function checkAttachment(state, scope, expectedBriefId) {
  if (expectedBriefId === undefined) return;
  const { brief } = resolveSessionBrief(state, scope, { autoCreate: false });
  if (!brief || brief.id !== expectedBriefId || !isEffectiveAttached(state, brief, scope)) {
    throw new Error('STALE_BINDING: Brief switched or paused. Refresh before recording.');
  }
}

/**
 * Stage one model-facing receipt into the state being mutated.
 * Pure with respect to storage: the caller commits state exactly once via transact().
 */
function recordHumanEvent(state, brief, { action, text = '', reason = '', forceNotify = false, sessionId = null, workspace = null, scope: rawScope = null }) {
  const policy = NOTIFY_POLICY[action];
  if (!policy || policy.notify === false) return null;
  const scope = normalizeScope(rawScope || { sessionId, workspace });
  if (!forceNotify && !policy.force && !isEffectiveAttached(state, brief, scope)) return null;
  state.revision += 1;
  const event = {
    seq: state.revision,
    at: new Date().toISOString(),
    briefId: brief.id,
    ...(scope.sessionId ? { sessionId: scope.sessionId } : {}),
    ...(scope.level === 'workspace' && scope.workspace ? { workspace: scope.workspace } : {}),
    action,
    text: String(text || '').trim().slice(0, 200),
    reason: String(reason || '').trim().slice(0, 120),
    notify: true,
  };
  state.events.push(event);
  if (state.events.length > MAX_EVENTS) state.events = state.events.slice(-MAX_EVENTS);
  return event;
}

function activeBriefOf(state) {
  return state.briefs.find((b) => b.id === state.activeBriefId) || state.briefs[0];
}

/**
 * Resolve the brief bound to a scope (L3 session > L2 workspace > L1 global activeBriefId).
 * When a scoped session/workspace is unbound:
 *   - autoCreate=false (read): returns { brief: null, binding: null, unbound: true } without polluting disk.
 *   - autoCreate=true (write): creates a fresh blank Brief and binds it to that scope.
 */
function resolveSessionBrief(state, rawScope, { autoCreate = false, input = {} } = {}) {
  const { scope, binding } = getScopeEntry(state, rawScope);
  if (scope.level === 'global') {
    return { brief: activeBriefOf(state), binding: null, unbound: false, sessionId: null, workspace: null, scope };
  }
  const found = binding ? state.briefs.find((b) => b.id === binding.briefId) : null;
  if (found) {
    return { brief: found, binding, unbound: false, sessionId: scope.sessionId, workspace: scope.workspace, scope };
  }
  if (!autoCreate) {
    return { brief: null, binding: null, unbound: true, sessionId: scope.sessionId, workspace: scope.workspace, scope };
  }
  const next = blankBrief(input);
  state.briefs.unshift(next);
  const nextBinding = writeScopeEntry(state, scope, next.id, { attached: false, updatedAt: next.updatedAt });
  return { brief: next, binding: nextBinding, unbound: false, sessionId: scope.sessionId, workspace: scope.workspace, scope };
}

/** Place a mutated brief into state, bumping its own revision and timestamp exactly once. */
function putBrief(state, brief, rawScope = null) {
  brief.revision = (Number.isInteger(brief.revision) && brief.revision >= 0 ? brief.revision : 0) + 1;
  brief.updatedAt = new Date().toISOString();
  const idx = state.briefs.findIndex((b) => b.id === brief.id);
  if (idx >= 0) state.briefs[idx] = brief;
  else state.briefs.unshift(brief);
  const scope = normalizeScope(rawScope);
  if (scope.level !== 'global') {
    writeScopeEntry(state, scope, brief.id, { updatedAt: brief.updatedAt });
  } else {
    state.activeBriefId = brief.id;
  }
  return brief;
}

// A Clip belongs to a document, including a selected draft. Always verify the
// target inside the transaction, without changing its attachment or decisions.
function selectedTarget(state, scope, expected, create = false) {
  const { brief } = resolveSessionBrief(state, scope);
  if ((brief?.id ?? '') !== expected || (!brief && !create)) {
    throw Error('STALE_BINDING: Brief changed. Reopen before making changes.');
  }
  return brief || resolveSessionBrief(state, scope, { autoCreate: true }).brief;
}

function clipTitle(text) {
  return [...String(text || '').replace(/\s+/g, ' ').trim()].slice(0,100).join('');
}

function makeClip(text, preferred, position) {
  const title = clipTitle(preferred) || clipTitle(text.split(/\r?\n/).find(line =>
      line.trim() && !line.trim().startsWith('```'))) || 'Clip';
  return {
    id: 'clip-' + randomUUID(), title, text, createdAt: new Date().toISOString(),
    position, lines: text.split('\n').length,
    kind: /[┌┐└┘├┤┬┴┼│─]/u.test(text) ? 'diagram' : /```/.test(text) ? 'code' : 'text',
  };
}

function blankBrief(input = {}) {
  return {
    id: `brief-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: typeof input.title === 'string' && input.title.trim() ? input.title.trim() : DEFAULT_TITLE,
    from: typeof input.from === 'string' ? input.from.trim() : '',
    commits: [],
    clips: [],
    openQuestion: null,
    overrides: {},
    status: 'draft', // 'draft' | 'attached'
    attachedAt: null,
    pendingDiff: null,
    lastAppliedDiff: null,
    revision: 0,
    updatedAt: new Date().toISOString(),
  };
}

function isPlaceholder(v) {
  const s = String(v || '').trim();
  return !s || s === '待补充' || s.startsWith('待补充：') || s.startsWith('待补充:');
}

/**
 * Migrate a legacy v1/v2 5-field brief object into the v3 commits[] schema without data loss.
 */
function migrateBrief(b) {
  if (!b || typeof b !== 'object') return blankBrief();
  if (Array.isArray(b.commits)) {
    return {
      ...blankBrief({ title: b.title, from: b.from }),
      ...b,
      commits: b.commits.map(normalizeCommit).filter(Boolean),
      overrides: b.overrides && typeof b.overrides === 'object' ? b.overrides : {},
    };
  }

  const commits = [];
  const now = b.updatedAt || new Date().toISOString();
  if (!isPlaceholder(b.making)) {
    commits.push(normalizeCommit({ type: 'established', text: `目标：${b.making.trim()}`, createdAt: now }));
  }
  if (!isPlaceholder(b.firstProof)) {
    commits.push(normalizeCommit({ type: 'established', id: 'firstProof', text: `First proof: ${b.firstProof.trim()}`, createdAt: now }));
  }
  if (b.openQuestion && b.openQuestion.status !== 'open' && b.openQuestion.answer && commits.length > 0) {
    commits.push(normalizeCommit({ type: 'established', text: `范围：${b.openQuestion.answer}`, createdAt: now }));
  }
  if (Array.isArray(b.assumptions)) {
    for (const a of b.assumptions) {
      if (!a?.text) continue;
      commits.push(normalizeCommit({
        type: a.provenance === 'assumed' ? 'assumed' : 'established',
        text: a.text,
        createdAt: now,
      }));
    }
  }
  if (typeof b.notDoing === 'string' && b.notDoing.trim()) {
    const parts = b.notDoing.split(/[;；\n]+/).map((s) => s.trim()).filter(Boolean);
    for (const p of parts) {
      commits.push(normalizeCommit({
        type: 'killed',
        text: p,
        reason: 'Explicitly out of scope',
        createdAt: now,
      }));
    }
  }

  return {
    id: b.id || `brief-${Date.now()}`,
    title: b.title || DEFAULT_TITLE,
    from: b.from || '',
    commits: commits.filter(Boolean),
    openQuestion: b.openQuestion && b.openQuestion.status === 'open' ? b.openQuestion : null,
    overrides: b.overrides && typeof b.overrides === 'object' ? b.overrides : {},
    status: b.status === 'attached' ? 'attached' : 'draft',
    attachedAt: b.attachedAt || null,
    pendingDiff: null,
    lastAppliedDiff: null,
    updatedAt: now,
  };
}

function defaultState() {
  const b = blankBrief({ title: DEFAULT_TITLE });
  return {
    version: STATE_VERSION,
    revision: 0,
    events: [],
    sessions: {},
    workspaces: {},
    activeBriefId: b.id,
    briefs: [b],
  };
}

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonOr(filePath, fallbackFn) {
  const read = () => JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (fs.existsSync(filePath)) return read();
  return withFileLock(filePath, () => {
    if (fs.existsSync(filePath)) return read();
    const initial = fallbackFn();
    atomicWriteJson(filePath, initial);
    return initial;
  });
}

export class BriefStore {
  constructor(dataDir) {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.briefPath = path.join(this.dataDir, 'brief-state.json');
    this.stopPath = path.join(this.dataDir, 'stop-doing.json');
    this.consumersPath = path.join(this.dataDir, 'consumers.json');
  }

  getState() {
    const raw = readJsonOr(this.briefPath, defaultState);
    if (raw?.version === STATE_VERSION) return this.decodeState(raw);
    return withFileLock(this.briefPath, () => this.decodeState(readJsonOr(this.briefPath, defaultState)));
  }

  decodeState(raw) {
    if (raw?.version > STATE_VERSION) throw Error('Newer Brief data version. Update Brif before opening.');
    if (raw && (raw.version === 3 || raw.version === STATE_VERSION) && Array.isArray(raw.briefs) && raw.briefs.length) {
      if (!raw.briefs.some((b) => b.id === raw.activeBriefId)) {
        raw.activeBriefId = raw.briefs[0].id;
      }
      for (const b of raw.briefs) {
        if (!Number.isInteger(b.revision) || b.revision < 0) b.revision = 0;
      }
      const wasVersion = raw.version;
      const upgraded = upgradeToV4(raw);
      // Persist the v3 → v4 upgrade exactly once; a v4 file stays read-only on getState().
      if (wasVersion !== STATE_VERSION) atomicWriteJson(this.briefPath, upgraded);
      return upgraded;
    }
    // Seamless migration from v2 (multi-brief 5-field) or v1 (single brief)
    if (raw && Array.isArray(raw.briefs) && raw.briefs.length) {
      const migrated = upgradeToV4({
        version: STATE_VERSION,
        activeBriefId: raw.activeBriefId || raw.briefs[0].id,
        briefs: raw.briefs.map(migrateBrief),
      });
      if (!migrated.briefs.some((b) => b.id === migrated.activeBriefId)) {
        migrated.activeBriefId = migrated.briefs[0].id;
      }
      atomicWriteJson(this.briefPath, migrated);
      return migrated;
    }
    if (raw && typeof raw === 'object' && raw.id) {
      const m = migrateBrief(raw);
      const migrated = upgradeToV4({ version: STATE_VERSION, activeBriefId: m.id, briefs: [m] });
      atomicWriteJson(this.briefPath, migrated);
      return migrated;
    }
    throw new Error('Invalid Brief data. Original file left unchanged: ' + this.briefPath);
  }

  saveState(state) {
    state.version = STATE_VERSION;
    if (!Array.isArray(state.events)) state.events = [];
    if (!Number.isInteger(state.revision) || state.revision < 0) state.revision = 0;
    if (!state.sessions || typeof state.sessions !== 'object' || Array.isArray(state.sessions)) {
      state.sessions = {};
    }
    if (!state.workspaces || typeof state.workspaces !== 'object' || Array.isArray(state.workspaces)) {
      state.workspaces = {};
    }
    atomicWriteJson(this.briefPath, state);
    return state;
  }

  getBrief() {
    const state = this.getState();
    return state.briefs.find((b) => b.id === state.activeBriefId) || state.briefs[0];
  }

  saveBrief(brief) {
    this.transact((state) => {
      putBrief(state, brief);
    });
    return brief;
  }

  /** Cheap optimistic-concurrency stamp for the state file (covers writes that do not touch the clock). */
  fileStamp() {
    try {
      const st = fs.statSync(this.briefPath);
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return 'missing';
    }
  }

  /**
   * Run one mutation closure against a fresh state and commit it in a single write.
   * If the file changed underneath us the whole closure is re-run on a re-read state,
   * never on the stale in-memory object.
   */
  transact(mutate) {
    return withFileLock(this.briefPath, () => {
      for (let attempt = 1; attempt <= CAS_ATTEMPTS; attempt += 1) {
        const state = this.getState();
        const stamp = this.fileStamp();
        const result = mutate(state);
        if (this.fileStamp() !== stamp) {
          if (attempt === CAS_ATTEMPTS) {
            throw new Error(`Concurrent modification detected after ${CAS_ATTEMPTS} attempts; nothing was written.`);
          }
          continue;
        }
        this.saveState(state);
        return result;
      }
      return undefined;
    });
  }

  listBriefs({ sessionId = null, workspace = null, strictSession = false } = {}) {
    const state = this.getState();
    const { scope, binding } = getScopeEntry(state, { sessionId, workspace });
    const scoped = scope.level !== 'global';
    const activeId = scoped ? (binding ? binding.briefId : null) : (strictSession ? null : state.activeBriefId);
    return state.briefs.map((b) => {
      const making = (b.commits || []).find((c) => c.id === 'making');
      const firstEst = making || (b.commits || []).find((c) => c.type === 'established');
      const status = scoped
        ? (binding && binding.briefId === b.id && binding.attached ? 'attached' : 'draft')
        : (strictSession ? 'draft' : (b.status || 'draft'));
      return {
        id: b.id,
        title: b.title || DEFAULT_TITLE,
        summary: firstEst ? firstEst.text : '',
        commitCount: (b.commits || []).length,
        status,
        updatedAt: b.updatedAt,
        isActive: b.id === activeId,
      };
    });
  }

  createBrief(input = {}) {
    const scope = normalizeScope(input);
    this.transact((state) => {
      const next = blankBrief(input);
      if (typeof input.making === 'string' && !isPlaceholder(input.making)) {
        next.commits.push(normalizeCommit({ id: 'making', type: 'established', text: input.making.trim() }));
      }
      if (Array.isArray(input.commits)) {
        for (const c of input.commits) {
          const nc = normalizeCommit(c);
          if (nc) next.commits.push(nc);
        }
      }
      state.briefs.unshift(next);
      if (scope.level !== 'global') {
        writeScopeEntry(state, scope, next.id, { attached: false, updatedAt: next.updatedAt });
      } else {
        state.activeBriefId = next.id;
      }
    });
    return this.getSnapshot(scope);
  }

  selectBrief(id, { sessionId = null, workspace = null, host = null, expectedSessionId, expectedBriefId, expectedRevision } = {}) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
      // Compare and switch inside one transaction. An unbound preview must stay unbound until confirmation.
      if (expectedSessionId !== undefined && expectedSessionId !== (scope.sessionId || '')) {
        throw Error('STALE_BINDING: Conversation changed.');
      }
      if (expectedBriefId !== undefined && (resolveSessionBrief(state,scope).brief?.id || '') !== expectedBriefId) {
        throw Error('STALE_BINDING: Current Brief changed. Open the preview again.');
      }
      const found = state.briefs.find((b) => b.id === id);
      if (!found) throw new Error(`Brief "${id}" not found.`);
      if (expectedRevision !== undefined && (found.revision || 0) !== expectedRevision) {
        throw Error('STALE_PREVIEW: Brief changed. Open the preview again.');
      }
      if (scope.level !== 'global') {
        writeScopeEntry(state, scope, found.id, { updatedAt: new Date().toISOString() });
      } else {
        state.activeBriefId = found.id;
      }
    });
    return this.getSnapshot(scope);
  }

  detachBrief({ origin = 'agent', sessionId = null, workspace = null, host = null } = {}) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
      const { brief } = resolveSessionBrief(state, scope, { autoCreate: false });
      if (!brief) throw new Error('No Brief is currently bound to this session.');
      if (scope.level !== 'global') {
        writeScopeEntry(state, scope, brief.id, { attached: false, updatedAt: new Date().toISOString() });
      } else {
        brief.status = 'draft';
      }
      if (origin === 'human') {
        recordHumanEvent(state, brief, { action: 'detach', text: brief.title, forceNotify: true, scope });
      }
      putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  /**
   * Append one model-facing receipt and bump the shared event clock.
   * The notify decision (attached gate, forced events) lives here, not in a host.
   */
  appendEvent(briefId, { action, text = '', reason = '', forceNotify = false }) {
    return this.transact((state) => {
      const brief = (state.briefs || []).find((b) => b.id === briefId);
      if (!brief) return null;
      return recordHumanEvent(state, brief, { action, text, reason, forceNotify });
    });
  }

  getConsumers() {
    const raw = readJsonOr(this.consumersPath, () => ({ version: 1, consumers: {} }));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid consumer registry.');
    if (!raw.consumers || typeof raw.consumers !== 'object') raw.consumers = {};
    return raw;
  }

  saveConsumers(doc) {
    atomicWriteJson(this.consumersPath, doc);
    return doc;
  }

  /** Register a consumer once; a new one starts at the current revision so history is not replayed. */
  registerConsumer(consumerId, { label = '', sessionId = null, workspace = null } = {}) {
    return withFileLock(this.consumersPath, () => {
      if (!consumerId) return null;
      const scope = normalizeScope({ sessionId, workspace });
      const scopeSuffix = scope.level === 'session' ? scope.key : (scope.level === 'workspace' ? `ws:${scope.key}` : null);
      const cursorKey = scopeSuffix ? `${consumerId}::${scopeSuffix}` : consumerId;
      const doc = this.getConsumers();
      if (doc.consumers[cursorKey]) return doc.consumers[cursorKey];
      const state = this.getState();
      const baseEntry = scopeSuffix ? doc.consumers[consumerId] : null;
      const initialSeq = baseEntry && Number.isInteger(baseEntry.lastSeq)
        ? baseEntry.lastSeq
        : (Number.isInteger(state.revision) ? state.revision : 0);
      const entry = {
        label: label || cursorKey,
        lastSeq: initialSeq,
        createdAt: new Date().toISOString(),
      };
      doc.consumers[cursorKey] = entry;
      this.saveConsumers(doc);
      return entry;
    });
  }

  /**
   * Read the receipts this consumer has not seen and advance only its own cursor.
   * Other consumers keep their positions; nothing is cleared.
   * When sessionId (L3) or workspace (L2) is provided, cursors and event delivery are scoped to that binding's Brief.
   */
  consumeEvents(consumerId, { briefId = null, sessionId = null, workspace = null } = {}) {
    return withFileLock(this.consumersPath, () => {
      if (!consumerId) return [];
      const state = this.getState();
      const { scope, binding } = getScopeEntry(state, { sessionId, workspace });
      const scopeSuffix = scope.level === 'session' ? scope.key : (scope.level === 'workspace' ? `ws:${scope.key}` : null);
      const cursorKey = scopeSuffix ? `${consumerId}::${scopeSuffix}` : consumerId;
      const doc = this.getConsumers();
      let entry = doc.consumers[cursorKey];
      if (!entry) {
        const baseEntry = scopeSuffix ? doc.consumers[consumerId] : null;
        if (baseEntry && Number.isInteger(baseEntry.lastSeq)) {
          entry = {
            label: cursorKey,
            lastSeq: baseEntry.lastSeq,
            createdAt: new Date().toISOString(),
          };
          doc.consumers[cursorKey] = entry;
        } else {
          this.registerConsumer(consumerId, { sessionId, workspace });
          return [];
        }
      }
      const from = Number.isInteger(entry.lastSeq) ? entry.lastSeq : state.revision;
      const titles = new Map((state.briefs || []).map((b) => [b.id, b.title]));
      let events;
      if (scope.level !== 'global') {
        const targetBriefId = briefId || (binding ? binding.briefId : null);
        events = !targetBriefId
          ? []
          : (state.events || [])
              .filter((ev) => {
                if (!ev || !Number.isInteger(ev.seq) || ev.seq <= from) return false;
                if (ev.briefId !== targetBriefId) return false;
                if (scope.level === 'session') return !ev.sessionId || ev.sessionId === scope.sessionId;
                return !ev.workspace || ev.workspace === scope.workspace;
              })
              .map((ev) => ({
                ...ev,
                foreign: false,
                briefTitle: titles.get(ev.briefId) || '',
              }));
      } else {
        const currentId = briefId || state.activeBriefId;
        // 无 sessionId/workspace 时保留旧的跨 brief 投递 + 《标题》标注行为。
        events = (state.events || [])
          .filter((ev) => ev && Number.isInteger(ev.seq) && ev.seq > from)
          .map((ev) => ({
            ...ev,
            foreign: Boolean(ev.briefId && currentId && ev.briefId !== currentId),
            briefTitle: titles.get(ev.briefId) || '',
          }));
      }
      doc.consumers[cursorKey].lastSeq = Number.isInteger(state.revision) ? state.revision : from;
      this.saveConsumers(doc);
      return events;
    });
  }

  getStopDoing() {
    const list = readJsonOr(this.stopPath, defaultStopDoing);
    if (!Array.isArray(list)) throw Error('Invalid Stop Doing data. Original file left unchanged.');
    return list;
  }

  saveStopDoing(list) {
    atomicWriteJson(this.stopPath, list);
    return list;
  }

  // Undo is intentionally short-lived. Deleted text never becomes a stored
  // decision, an assumption or a rejection while the toast is visible.
  #deletions = new Map();

  changeConfirmed(input) {
    const scope = normalizeScope(input);
    if (input.expectedSessionId !== (scope.sessionId || '')) throw Error('STALE_BINDING: Conversation changed.');
    const { action, id, expectedBriefId } = input;
    const receipt = this.transact(state => {
      const brief = selectedTarget(state,scope,expectedBriefId);
      const entries = brief.commits;
      const clips = brief.clips ??= [];
      const index = entries.findIndex(c => c.id === id);
      const target = entries[index];
      const signal = (action, text) => recordHumanEvent(state,brief,{ action, text, scope });
      if (action === 'undo_delete') {
        const saved = this.#deletions.get(input.token);
        if (!saved || saved.expires < Date.now() || saved.briefId !== brief.id ||
            saved.scope !== scope.key || saved.item.id !== id || target) {
          throw Error('Undo expired or no longer matches this conversation.');
        }
        // Keep the original order even if the agent appended decisions since deletion.
        let at = entries.findIndex(c => !saved.before.has(c.id));
        if (at < 0) at = entries.length;
        entries.splice(at,0,saved.item);
        for (const clip of clips) {
          if (clip.position > at || (clip.position === at && !saved.earlierClips.has(clip.id))) clip.position++;
        }
        signal('undo_delete',saved.item.text);
        putBrief(state,brief,scope);
        return;
      }
      if (!target || target.type !== 'established' || target.text !== input.previousText ||
          target.supersededBy || brief.pendingDiff?.commitId === id) {
        throw Error('STALE_ITEM: Entry changed or has a pending edit. Refresh before retrying.');
      }
      let deleted;
      if (action === 'edit') {
        if (typeof input.text !== 'string' || !input.text.trim()) throw Error('Text is required.');
        if (target.text === input.text) return;
        target.text = input.text;
        signal('edit',target.text);
      } else if (action === 'restore_assumed') {
        target.type = 'assumed';
        signal('restore_assumed',target.text);
      } else if (action === 'delete' || action === 'clip') {
        const position = clips.findIndex(c=>c.position > index);
        if (action === 'delete') {
          deleted = {item:target, scope:scope.key, briefId:brief.id,
            before:new Set(entries.slice(0,index).map(c=>c.id)),
            earlierClips:new Set(clips.filter(c=>c.position<=index).map(c=>c.id))};
          signal('delete',target.text.slice(0,60));
        } else {
          const clip = makeClip(target.text,input.title,index);
          clips.splice(position < 0 ? clips.length : position,0,clip);
          signal('move_clip',clip.title);
        }
        entries.splice(index,1);
        for (const clip of clips) if (clip.position > index) clip.position--;
      } else throw Error('Unknown confirmed item action.');
      if (brief.lastAppliedDiff?.commitId === id) brief.lastAppliedDiff = null;
      putBrief(state,brief,scope);
      return deleted;
    });
    if (action === 'undo_delete') this.#deletions.delete(input.token);
    const snapshot = this.getSnapshot(scope);
    if (receipt) {
      const token = randomUUID();
      this.#deletions.set(token,{...receipt,expires:Date.now()+30000});
      setTimeout(()=>this.#deletions.delete(token),30000).unref();
      snapshot.undoToken = token;
    }
    return snapshot;
  }

  saveClip(input) {
    const scope = normalizeScope(input);
    const text = input.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 100000) throw Error('Clip must contain 1–100000 characters.');
    this.transact(state => {
      const brief = selectedTarget(state, scope, input.expectedBriefId, true);
      brief.clips ??= [];
      brief.clips.push(makeClip(text,input.title,brief.commits.length));
      brief.updatedAt = new Date().toISOString();
    });
    return this.getSnapshot(scope);
  }

  manageClip(input) {
    const scope = normalizeScope(input);
    const find = state => {
      const brief = selectedTarget(state, scope, input.expectedBriefId);
      const clip = brief.clips?.find(c => c.id === input.id);
      if (!clip) throw Error('Clip no longer available.');
      return { brief, clip };
    };
    if (input.action === 'read') return find(this.getState()).clip;
    this.transact(state => {
      const {brief, clip} = find(state);
      if (input.action === 'delete') brief.clips = brief.clips.filter(c=>c.id !== clip.id);
      else if (input.action === 'rename' && clipTitle(input.title)) clip.title = clipTitle(input.title);
      else throw Error('Invalid clip action or empty title.');
      brief.updatedAt = new Date().toISOString();
    });
    return this.getSnapshot(scope);
  }

  getSnapshot({ sessionId = null, workspace = null, host = null, strictSession = false } = {}) {
    const state = this.getState();
    const scope = normalizeScope({ sessionId, workspace, host });
    const scoped = scope.level !== 'global';
    const { brief: rawBrief, binding, unbound } =
      strictSession && !scoped
        ? { brief: null, binding: null, unbound: true }
        : resolveSessionBrief(state, scope, { autoCreate: false });
    const stopDoing = this.getStopDoing();
    const activeGuardrails = stopDoing.filter((item) => item.status === 'active');
    const briefsList = this.listBriefs({ sessionId: scope.sessionId, workspace: scope.workspace, strictSession });

    if (unbound || !rawBrief) {
      const latest = briefsList[0] || null;
      return {
        brief: null,
        unbound: true,
        scopeLevel: scope.level,
        ...(strictSession && !scoped ? { needsSessionBind: true } : {}),
        sessionId: scope.sessionId,
        ...(scope.workspace ? { workspace: scope.workspace } : {}),
        suggestedBrief: latest ? { id: latest.id, title: latest.title, summary: latest.summary, updatedAt: latest.updatedAt } : null,
        briefs: briefsList,
        activeBriefId: null,
        stopDoing,
        activeGuardrails,
        summary: {
          status: 'unbound',
          revision: 0,
          eventSeq: Number.isInteger(state.revision) ? state.revision : 0,
          eventsCount: Array.isArray(state.events) ? state.events.length : 0,
          hasOpenQuestion: false,
          hasPendingDiff: false,
          establishedCount: 0,
          assumedCount: 0,
          killedCount: 0,
          turnCount: 0,
          activeGuardrailCount: activeGuardrails.length,
          overriddenGuardrailCount: 0,
          totalBriefs: state.briefs.length,
        },
      };
    }

    const effectiveStatus = scoped ? (binding && binding.attached ? 'attached' : 'draft') : (rawBrief.status || 'draft');
    // Never include the body in ordinary tool responses, hooks or panel polls.
    const brief = { ...rawBrief, status: effectiveStatus,
      clips: (rawBrief.clips || []).map(({text, ...meta}) => meta) };
    const commits = brief.commits || [];
    return {
      brief,
      unbound: false,
      scopeLevel: scope.level,
      ...(scope.sessionId ? { sessionId: scope.sessionId } : {}),
      ...(scope.workspace ? { workspace: scope.workspace } : {}),
      briefs: briefsList,
      activeBriefId: brief.id,
      stopDoing,
      activeGuardrails,
      summary: {
        status: brief.status,
        revision: brief.revision || 0,
        eventSeq: Number.isInteger(state.revision) ? state.revision : 0,
        eventsCount: Array.isArray(state.events) ? state.events.length : 0,
        hasOpenQuestion: brief.openQuestion?.status === 'open',
        hasPendingDiff: Boolean(brief.pendingDiff),
        establishedCount: commits.filter((c) => c.type === 'established').length,
        assumedCount: commits.filter((c) => c.type === 'assumed' && !c.supersededBy).length,
        killedCount: commits.filter((c) => c.type === 'killed').length,
        turnCount: commits.filter((c) => c.type === 'turn').length,
        activeGuardrailCount: activeGuardrails.length,
        overriddenGuardrailCount: Object.keys(brief.overrides || {}).length,
        totalBriefs: state.briefs.length,
      },
    };
  }

  /**
   * Primary v3/v4 write API: append one or more semantic commits (established / assumed / killed / turn).
   */
  recordDelta(input = {}) {
    const scope = normalizeScope(input);
    this.transact((state) => {
    checkAttachment(state, scope, input.expectedBriefId);
    const { brief } = resolveSessionBrief(state, scope, { autoCreate: true, input: { title: input.title } });
    const batch = Array.isArray(input.items) && input.items.length
      ? input.items
      : (input.text ? [input] : []);

    if (!batch.length) {
      throw new Error('Provide either { type, text } or a non-empty items[] array.');
    }

    // Validate and normalize the full batch before mutating brief state (atomic batch)
    const normalized = [];
    for (const raw of batch) {
      const nc = normalizeCommit(raw, { strict: true });
      if (nc) normalized.push({ nc, supersedeId: raw.supersedeId || null });
    }

    if (typeof input.title === 'string' && input.title.trim()) {
      brief.title = input.title.trim();
    }
    brief.commits = brief.commits || [];
    for (const { nc, supersedeId } of normalized) {
      if (supersedeId) {
        const prev = brief.commits.find((c) => c.id === supersedeId);
        if (prev) prev.supersededBy = nc.id;
      }
      brief.commits.push(nc);
    }

    putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  /**
   * Inline triage on an existing commit: confirm (assumed -> established), kill, restore, or delete.
   */
  triageCommit({ id, action, expectedBriefId, reason = '', shift = '', origin = 'agent', sessionId = null, workspace = null, host = null }) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
    checkAttachment(state, scope, expectedBriefId);
    const { brief } = resolveSessionBrief(state, scope, { autoCreate: false });
    if (!brief) throw new Error('No Brief is currently bound to this session.');
    const target = (brief.commits || []).find((c) => c.id === id);
    if (!target) throw new Error(`Commit "${id}" not found.`);

    if (target.type === 'turn' && action !== 'delete') {
      throw new Error('Cannot change status of a turn divider. Use action="delete" to remove it.');
    }

    if (action === 'confirm') {
      target.type = 'established';
      target.supersededBy = null;
    } else if (action === 'kill') {
      target.type = 'killed';
      if (reason && String(reason).trim()) target.reason = String(reason).trim();
      else if (!target.reason) target.reason = 'Dropped manually';
      if (shift && String(shift).trim()) target.shift = String(shift).trim();
    } else if (action === 'restore_assumed') {
      target.type = 'assumed';
      target.supersededBy = null;
    } else if (action === 'delete') {
      const index = brief.commits.indexOf(target);
      for (const clip of brief.clips || []) if (clip.position > index) clip.position--;
      brief.commits = brief.commits.filter((c) => c.id !== id);
    } else {
      throw new Error(`Unsupported triage action "${action}". Use confirm, kill, restore_assumed, or delete.`);
    }

    if (origin === 'human') {
      recordHumanEvent(state, brief, { action, text: target.text, reason: target.reason || reason, scope });
    }

    putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  /**
   * Flexible upsert: updates title/openQuestion/commits, and remains compatible with legacy fields.
   */
  upsertBrief(input = {}) {
    const scope = normalizeScope(input);
    this.transact((state) => {
    const { brief: cur } = resolveSessionBrief(state, scope, { autoCreate: true, input });
    const base = input.reset ? blankBrief(input) : { ...cur, commits: [...(cur.commits || [])] };

    if (typeof input.title === 'string' && input.title.trim()) base.title = input.title.trim();
    if (typeof input.from === 'string' && input.from.trim()) base.from = input.from.trim();

    if (Array.isArray(input.commits)) {
      base.commits = input.commits.map((c) => normalizeCommit(c, { strict: true })).filter(Boolean);
    } else {
      if (typeof input.making === 'string' && !isPlaceholder(input.making)) {
        const text = input.making.trim();
        const existing = base.commits.find((c) => c.id === 'making');
        if (existing) existing.text = text;
        else base.commits.push(normalizeCommit({ id: 'making', type: 'established', text }));
      }
      if (typeof input.firstProof === 'string' && !isPlaceholder(input.firstProof)) {
        const text = `First proof: ${input.firstProof.trim()}`;
        const existing = base.commits.find((c) => c.id === 'firstProof');
        if (existing) existing.text = text;
        else base.commits.push(normalizeCommit({ id: 'firstProof', type: 'established', text }));
      }
      if (Array.isArray(input.assumptions)) {
        for (const a of input.assumptions) {
          if (!a?.text) continue;
          const prov = VALID_PROVENANCE.has(a.provenance) ? a.provenance : 'assumed';
          const id = a.id ? `a-${a.id}` : makeCommitId();
          const existing = base.commits.find((c) => c.id === id);
          if (existing) {
            existing.text = String(a.text).trim();
            existing.type = prov === 'assumed' ? 'assumed' : 'established';
          } else {
            base.commits.push(normalizeCommit({
              id,
              type: prov === 'assumed' ? 'assumed' : 'established',
              text: a.text,
            }));
          }
        }
      }
      if (typeof input.notDoing === 'string' && input.notDoing.trim()) {
        const parts = input.notDoing.split(/[;；\n]+/).map((s) => s.trim()).filter(Boolean);
        for (const p of parts) {
          if (!base.commits.some((c) => c.type === 'killed' && c.text === p)) {
            base.commits.push(normalizeCommit({ type: 'killed', text: p, reason: 'Explicitly out of scope' }));
          }
        }
      }
    }

    if (input.openQuestion && typeof input.openQuestion === 'object') {
      const q = input.openQuestion;
      const options = Array.isArray(q.options) && q.options.length
        ? q.options.map((o) => String(o).trim()).filter(Boolean)
        : (base.openQuestion?.options || []);
      const answer = typeof q.answer === 'string' && q.answer.trim() ? q.answer.trim() : null;
      base.openQuestion = {
        id: String(q.id || base.openQuestion?.id || 'Q1'),
        text: String(q.text || base.openQuestion?.text || '').trim(),
        options,
        answer,
        status: answer ? 'resolved' : 'open',
        createdAt: base.openQuestion?.createdAt || new Date().toISOString(),
      };
    }

    putBrief(state, base, scope);
    });
    return this.getSnapshot(scope);
  }

  resolveQuestion(answer, { origin = 'agent', sessionId = null, workspace = null, host = null } = {}) {
    const val = String(answer || '').trim();
    if (!val) throw new Error('Answer cannot be empty.');
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
    const { brief } = resolveSessionBrief(state, scope, { autoCreate: false });
    if (!brief || !brief.openQuestion || brief.openQuestion.status !== 'open') {
      throw new Error('No open decision to resolve. Use brief_record_delta to record a new decision instead.');
    }
    const qText = brief.openQuestion.text;
    brief.openQuestion.answer = val;
    brief.openQuestion.status = 'resolved';
    brief.commits = brief.commits || [];
    brief.commits.push(normalizeCommit({
      type: 'established',
      text: `${qText} → ${val}`,
    }));
    if (origin === 'human') {
      recordHumanEvent(state, brief, { action: 'resolve_question', text: `${qText} → ${val}`, scope });
    }
    putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  proposeDiff({ commitId, target, assumptionId, newValue, reason, sessionId = null, workspace = null, host = null }) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
    const next = String(newValue || '').trim();
    if (!next) throw new Error('newValue is required.');
    const { brief } = resolveSessionBrief(state, scope, { autoCreate: false });
    if (!brief) throw new Error('No Brief is currently bound to this session.');
    if (brief.pendingDiff) {
      throw new Error('A diff is already pending. Apply or discard it before proposing another change.');
    }

    const commits = brief.commits || [];
    let commit = null;
    if (commitId) {
      commit = commits.find((c) => c.id === commitId);
    } else if (target === 'making') {
      commit = commits.find((c) => c.id === 'making') || commits.find((c) => c.type === 'established');
    } else if (target === 'firstProof') {
      commit = commits.find((c) => c.id === 'firstProof');
    } else if (target === 'assumption' && assumptionId) {
      commit = commits.find((c) => c.id.toLowerCase() === `a-${String(assumptionId).toLowerCase()}` || c.id === assumptionId);
    } else if (target === 'notDoing') {
      commit = commits.find((c) => c.type === 'killed');
    }

    if (!commit) {
      throw new Error(`Target commit "${commitId || target || ''}" not found.`);
    }
    if (commit.text === next) {
      throw new Error('Proposed value is identical to current value.');
    }

    brief.pendingDiff = {
      id: `diff-${Date.now()}`,
      commitId: commit.id,
      label: commit.type === 'assumed' ? 'Assumed' : commit.type === 'killed' ? 'Dropped' : commit.type === 'turn' ? 'Phase' : 'Confirmed',
      oldValue: commit.text,
      newValue: next,
      reason: reason ? String(reason).trim() : '',
      createdAt: new Date().toISOString(),
    };
    putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  applyDiff({ origin = 'agent', sessionId = null, workspace = null, host = null } = {}) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
    const { brief } = resolveSessionBrief(state, scope, { autoCreate: false });
    if (!brief) throw new Error('No Brief is currently bound to this session.');
    const diff = brief.pendingDiff;
    if (!diff) throw new Error('No pending diff to apply.');

    const commit = (brief.commits || []).find((c) => c.id === diff.commitId);
    if (!commit) throw new Error(`Commit "${diff.commitId}" no longer exists.`);

    const record = { ...diff, oldType: commit.type, appliedAt: new Date().toISOString() };
    commit.text = diff.newValue;
    if (commit.type === 'assumed') commit.type = 'established';

    brief.lastAppliedDiff = record;
    brief.pendingDiff = null;
    if (origin === 'human') {
      recordHumanEvent(state, brief, { action: 'apply_diff', text: `${diff.oldValue} → ${diff.newValue}`, scope });
    }
    putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  discardDiff({ origin = 'agent', sessionId = null, workspace = null, host = null } = {}) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
      const { brief } = resolveSessionBrief(state, scope, { autoCreate: false });
      if (!brief || !brief.pendingDiff) throw new Error('No pending diff to discard.');
      const discarded = brief.pendingDiff;
      brief.pendingDiff = null;
      if (origin === 'human') {
        recordHumanEvent(state, brief, { action: 'discard_diff', text: discarded.newValue, scope });
      }
      putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  undoDiff({ sessionId = null, workspace = null, host = null } = {}) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
    const { brief } = resolveSessionBrief(state, scope, { autoCreate: false });
    if (!brief) throw new Error('No Brief is currently bound to this session.');
    if (brief.pendingDiff) throw new Error('Apply or discard the pending diff first.');
    const diff = brief.lastAppliedDiff;
    if (!diff) throw new Error('No applied diff to undo.');

    const commit = (brief.commits || []).find((c) => c.id === diff.commitId);
    if (commit) {
      commit.text = diff.oldValue;
      if (diff.oldType) commit.type = diff.oldType;
    }

    brief.lastAppliedDiff = null;
    putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  attachBrief({ origin = 'agent', sessionId = null, workspace = null, host = null } = {}) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
      const { brief } = resolveSessionBrief(state, scope, { autoCreate: true });
      if (brief.pendingDiff) {
        throw new Error('Cannot attach while a diff is pending. Apply or discard it first.');
      }
      if (brief.openQuestion && brief.openQuestion.status === 'open') {
        throw new Error(`Cannot attach while blocking question is open: "${brief.openQuestion.text}"`);
      }
      if (scope.level !== 'global') {
        writeScopeEntry(state, scope, brief.id, { attached: true, updatedAt: new Date().toISOString() });
      } else {
        state.briefs.forEach((b) => {
          if (b.id !== brief.id && b.status === 'attached') b.status = 'draft';
        });
        brief.status = 'attached';
      }
      brief.attachedAt = brief.attachedAt || new Date().toISOString();
      if (origin === 'human') {
        recordHumanEvent(state, brief, { action: 'attach', text: brief.title, forceNotify: true, scope });
      }
      putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  addStopDoing({ title, why = '', when = 'Any project', source = 'User' }) {
    return withFileLock(this.stopPath, () => {
      const cleanTitle = String(title || '').trim();
      if (!cleanTitle) throw new Error('Stop Doing title is required.');
      const list = this.getStopDoing();
      const item = {
        id: `sd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: cleanTitle,
        why: String(why || '').trim(),
        when: String(when || 'Any project').trim(),
        source: String(source || 'User').trim(),
        createdAt: new Date().toISOString(),
        status: 'active',
      };
      list.unshift(item);
      this.saveStopDoing(list);
      return this.getSnapshot();
    });
  }

  updateStopDoing({ id, action }) {
    return withFileLock(this.stopPath, () => {
      const list = this.getStopDoing();
      const idx = list.findIndex((x) => x.id === id);
      if (idx === -1) throw new Error(`Stop Doing entry "${id}" not found.`);
      if (action === 'retire') list[idx].status = 'retired';
      else if (action === 'restore') list[idx].status = 'active';
      else if (action === 'delete') list.splice(idx, 1);
      else throw new Error(`Unsupported action "${action}". Use retire, restore, or delete.`);
      this.saveStopDoing(list);
      return this.getSnapshot();
    });
  }

  overrideGuardrail({ id, reason, restore = false, origin = 'agent', sessionId = null, workspace = null, host = null }) {
    const scope = normalizeScope({ sessionId, workspace, host });
    this.transact((state) => {
    const { brief } = resolveSessionBrief(state, scope, { autoCreate: true });
    brief.overrides = brief.overrides || {};
    let eventText = id;
    let eventReason = '';
    if (restore) {
      eventText = brief.overrides[id]?.title || id;
      delete brief.overrides[id];
    } else {
      const cleanReason = String(reason || '').trim();
      if (!cleanReason) throw new Error('An explicit reason is required to override a Stop Doing guardrail.');
      const rule = this.getStopDoing().find((x) => x.id === id);
      if (!rule) throw new Error(`Guardrail "${id}" not found in Stop Doing.`);
      eventText = rule.title;
      eventReason = cleanReason;
      brief.overrides[id] = {
        ruleId: id,
        title: rule.title,
        reason: cleanReason,
        overriddenAt: new Date().toISOString(),
      };
    }
    if (origin === 'human') {
      recordHumanEvent(state, brief, {
        action: restore ? 'restore_rule' : 'override_rule',
        text: eventText,
        reason: eventReason,
        scope,
      });
    }
    putBrief(state, brief, scope);
    });
    return this.getSnapshot(scope);
  }

  /**
   * Generate a clean, shareable Markdown document for the active (or specified) Brief,
   * and optionally write it directly to disk (~/Downloads by default, fallback to dataDir/exports).
   */
  exportMarkdown(briefId = null, { save = true, outputDir = null, lang = null, sessionId = null, workspace = null, host = null } = {}) {
    const state = this.getState();
    const scope = normalizeScope({ sessionId, workspace, host });
    let brief = null;
    let effectiveAttached = false;
    if (briefId) {
      brief = state.briefs.find((b) => b.id === briefId);
      effectiveAttached = isEffectiveAttached(state, brief, scope);
    } else {
      const resolved = resolveSessionBrief(state, scope, { autoCreate: false });
      brief = resolved.brief;
      effectiveAttached = isEffectiveAttached(state, brief, scope);
    }
    if (!brief) throw new Error(briefId ? `Brief "${briefId}" not found.` : 'No Brief is currently bound to this session.');

    const activeGuardrails = this.getStopDoing().filter((g) => g.status === 'active');
    const commits = brief.commits || [];
    const established = commits.filter((c) => c.type === 'established');
    const assumed = commits.filter((c) => c.type === 'assumed' && !c.supersededBy);
    const killed = commits.filter((c) => c.type === 'killed');
    const turns = commits.filter((c) => c.type === 'turn');

    // Resolve language: explicit arg > content CJK heuristic
    let resolvedLang = lang === 'en' || lang === 'zh' ? lang : null;
    if (!resolvedLang) {
      const sampleText = [brief.title, ...commits.map((c) => c.text)].join(' ');
      resolvedLang = /[\u4e00-\u9fff]/.test(sampleText) ? 'zh' : 'en';
    }
    const isEn = resolvedLang === 'en';

    const lines = [];
    lines.push(`# ${brief.title || (isEn ? 'New Brief' : '新 Brief')}`);
    lines.push('');
    lines.push(
      isEn
        ? `> Status: ${effectiveAttached ? 'Active in chat' : 'Draft'} · Updated ${formatLocalTime(brief.updatedAt)}`
        : `> 状态：${effectiveAttached ? '已在对话生效' : '草稿'} · 更新于 ${formatLocalTime(brief.updatedAt)}`
    );
    lines.push('');

    if (established.length || turns.length) {
      if (turns.length === 0) {
        lines.push(isEn ? '## Confirmed' : '## 已确认');
        established.forEach((c) => lines.push(`- ${c.text}`));
        lines.push('');
      } else {
        const groups = [];
        let group = { turn: null, items: [] };
        for (const c of commits) {
          if (c.type === 'turn') {
            if (group.turn || group.items.length) groups.push(group);
            group = { turn: c, items: [] };
            continue;
          }
          if (c.type === 'established') group.items.push(c);
        }
        if (group.turn || group.items.length) groups.push(group);
        for (const g of groups) {
          if (g.turn) {
            lines.push(`## ⟳ ${g.turn.text}${g.turn.reason ? ` — ${g.turn.reason}` : ''}`);
          } else {
            lines.push(isEn ? '## Confirmed' : '## 已确认');
          }
          if (g.items.length) {
            g.items.forEach((c) => lines.push(`- ${c.text}`));
          } else if (g.turn) {
            lines.push(isEn ? '- *(No confirmed decisions in this phase yet)*' : '- *（本阶段暂无已确认决策）*');
          }
          lines.push('');
        }
      }
    }

    if (assumed.length || brief.openQuestion?.status === 'open') {
      lines.push(isEn ? '## Pending' : '## 待确认');
      assumed.forEach((c) => lines.push(isEn ? `- [ ] **Assumed**: ${c.text}` : `- [ ] **AI 推测**：${c.text}`));
      if (brief.openQuestion?.status === 'open') {
        lines.push(isEn ? `- [ ] **Open decision**: ${brief.openQuestion.text}` : `- [ ] **待决策**：${brief.openQuestion.text}`);
      }
      lines.push('');
    }

    if (killed.length) {
      lines.push(isEn ? '## Dropped' : '## 已排除');
      killed.forEach((c) => {
        let line = `- ~~${c.text}~~`;
        if (c.shift) line += ` → ${c.shift}`;
        if (c.reason) line += isEn ? ` *(Reason: ${c.reason})*` : `（原因：${c.reason}）`;
        lines.push(line);
      });
      lines.push('');
    }

    if (activeGuardrails.length) {
      lines.push(isEn ? '## Rules' : '## 规则');
      activeGuardrails.forEach((g) => {
        const ov = brief.overrides?.[g.id];
        if (ov) {
          lines.push(isEn ? `- ~~${g.title}~~ *(Override: ${ov.reason})*` : `- ~~${g.title}~~ *（例外：${ov.reason}）*`);
        } else {
          lines.push(`- ${g.title}`);
        }
      });
      lines.push('');
    }

    const safeName = (brief.title || 'brief')
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'brief';
    const filename = `${safeName}.md`;
    const markdown = lines.join('\n').trim() + '\n';

    let savedPath = null;
    if (save) {
      const candidates = [];
      if (outputDir) candidates.push(path.resolve(outputDir));
      const downloadsDir = path.join(os.homedir(), 'Downloads');
      if (!outputDir && fs.existsSync(downloadsDir)) candidates.push(downloadsDir);
      candidates.push(path.join(this.dataDir, 'exports'));

      for (const dir of candidates) {
        try {
          fs.mkdirSync(dir, { recursive: true });
          const full = path.join(dir, filename);
          fs.writeFileSync(full, markdown, 'utf8');
          savedPath = full;
          break;
        } catch {}
      }
    }

    return {
      filename,
      markdown,
      savedPath,
      lang: resolvedLang,
    };
  }
}
