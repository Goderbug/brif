import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function formatLocalTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const VALID_COMMIT_TYPES = new Set(['established', 'assumed', 'killed']);
const VALID_PROVENANCE = new Set(['assumed', 'you_said', 'edited']);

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

function normalizeCommit(raw = {}) {
  const type = VALID_COMMIT_TYPES.has(raw.type) ? raw.type : 'established';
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

function blankBrief(input = {}) {
  return {
    id: `brief-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: typeof input.title === 'string' && input.title.trim() ? input.title.trim() : DEFAULT_TITLE,
    from: typeof input.from === 'string' ? input.from.trim() : '',
    commits: [],
    openQuestion: null,
    overrides: {},
    status: 'draft', // 'draft' | 'attached'
    attachedAt: null,
    pendingDiff: null,
    lastAppliedDiff: null,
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
    version: 3,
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
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch {}
  const initial = fallbackFn();
  atomicWriteJson(filePath, initial);
  return initial;
}

export class BriefStore {
  constructor(dataDir) {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.briefPath = path.join(this.dataDir, 'brief-state.json');
    this.stopPath = path.join(this.dataDir, 'stop-doing.json');
  }

  getState() {
    const raw = readJsonOr(this.briefPath, defaultState);
    if (raw && raw.version === 3 && Array.isArray(raw.briefs) && raw.briefs.length) {
      if (!raw.briefs.some((b) => b.id === raw.activeBriefId)) {
        raw.activeBriefId = raw.briefs[0].id;
      }
      return raw;
    }
    // Seamless migration from v2 (multi-brief 5-field) or v1 (single brief)
    if (raw && Array.isArray(raw.briefs) && raw.briefs.length) {
      const migrated = {
        version: 3,
        activeBriefId: raw.activeBriefId || raw.briefs[0].id,
        briefs: raw.briefs.map(migrateBrief),
      };
      if (!migrated.briefs.some((b) => b.id === migrated.activeBriefId)) {
        migrated.activeBriefId = migrated.briefs[0].id;
      }
      atomicWriteJson(this.briefPath, migrated);
      return migrated;
    }
    if (raw && typeof raw === 'object' && raw.id) {
      const m = migrateBrief(raw);
      const migrated = { version: 3, activeBriefId: m.id, briefs: [m] };
      atomicWriteJson(this.briefPath, migrated);
      return migrated;
    }
    const fresh = defaultState();
    atomicWriteJson(this.briefPath, fresh);
    return fresh;
  }

  saveState(state) {
    state.version = 3;
    atomicWriteJson(this.briefPath, state);
    return state;
  }

  getBrief() {
    const state = this.getState();
    return state.briefs.find((b) => b.id === state.activeBriefId) || state.briefs[0];
  }

  saveBrief(brief) {
    const state = this.getState();
    brief.updatedAt = new Date().toISOString();
    const idx = state.briefs.findIndex((b) => b.id === brief.id);
    if (idx >= 0) state.briefs[idx] = brief;
    else state.briefs.unshift(brief);
    state.activeBriefId = brief.id;
    this.saveState(state);
    return brief;
  }

  listBriefs() {
    const state = this.getState();
    return state.briefs.map((b) => {
      const making = (b.commits || []).find((c) => c.id === 'making');
      const firstEst = making || (b.commits || []).find((c) => c.type === 'established');
      return {
        id: b.id,
        title: b.title || DEFAULT_TITLE,
        summary: firstEst ? firstEst.text : '',
        commitCount: (b.commits || []).length,
        status: b.status || 'draft',
        updatedAt: b.updatedAt,
        isActive: b.id === state.activeBriefId,
      };
    });
  }

  createBrief(input = {}) {
    const state = this.getState();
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
    state.activeBriefId = next.id;
    this.saveState(state);
    return this.getSnapshot();
  }

  selectBrief(id) {
    const state = this.getState();
    const found = state.briefs.find((b) => b.id === id);
    if (!found) throw new Error(`Brief "${id}" not found.`);
    state.activeBriefId = found.id;
    this.saveState(state);
    return this.getSnapshot();
  }

  detachBrief() {
    const brief = this.getBrief();
    brief.status = 'draft';
    this.saveBrief(brief);
    return this.getSnapshot();
  }

  getStopDoing() {
    const list = readJsonOr(this.stopPath, defaultStopDoing);
    return Array.isArray(list) ? list : defaultStopDoing();
  }

  saveStopDoing(list) {
    atomicWriteJson(this.stopPath, list);
    return list;
  }

  getSnapshot() {
    const state = this.getState();
    const brief = state.briefs.find((b) => b.id === state.activeBriefId) || state.briefs[0];
    const stopDoing = this.getStopDoing();
    const activeGuardrails = stopDoing.filter((item) => item.status === 'active');
    const commits = brief.commits || [];
    return {
      brief,
      briefs: this.listBriefs(),
      activeBriefId: brief.id,
      stopDoing,
      activeGuardrails,
      summary: {
        status: brief.status,
        hasOpenQuestion: brief.openQuestion?.status === 'open',
        hasPendingDiff: Boolean(brief.pendingDiff),
        establishedCount: commits.filter((c) => c.type === 'established').length,
        assumedCount: commits.filter((c) => c.type === 'assumed' && !c.supersededBy).length,
        killedCount: commits.filter((c) => c.type === 'killed').length,
        activeGuardrailCount: activeGuardrails.length,
        overriddenGuardrailCount: Object.keys(brief.overrides || {}).length,
        totalBriefs: state.briefs.length,
      },
    };
  }

  /**
   * Primary v3 write API: append one or more semantic commits (established / assumed / killed).
   */
  recordDelta(input = {}) {
    const brief = this.getBrief();
    if (typeof input.title === 'string' && input.title.trim()) {
      brief.title = input.title.trim();
    }
    const batch = Array.isArray(input.items) && input.items.length
      ? input.items
      : (input.text ? [input] : []);

    if (!batch.length) {
      throw new Error('Provide either { type, text } or a non-empty items[] array.');
    }

    brief.commits = brief.commits || [];
    for (const raw of batch) {
      const nc = normalizeCommit(raw);
      if (!nc) continue;
      if (raw.supersedeId) {
        const prev = brief.commits.find((c) => c.id === raw.supersedeId);
        if (prev) prev.supersededBy = nc.id;
      }
      brief.commits.push(nc);
    }

    this.saveBrief(brief);
    return this.getSnapshot();
  }

  /**
   * Inline triage on an existing commit: confirm (assumed -> established), kill, or restore.
   */
  triageCommit({ id, action, reason = '', shift = '' }) {
    const brief = this.getBrief();
    const target = (brief.commits || []).find((c) => c.id === id);
    if (!target) throw new Error(`Commit "${id}" not found.`);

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
      brief.commits = brief.commits.filter((c) => c.id !== id);
    } else {
      throw new Error(`Unsupported triage action "${action}". Use confirm, kill, restore_assumed, or delete.`);
    }

    this.saveBrief(brief);
    return this.getSnapshot();
  }

  /**
   * Flexible upsert: updates title/openQuestion/commits, and remains compatible with legacy fields.
   */
  upsertBrief(input = {}) {
    const cur = this.getBrief();
    const base = input.reset ? blankBrief(input) : { ...cur, commits: [...(cur.commits || [])] };

    if (typeof input.title === 'string' && input.title.trim()) base.title = input.title.trim();
    if (typeof input.from === 'string' && input.from.trim()) base.from = input.from.trim();

    if (Array.isArray(input.commits)) {
      base.commits = input.commits.map(normalizeCommit).filter(Boolean);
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
      };
    }

    this.saveBrief(base);
    return this.getSnapshot();
  }

  resolveQuestion(answer) {
    const val = String(answer || '').trim();
    if (!val) throw new Error('Answer cannot be empty.');
    const brief = this.getBrief();
    if (!brief.openQuestion || brief.openQuestion.status !== 'open') {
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
    this.saveBrief(brief);
    return this.getSnapshot();
  }

  proposeDiff({ commitId, target, assumptionId, newValue, reason }) {
    const next = String(newValue || '').trim();
    if (!next) throw new Error('newValue is required.');
    const brief = this.getBrief();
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
      label: commit.type === 'assumed' ? 'Assumed' : commit.type === 'killed' ? 'Dropped' : 'Confirmed',
      oldValue: commit.text,
      newValue: next,
      reason: reason ? String(reason).trim() : '',
      createdAt: new Date().toISOString(),
    };
    this.saveBrief(brief);
    return this.getSnapshot();
  }

  applyDiff() {
    const brief = this.getBrief();
    const diff = brief.pendingDiff;
    if (!diff) throw new Error('No pending diff to apply.');

    const commit = (brief.commits || []).find((c) => c.id === diff.commitId);
    if (!commit) throw new Error(`Commit "${diff.commitId}" no longer exists.`);

    const record = { ...diff, oldType: commit.type, appliedAt: new Date().toISOString() };
    commit.text = diff.newValue;
    if (commit.type === 'assumed') commit.type = 'established';

    brief.lastAppliedDiff = record;
    brief.pendingDiff = null;
    this.saveBrief(brief);
    return this.getSnapshot();
  }

  discardDiff() {
    const brief = this.getBrief();
    if (!brief.pendingDiff) throw new Error('No pending diff to discard.');
    brief.pendingDiff = null;
    this.saveBrief(brief);
    return this.getSnapshot();
  }

  undoDiff() {
    const brief = this.getBrief();
    if (brief.pendingDiff) throw new Error('Apply or discard the pending diff first.');
    const diff = brief.lastAppliedDiff;
    if (!diff) throw new Error('No applied diff to undo.');

    const commit = (brief.commits || []).find((c) => c.id === diff.commitId);
    if (commit) {
      commit.text = diff.oldValue;
      if (diff.oldType) commit.type = diff.oldType;
    }

    brief.lastAppliedDiff = null;
    this.saveBrief(brief);
    return this.getSnapshot();
  }

  attachBrief() {
    const state = this.getState();
    const brief = state.briefs.find((b) => b.id === state.activeBriefId) || state.briefs[0];
    if (brief.pendingDiff) {
      throw new Error('Cannot attach while a diff is pending. Apply or discard it first.');
    }
    if (brief.openQuestion && brief.openQuestion.status === 'open') {
      throw new Error(`Cannot attach while blocking question is open: "${brief.openQuestion.text}"`);
    }
    state.briefs.forEach((b) => {
      if (b.id !== brief.id && b.status === 'attached') b.status = 'draft';
    });
    brief.status = 'attached';
    brief.attachedAt = brief.attachedAt || new Date().toISOString();
    brief.updatedAt = new Date().toISOString();
    this.saveState(state);
    return this.getSnapshot();
  }

  addStopDoing({ title, why = '', when = 'Any project', source = 'User' }) {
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
  }

  updateStopDoing({ id, action }) {
    const list = this.getStopDoing();
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) throw new Error(`Stop Doing entry "${id}" not found.`);
    if (action === 'retire') list[idx].status = 'retired';
    else if (action === 'restore') list[idx].status = 'active';
    else if (action === 'delete') list.splice(idx, 1);
    else throw new Error(`Unsupported action "${action}". Use retire, restore, or delete.`);
    this.saveStopDoing(list);
    return this.getSnapshot();
  }

  overrideGuardrail({ id, reason, restore = false }) {
    const brief = this.getBrief();
    brief.overrides = brief.overrides || {};
    if (restore) {
      delete brief.overrides[id];
    } else {
      const cleanReason = String(reason || '').trim();
      if (!cleanReason) throw new Error('An explicit reason is required to override a Stop Doing guardrail.');
      const rule = this.getStopDoing().find((x) => x.id === id);
      if (!rule) throw new Error(`Guardrail "${id}" not found in Stop Doing.`);
      brief.overrides[id] = {
        ruleId: id,
        title: rule.title,
        reason: cleanReason,
        overriddenAt: new Date().toISOString(),
      };
    }
    this.saveBrief(brief);
    return this.getSnapshot();
  }

  /**
   * Generate a clean, shareable Markdown document for the active (or specified) Brief,
   * and optionally write it directly to disk (~/Downloads by default, fallback to dataDir/exports).
   */
  exportMarkdown(briefId = null, { save = true, outputDir = null, lang = null } = {}) {
    const state = this.getState();
    const brief = briefId
      ? state.briefs.find((b) => b.id === briefId)
      : state.briefs.find((b) => b.id === state.activeBriefId) || state.briefs[0];
    if (!brief) throw new Error(`Brief "${briefId}" not found.`);

    const activeGuardrails = this.getStopDoing().filter((g) => g.status === 'active');
    const commits = brief.commits || [];
    const established = commits.filter((c) => c.type === 'established');
    const assumed = commits.filter((c) => c.type === 'assumed' && !c.supersededBy);
    const killed = commits.filter((c) => c.type === 'killed');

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
        ? `> Status: ${brief.status === 'attached' ? 'Active in chat' : 'Draft'} · Updated ${formatLocalTime(brief.updatedAt)}`
        : `> 状态：${brief.status === 'attached' ? '已在对话生效' : '草稿'} · 更新于 ${formatLocalTime(brief.updatedAt)}`
    );
    lines.push('');

    if (established.length) {
      lines.push(isEn ? '## Confirmed' : '## 已确认');
      established.forEach((c) => lines.push(`- ${c.text}`));
      lines.push('');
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
