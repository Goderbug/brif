/**
 * Host-agnostic Core Bridge for brif (`src/bridge.mjs`).
 *
 * Shared by any host adapter (Antigravity Hook, Claude Code Hook, DSH plugin,
 * or future local desktop App) so context formatting, event consumption, and
 * turn-level deduplication live in exactly one place.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BriefStore, formatEventSummary } from './store.mjs';

export const BRIF_TOOL_PREFIXES = ['brief_', 'stop_doing_', 'guardrail_'];

export function isBrifToolName(name) {
  return typeof name === 'string' && BRIF_TOOL_PREFIXES.some((p) => name.startsWith(p));
}

export function isBrifServerName(serverName) {
  if (typeof serverName !== 'string') return false;
  const s = serverName.toLowerCase();
  return s === 'brif' || s.includes('brief-card') || s.endsWith('_brif');
}

export function resolveDefaultDataDir(env = process.env) {
  if (env.BRIF_DATA_DIR && env.BRIF_DATA_DIR.trim()) return env.BRIF_DATA_DIR.trim();
  if (env.PLUGIN_DATA && env.PLUGIN_DATA.trim()) return env.PLUGIN_DATA.trim();
  return path.join(os.homedir(), '.brif');
}

function readBridgeState(statePath) {
  try {
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
}

function writeBridgeState(statePath, state) {
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const tmp = `${statePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, statePath);
  } catch {}
}

/**
 * Format a compact, model-ready summary of the active Brief plus any unread human actions.
 */
export function formatAttachedBriefSummary(snapshot, humanEvents = []) {
  const brief = snapshot?.brief;
  const parts = [];
  const humanBlock = formatEventSummary(humanEvents);
  if (humanBlock) parts.push(humanBlock);

  if (brief && brief.status === 'attached') {
    const commits = brief.commits || [];
    const established = commits.filter((c) => c.type === 'established' && !c.supersededBy);
    const turns = commits.filter((c) => c.type === 'turn' && !c.supersededBy);
    const assumed = commits.filter((c) => c.type === 'assumed' && !c.supersededBy);
    const killed = commits.filter((c) => c.type === 'killed');
    const overrides = brief.overrides || {};
    const activeRules = (snapshot.activeGuardrails || []).filter((r) => !overrides[r.id]);

    const lines = [`[brif ACTIVE BRIEF for this session: ${brief.title}]`];
    if (turns.length) lines.push('Latest direction: ' + turns.at(-1).text);
    if (established.length) {
      lines.push('Confirmed:');
      for (const c of established) lines.push(`- ${c.text}`);
    }
    if (assumed.length) {
      lines.push('AI Assumed (unconfirmed):');
      for (const c of assumed) lines.push(`- ${c.text}`);
    }
    if (killed.length) {
      lines.push('Ruled Out:');
      for (const c of killed) lines.push(`- ${c.text}${c.reason ? ` (${c.reason})` : ''}`);
    }
    if (activeRules.length) {
      lines.push('Active Guardrails:');
      for (const r of activeRules) lines.push(`- ${r.title}${r.reason ? `: ${r.reason}` : ''}`);
    }
    if (brief.openQuestion && brief.openQuestion.status === 'open') {
      lines.push(`Open Question: ${brief.openQuestion.text || brief.openQuestion.prompt || ''}`);
    }
    parts.push(lines.join('\n'));
  }

  return parts.join('\n\n').trim();
}

/**
 * Compute whether the host should inject a turn-start context message for the given scope.
 * Deduplicates unchanged turns so hosts never waste tokens re-injecting identical Briefs.
 *
 * @returns {{ shouldInject: boolean, text: string, reason: string }}
 */
export function buildTurnContext({
  dataDir = resolveDefaultDataDir(),
  sessionId = null,
  workspace = null,
  consumerId = 'brif-bridge',
  force = false,
  stateFileName = '.brif-bridge-state.json',
} = {}) {
  const sid = typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim() : null;
  const ws = typeof workspace === 'string' && workspace.trim() ? path.resolve(workspace.trim()) : null;
  const scopeKey = sid || (ws ? `ws:${ws}` : null);
  if (!scopeKey) {
    return { shouldInject: false, text: '', reason: 'no_scope' };
  }

  // Never create an empty brief-state.json on disk just from a turn-start check.
  const briefFile = path.join(dataDir, 'brief-state.json');
  if (!fs.existsSync(briefFile)) {
    return { shouldInject: false, text: '', reason: 'no_state' };
  }

  const store = new BriefStore(dataDir);
  const snapshot = store.getSnapshot({ sessionId: sid, workspace: ws });
  const bridgeStatePath = path.join(dataDir, stateFileName);
  const bridgeState = readBridgeState(bridgeStatePath);
  const prev = bridgeState[scopeKey] || null;

  const brief = snapshot.brief;
  const briefId = brief ? brief.id : null;
  const humanEvents = briefId && (prev || brief.status === 'attached')
    ? store.consumeEvents(consumerId, { briefId, sessionId: sid, workspace: ws })
    : [];

  if (!brief || brief.status !== 'attached') {
    if (prev || humanEvents.length) {
      delete bridgeState[scopeKey];
      writeBridgeState(bridgeStatePath, bridgeState);
    }
    if (humanEvents.length) {
      const msg = formatEventSummary(humanEvents);
      if (msg) return { shouldInject: true, text: msg, reason: 'detached' };
    }
    if (prev) return { shouldInject: true, text: '[brif inactive] Stop automatic capture.', reason: 'detached' };
    return { shouldInject: false, text: '', reason: brief ? 'draft' : 'unbound' };
  }

  const guardrailsFp = (snapshot.activeGuardrails || []).map((r) => r.id).sort().join(',');
  const overridesFp = Object.keys(brief.overrides || {}).sort().join(',');
  const fingerprint = `${brief.id}:${brief.revision}:${guardrailsFp}:${overridesFp}`;

  if (!force && prev === fingerprint && humanEvents.length === 0) {
    return { shouldInject: false, text: '', reason: 'unchanged' };
  }

  bridgeState[scopeKey] = fingerprint;
  writeBridgeState(bridgeStatePath, bridgeState);

  const summary = formatAttachedBriefSummary(snapshot, humanEvents);
  if (!summary) return { shouldInject: false, text: '', reason: 'empty' };

  return {
    shouldInject: true,
    briefId,
    text: summary,
    reason: prev ? 'updated' : 'attached',
  };
}
