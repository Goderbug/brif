#!/usr/bin/env node
/**
 * Brief Card MCP App Server (Zero-Dependency Node 22 stdio JSON-RPC 2.0)
 *
 * Implements MCP tools + SEP-1865 MCP App UI resource (`ui://brief-card/app.html`)
 * with Antigravity `aux_pane` + `global` entrypoints and persistent `${PLUGIN_DATA}` storage.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { formatEventSummary } from './store.mjs';
import { BriefStore } from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const APP_URI = 'ui://brief-card/app.html';
const SERVER_INFO = { name: 'brif', version: '0.5.0' };
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

// Parse --data_dir=..., --consumer_id=..., --session_id=... (defaults to ~/.brif)
let dataDir = path.join(os.homedir(), '.brif');
/** Optional override for this connection's event-consumer id. */
let explicitConsumerId = null;
/** Optional default chat session id for scoping Briefs to this conversation. */
let explicitSessionId = null;
/** Optional default workspace path for L2 project-level Brief scoping when sessionId is absent. */
let explicitWorkspace = null;
/** Optional host identifier (e.g. antigravity, dsh, claude-code) stored as binding metadata. */
let explicitHost = null;
/** When true (--session_mode=strict), reads without sessionId/workspace return clean unbound state instead of leaking global activeBriefId. */
let strictSession = false;
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg.startsWith('--data_dir=')) dataDir = arg.slice('--data_dir='.length);
  else if (arg === '--data_dir' && process.argv[i + 1]) dataDir = process.argv[++i];
  else if (arg.startsWith('--consumer_id=')) explicitConsumerId = arg.slice('--consumer_id='.length);
  else if (arg === '--consumer_id' && process.argv[i + 1]) explicitConsumerId = process.argv[++i];
  else if (arg.startsWith('--session_id=')) explicitSessionId = arg.slice('--session_id='.length);
  else if (arg === '--session_id' && process.argv[i + 1]) explicitSessionId = process.argv[++i];
  else if (arg.startsWith('--workspace=')) explicitWorkspace = arg.slice('--workspace='.length);
  else if (arg === '--workspace' && process.argv[i + 1]) explicitWorkspace = process.argv[++i];
  else if (arg.startsWith('--host=')) explicitHost = arg.slice('--host='.length);
  else if (arg === '--host' && process.argv[i + 1]) explicitHost = process.argv[++i];
  else if (arg === '--session_mode=strict') strictSession = true;
  else if (arg === '--session_mode' && process.argv[i + 1] === 'strict') { strictSession = true; i++; }
}

const store = new BriefStore(dataDir);

/**
 * Consumer identity for event cursors. A stdio MCP server serves exactly one client,
 * so the client's own name is a stable identity: mcp:<clientInfo.name>.
 */
let consumerName = 'unknown';
/** Fallback identity for clients that never send initialize (protocol-incomplete but tolerated). */
const DEFAULT_CONSUMER_ID = 'mcp:default';
let consumerId = explicitConsumerId || null;

function consumerFor(clientInfo) {
  consumerName = (clientInfo && clientInfo.name) || 'unknown';
  consumerId = explicitConsumerId || `mcp:${consumerName}`;
  try {
    store.registerConsumer(consumerId, { label: consumerName });
  } catch {
    /* a consumer registry failure must never break tool serving */
  }
  return consumerId;
}

const PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'Brief Card' },
      { type: 'global', title: 'Brief Card' },
    ],
  },
};

const MODEL_INLINE_META = {
  ui: { resourceUri: APP_URI },
};

const BOTH_INLINE_META = {
  ui: { resourceUri: APP_URI, visibility: ['model', 'app'] },
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

const BOTH_META = {
  ui: { visibility: ['model', 'app'] },
};

const TOOLS = [
  {
    name: 'brief_open',
    title: 'Open Brief',
    description:
      'Open or refresh the active Brief (renders an interactive side pane on MCP App hosts, or returns a structured Markdown view on text-only hosts). Call with `{}` to view confirmed decisions, AI assumptions, dropped items, and active rules.',
    inputSchema: { type: 'object', properties: {} },
    _meta: PANE_META,
  },
  {
    name: 'brief_record_delta',
    title: 'Record Decision Delta',
    description:
      'Primary write tool for the Brief commit stream. Append one or more semantic commits (established, assumed, killed with reason & optional shift, or turn to open a new phase when the direction changes without invalidating prior decisions). Optionally set title when still default.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Optional concise topic title (4–12 words).' },
        type: { type: 'string', enum: ['established', 'assumed', 'killed', 'turn'] },
        text: { type: 'string', description: 'Decision, assumption, or phase shift statement.' },
        shift: { type: 'string', description: 'When type="killed", what direction replaced it.' },
        reason: { type: 'string', description: 'When type="killed" or "turn", why it was rejected or pivoted.' },
        supersedeId: { type: 'string', description: 'Optional commit ID superseded by this delta.' },
        items: {
          type: 'array',
          description: 'Optional batch of deltas to append in a single call.',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['established', 'assumed', 'killed', 'turn'] },
              text: { type: 'string' },
              shift: { type: 'string' },
              reason: { type: 'string' },
              supersedeId: { type: 'string' },
            },
            required: ['type', 'text'],
          },
        },
      },
    },
    _meta: BOTH_INLINE_META,
  },
  {
    name: 'brief_triage_commit',
    title: 'Triage Brief Commit',
    description:
      'Inline disposition on an existing commit: confirm (assumed -> established), kill (with optional reason/shift), restore_assumed, or delete.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        action: { type: 'string', enum: ['confirm', 'kill', 'restore_assumed', 'delete'] },
        reason: { type: 'string' },
        shift: { type: 'string' },
        origin: { type: 'string', enum: ['agent', 'human'], description: 'Optional caller origin (panels pass "human").' },
      },
      required: ['id', 'action'],
    },
    _meta: BOTH_META,
  },
  {
    name: 'brief_export_md',
    title: 'Export Brief as Markdown',
    description:
      'Export the active (or specified) Brief as a clean, shareable Markdown document including confirmed decisions, pending assumptions, dropped items, and audited rules.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Optional Brief ID; defaults to active Brief.' },
        outputDir: { type: 'string', description: 'Optional directory path to save the .md file (defaults to ~/Downloads, falling back to dataDir/exports).' },
        save: { type: 'boolean', description: 'Whether to write the .md file to disk (default true).' },
        lang: { type: 'string', enum: ['en', 'zh'], description: 'Optional output language; auto-detected from Brief content if omitted.' },
      },
    },
    _meta: BOTH_META,
  },
  {
    name: 'brief_upsert',
    title: 'Create or Update Brief',
    description:
      'Create a new Brief or update the active Brief. Prefer brief_record_delta for incremental updates. Mark each assumption provenance explicitly as "assumed" (AI-inferred) or "you_said" (user-stated).',
    inputSchema: {
      type: 'object',
      properties: {
        reset: { type: 'boolean', description: 'Set true to start a brand-new brief and clear previous overrides/diffs.' },
        title: { type: 'string' },
        from: { type: 'string', description: 'The original user one-liner or source prompt.' },
        making: { type: 'string', description: 'One concise sentence describing what we are making.' },
        firstProof: { type: 'string', description: 'The smallest concrete validation proof.' },
        openQuestion: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            answer: { type: 'string' },
          },
        },
        assumptions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              text: { type: 'string' },
              provenance: { type: 'string', enum: ['assumed', 'you_said', 'edited'] },
            },
            required: ['text', 'provenance'],
          },
        },
        notDoing: { type: 'string' },
      },
    },
    _meta: MODEL_INLINE_META,
  },
  {
    name: 'brief_propose_diff',
    title: 'Propose Brief Diff',
    description:
      'Propose an explicit old → new diff on an existing commit without silently overwriting it. Pass commitId (preferred) or legacy target.',
    inputSchema: {
      type: 'object',
      properties: {
        commitId: { type: 'string', description: 'Exact commit ID to revise.' },
        target: { type: 'string', enum: ['making', 'firstProof', 'source', 'assumption', 'notDoing'] },
        assumptionId: { type: 'string' },
        newValue: { type: 'string' },
        reason: { type: 'string', description: 'Optional short rationale for the change.' },
      },
      required: ['newValue'],
    },
    _meta: MODEL_INLINE_META,
  },
  {
    name: 'brief_apply_diff',
    title: 'Apply Pending Diff',
    description: 'Apply the currently pending old → new diff to the Brief.',
    inputSchema: {
      type: 'object',
      properties: {
        origin: { type: 'string', enum: ['agent', 'human'] },
      },
    },
    _meta: BOTH_INLINE_META,
  },
  {
    name: 'brief_discard_diff',
    title: 'Discard Pending Diff',
    description: 'Discard the currently pending diff without modifying the Brief.',
    inputSchema: {
      type: 'object',
      properties: {
        origin: { type: 'string', enum: ['agent', 'human'] },
      },
    },
    _meta: BOTH_META,
  },
  {
    name: 'brief_undo_diff',
    title: 'Undo Last Applied Diff',
    description: 'Revert the most recently applied diff on the Brief.',
    inputSchema: { type: 'object', properties: {} },
    _meta: BOTH_META,
  },
  {
    name: 'brief_resolve_question',
    title: 'Resolve Open Decision',
    description: 'Answer the single blocking open question on the Brief, unlocking Start/Attach.',
    inputSchema: {
      type: 'object',
      properties: {
        answer: { type: 'string' },
        origin: { type: 'string', enum: ['agent', 'human'] },
      },
      required: ['answer'],
    },
    _meta: BOTH_INLINE_META,
  },
  {
    name: 'brief_attach',
    title: 'Attach Brief to Session',
    description:
      'Attach the Brief as the active session contract ("Start with this brief"). Fails if the blocking question is still open or a diff is still pending.',
    inputSchema: {
      type: 'object',
      properties: {
        origin: { type: 'string', enum: ['agent', 'human'] },
      },
    },
    _meta: BOTH_INLINE_META,
  },
  {
    name: 'brief_detach',
    title: 'Detach (Suspend) Brief',
    description:
      'Suspend/detach the currently attached Brief from the active session without deleting its contents or overrides.',
    inputSchema: {
      type: 'object',
      properties: {
        origin: { type: 'string', enum: ['agent', 'human'] },
      },
    },
    _meta: BOTH_META,
  },
  {
    name: 'brief_list',
    title: 'List Saved Briefs',
    description:
      'Return lightweight summaries (id, title, making, status, updatedAt) of all persisted Briefs so the agent can check semantic relevance and suggest continuing an existing Brief vs creating a new one.',
    inputSchema: { type: 'object', properties: {} },
    _meta: BOTH_META,
  },
  {
    name: 'brief_create',
    title: 'Create New Brief',
    description:
      'Create a brand-new draft Brief and switch to it while preserving all previous Briefs.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        from: { type: 'string' },
        making: { type: 'string' },
      },
    },
    _meta: BOTH_INLINE_META,
  },
  {
    name: 'brief_select',
    title: 'Switch Active Brief',
    description: 'Switch the active Brief to an existing saved Brief by its id.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
      },
      required: ['id'],
    },
    _meta: BOTH_INLINE_META,
  },
  {
    name: 'stop_doing_list',
    title: 'List Stop Doing Guardrails',
    description: 'Return all persisted personal Stop Doing anti-patterns (active and retired) from plugin storage.',
    inputSchema: { type: 'object', properties: {} },
    _meta: BOTH_META,
  },
  {
    name: 'stop_doing_add',
    title: 'Add Stop Doing Rule',
    description: 'Persist a new conditional Stop Doing anti-pattern so it surfaces as an auditable guardrail on briefs.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'What not to do (e.g. "Don\'t put a hero on a tool surface").' },
        why: { type: 'string', description: 'Why this pattern hurts.' },
        when: { type: 'string', description: 'Condition when it applies (e.g. "Tool surface", "Any project").' },
        source: { type: 'string' },
      },
      required: ['title'],
    },
    _meta: BOTH_META,
  },
  {
    name: 'stop_doing_update',
    title: 'Update Stop Doing Rule',
    description: 'Retire, restore, or permanently delete a Stop Doing entry.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        action: { type: 'string', enum: ['retire', 'restore', 'delete'] },
      },
      required: ['id', 'action'],
    },
    _meta: BOTH_META,
  },
  {
    name: 'guardrail_override',
    title: 'Override or Restore Guardrail',
    description:
      'Override an active Stop Doing guardrail for the current Brief (requires a non-empty auditable reason), or restore it.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Stop Doing rule ID.' },
        reason: { type: 'string', description: 'Required explicit justification when overriding.' },
        restore: { type: 'boolean', description: 'Set true to remove the override and restore the guardrail.' },
        origin: { type: 'string', enum: ['agent', 'human'] },
      },
      required: ['id'],
    },
    _meta: BOTH_META,
  },
  {
    name: 'brief_get_state',
    title: 'Get Brief State (App Only)',
    description: 'App-only tool to fetch the latest Brief and Stop Doing state.',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META,
  },
].map((tool) => ({
  ...tool,
  inputSchema: {
    ...tool.inputSchema,
    properties: {
      ...(tool.inputSchema?.properties || {}),
      sessionId: {
        type: 'string',
        description: 'Optional chat session ID to bind/isolate this Brief to a specific conversation.',
      },
    },
  },
}));

function formatRuleLine(g, overrides = {}) {
  const ov = overrides?.[g.id];
  const meta = [g.when, g.status !== 'active' ? g.status : ''].filter(Boolean).join(', ');
  const suffix = meta ? ` (${meta})` : '';
  if (ov) return `- [${g.id}] ~~${g.title}~~${suffix} *(Override: ${ov.reason})*`;
  return `- [${g.id}] ${g.title}${suffix}`;
}

function summarizeText(snapshot, prefix = '', { includeAllRules = false, humanEvents = [] } = {}) {
  const { brief, activeGuardrails, stopDoing, suggestedBrief } = snapshot;
  const lines = [];
  const humanBlock = formatEventSummary(humanEvents);
  if (humanBlock) {
    lines.push(humanBlock);
    lines.push('');
  }
  if (prefix) {
    lines.push(prefix);
    lines.push('');
  }

  if (!brief) {
    lines.push('# (No Brief bound to this session yet) [UNBOUND]');
    lines.push('');
    lines.push('- Start recording decisions with `brief_record_delta` (auto-creates a new Brief for this session), or create one with `brief_create`.');
    if (suggestedBrief) {
      lines.push(`- Or continue a saved Brief with \`brief_select({ id: "${suggestedBrief.id}" })\`: ${suggestedBrief.title}`);
    }
    const rulesToShow = includeAllRules ? (stopDoing || []) : (activeGuardrails || []);
    lines.push('');
    if (rulesToShow.length) {
      const label = includeAllRules
        ? `## Rules (${activeGuardrails.length} active / ${stopDoing.length} total)`
        : `## Rules (${activeGuardrails.length} active)`;
      lines.push(label);
      for (const g of rulesToShow) lines.push(formatRuleLine(g, {}));
    } else {
      lines.push('## Rules (0 active)');
    }
    return lines.join('\n');
  }

  const commits = brief.commits || [];
  lines.push(`# ${brief.title} [${brief.status.toUpperCase()}]`);

  const est = commits.filter((c) => c.type === 'established');
  const assumed = commits.filter((c) => c.type === 'assumed' && !c.supersededBy);
  const killed = commits.filter((c) => c.type === 'killed');
  const turns = commits.filter((c) => c.type === 'turn');

  if (est.length || turns.length) {
    if (turns.length === 0) {
      lines.push('');
      lines.push(`## Confirmed (${est.length})`);
      for (const c of est) lines.push(`- [${c.id}] ${c.text}`);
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
        lines.push('');
        if (g.turn) {
          lines.push(`## ⟳ [${g.turn.id}] ${g.turn.text}${g.turn.reason ? ` — ${g.turn.reason}` : ''}`);
          lines.push(`### Confirmed (${g.items.length})`);
          if (g.items.length === 0) lines.push('- *(No confirmed decisions in this phase yet)*');
        } else {
          lines.push(`## Confirmed (${g.items.length})`);
        }
        for (const c of g.items) lines.push(`- [${c.id}] ${c.text}`);
      }
    }
  }
  if (assumed.length) {
    lines.push('');
    lines.push(`## Assumed (${assumed.length})`);
    for (const c of assumed) lines.push(`- [${c.id}] ${c.text}`);
  }
  if (killed.length) {
    lines.push('');
    lines.push(`## Dropped (${killed.length})`);
    for (const c of killed) {
      let line = `- [${c.id}] ~~${c.text}~~`;
      if (c.shift) line += ` -> ${c.shift}`;
      if (c.reason) line += ` *(Reason: ${c.reason})*`;
      lines.push(line);
    }
  }
  if (brief.openQuestion?.status === 'open') {
    lines.push('');
    lines.push('## Open Decision (BLOCKING)');
    lines.push(`- ${brief.openQuestion.text}`);
    if (brief.openQuestion.options?.length) {
      lines.push(`  Options: ${brief.openQuestion.options.join(' / ')}`);
    }
  }
  if (brief.pendingDiff) {
    lines.push('');
    lines.push('## Suggested Edit (Pending)');
    lines.push(`- [${brief.pendingDiff.commitId}] "${brief.pendingDiff.oldValue}" -> "${brief.pendingDiff.newValue}"${brief.pendingDiff.reason ? ` (${brief.pendingDiff.reason})` : ''}`);
  }

  const rulesToShow = includeAllRules ? (stopDoing || []) : (activeGuardrails || []);
  lines.push('');
  if (rulesToShow.length) {
    const label = includeAllRules
      ? `## Rules (${activeGuardrails.length} active / ${stopDoing.length} total)`
      : `## Rules (${activeGuardrails.length} active)`;
    lines.push(label);
    for (const g of rulesToShow) {
      lines.push(formatRuleLine(g, brief.overrides));
    }
  } else {
    lines.push('## Rules (0 active)');
  }

  return lines.join('\n');
}

function readAppHtml() {
  const htmlPath = process.env.BRIEF_CARD_APP_HTML || path.join(PLUGIN_ROOT, 'ui', 'dist', 'app.html');
  if (!fs.existsSync(htmlPath)) {
    return `<!doctype html><html><body style="font-family:system-ui;padding:20px"><h2>Brief Card UI bundle not built yet</h2><p>Expected at ${htmlPath}</p></body></html>`;
  }
  return fs.readFileSync(htmlPath, 'utf8');
}

function handleToolCall(name, args = {}, meta = null) {
  try {
    let snapshot;
    let prefix = '';
    const isAgentCall = name !== 'brief_get_state' && args?.origin !== 'human';
    const metaSessionId =
      (typeof meta?.sessionId === 'string' && meta.sessionId.trim()) ||
      (typeof meta?.conversationId === 'string' && meta.conversationId.trim()) ||
      null;
    const sessionId =
      (typeof args?.sessionId === 'string' && args.sessionId.trim())
        ? args.sessionId.trim()
        : (metaSessionId || explicitSessionId);
    const metaWorkspace =
      (typeof meta?.workspace === 'string' && meta.workspace.trim()) || null;
    const workspace =
      (typeof args?.workspace === 'string' && args.workspace.trim())
        ? args.workspace.trim()
        : (metaWorkspace || explicitWorkspace);
    const metaHost =
      (typeof meta?.host === 'string' && meta.host.trim()) || null;
    const host =
      (typeof args?.host === 'string' && args.host.trim())
        ? args.host.trim()
        : (metaHost || explicitHost);
    const scopeOpts = { sessionId, workspace, host };
    const withSession = { ...args, ...scopeOpts };
    const effectiveConsumer = consumerId || explicitConsumerId || DEFAULT_CONSUMER_ID;

    switch (name) {
      case 'brief_open':
      case 'brief_get_state':
        snapshot = store.getSnapshot({ ...scopeOpts, strictSession });
        break;
      case 'brief_record_delta':
        snapshot = store.recordDelta(withSession);
        prefix = 'Recorded decision delta to Brief.';
        break;
      case 'brief_triage_commit':
        snapshot = store.triageCommit(withSession);
        prefix = `Updated commit ${args.id} (${args.action}).`;
        break;
      case 'brief_export_md': {
        const exported = store.exportMarkdown(args.id || null, {
          save: args.save !== false,
          outputDir: args.outputDir || null,
          lang: args.lang || null,
          ...scopeOpts,
        });
        const snapForScope = store.getSnapshot(scopeOpts);
        const humanEvents = isAgentCall ? store.consumeEvents(effectiveConsumer, { briefId: args.id || snapForScope.brief?.id || null, sessionId, workspace }) : [];
        const humanBlock = formatEventSummary(humanEvents);
        const header = [humanBlock, exported.savedPath ? `Saved to: ${exported.savedPath}` : ''].filter(Boolean).join('\n\n');
        return {
          content: [{ type: 'text', text: header ? `${header}\n\n${exported.markdown}` : exported.markdown }],
          structuredContent: exported,
        };
      }
      case 'brief_upsert':
        snapshot = store.upsertBrief(withSession);
        prefix = 'Brief updated.';
        break;
      case 'brief_propose_diff':
        snapshot = store.proposeDiff(withSession);
        prefix = `Diff proposed for ${snapshot.brief.pendingDiff.label}. Waiting for Apply/Discard.`;
        break;
      case 'brief_apply_diff':
        snapshot = store.applyDiff({ origin: args.origin || 'agent', ...scopeOpts });
        prefix = `Applied diff (${snapshot.brief.lastAppliedDiff?.label || ''}).`;
        break;
      case 'brief_discard_diff':
        snapshot = store.discardDiff({ origin: args.origin || 'agent', ...scopeOpts });
        prefix = 'Discarded pending diff.';
        break;
      case 'brief_undo_diff':
        snapshot = store.undoDiff(scopeOpts);
        prefix = 'Undone last applied diff.';
        break;
      case 'brief_resolve_question':
        snapshot = store.resolveQuestion(args.answer, { origin: args.origin || 'agent', ...scopeOpts });
        prefix = 'Open decision resolved. Brief is ready to attach.';
        break;
      case 'brief_attach':
        snapshot = store.attachBrief({ origin: args.origin || 'agent', ...scopeOpts });
        prefix = 'Brief attached to session.';
        break;
      case 'brief_detach':
        snapshot = store.detachBrief({ origin: args.origin || 'agent', ...scopeOpts });
        prefix = 'Brief detached (suspended) from session. All contents preserved.';
        break;
      case 'brief_list': {
        snapshot = store.getSnapshot({ ...scopeOpts, strictSession });
        const humanEvents = isAgentCall ? store.consumeEvents(effectiveConsumer, { briefId: snapshot.brief?.id || null, sessionId, workspace }) : [];
        const humanBlock = formatEventSummary(humanEvents);
        const listLines = (snapshot.briefs || []).map(
          (b) => `- [${b.id}] ${b.title} (${b.status}${b.isActive ? ', active' : ''}): ${b.summary || '(empty)'}`
        );
        const text = [humanBlock, `Saved Briefs (${snapshot.briefs.length}):\n${listLines.join('\n')}`].filter(Boolean).join('\n\n');
        return {
          content: [{ type: 'text', text }],
          structuredContent: snapshot,
        };
      }
      case 'brief_create':
        snapshot = store.createBrief(withSession);
        prefix = `Created new draft Brief "${snapshot.brief.title}". Previous Briefs preserved.`;
        break;
      case 'brief_select':
        snapshot = store.selectBrief(args.id, scopeOpts);
        prefix = `Switched active Brief to "${snapshot.brief.title}".`;
        break;
      case 'stop_doing_list': {
        snapshot = store.getSnapshot(scopeOpts);
        const humanEvents = isAgentCall ? store.consumeEvents(effectiveConsumer, { briefId: snapshot.brief?.id || null, sessionId, workspace }) : [];
        const prefixText = `Loaded ${snapshot.stopDoing.length} rules (${snapshot.activeGuardrails.length} active).`;
        return {
          content: [{ type: 'text', text: summarizeText(snapshot, prefixText, { includeAllRules: true, humanEvents }) }],
          structuredContent: snapshot,
        };
      }
      case 'stop_doing_add':
        store.addStopDoing(args);
        snapshot = store.getSnapshot(scopeOpts);
        prefix = `Saved Stop Doing rule: "${args.title}".`;
        break;
      case 'stop_doing_update':
        store.updateStopDoing(args);
        snapshot = store.getSnapshot(scopeOpts);
        prefix = `Stop Doing rule updated (${args.action}).`;
        break;
      case 'guardrail_override':
        snapshot = store.overrideGuardrail(withSession);
        prefix = args.restore ? 'Guardrail restored.' : `Guardrail overridden with reason: "${args.reason}".`;
        break;
      default:
        return {
          isError: true,
          content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        };
    }

    const humanEvents = isAgentCall ? store.consumeEvents(effectiveConsumer, { briefId: snapshot.brief?.id || null, sessionId, workspace }) : [];
    if (humanEvents.length) snapshot = store.getSnapshot(scopeOpts);
    return {
      content: [{ type: 'text', text: summarizeText(snapshot, prefix, { humanEvents }) }],
      structuredContent: snapshot,
    };
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
    };
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  // Notifications have no id
  if (id === undefined || id === null) return;

  if (method === 'initialize') {
    consumerFor(params?.clientInfo);
    const requested = params?.protocolVersion;
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : SUPPORTED_PROTOCOL_VERSIONS[0];
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: SERVER_INFO,
      },
    });
    return;
  }

  if (method === 'ping') {
    send({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }

  if (method === 'tools/call') {
    const result = handleToolCall(params?.name, params?.arguments || {}, params?._meta || null);
    send({ jsonrpc: '2.0', id, result });
    return;
  }

  if (method === 'resources/list') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: APP_URI,
            name: 'brif Side Pane',
            description: 'Append-only decision log & auditable rules side pane (MCP App).',
            mimeType: 'text/html;profile=mcp-app',
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      },
    });
    return;
  }

  if (method === 'resources/templates/list') {
    send({ jsonrpc: '2.0', id, result: { resourceTemplates: [] } });
    return;
  }

  if (method === 'resources/read') {
    if (params?.uri !== APP_URI) {
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown resource URI: ${params?.uri}` },
      });
      return;
    }
    send({
      jsonrpc: '2.0',
      id,
      result: {
        contents: [
          {
            uri: APP_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: readAppHtml(),
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      },
    });
    return;
  }

  send({
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    handleMessage(JSON.parse(trimmed));
  } catch (err) {
    send({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: `Parse error: ${err.message}` },
    });
  }
});
