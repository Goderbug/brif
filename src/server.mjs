#!/usr/bin/env node
/**
 * Brief Card MCP App Server (Node 20+, stdio JSON-RPC 2.0)
 *
 * Implements MCP tools + SEP-1865 MCP App UI resource (`ui://brief-card/app.html`)
 * with per-host identity resolution and presentation metadata.
 */
import fs from 'node:fs';
import { createAdapter } from './adapters/index.mjs';
import { createTools } from './mcp/tools.mjs';
import { resolveDefaultDataDir } from './bridge.mjs';

import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { BriefStore, formatEventSummary } from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');

const SERVER_INFO = { name: 'brif', version: JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'package.json'), 'utf8')).version };
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

// Parse --data_dir=..., --consumer_id=..., --session_id=... (defaults to ~/.brif)
let dataDir = resolveDefaultDataDir();
/** Optional override for this connection's event-consumer id. */
let explicitConsumerId = null;
/** Optional default chat session id for scoping Briefs to this conversation. */
let explicitSessionId = null;
/** Optional default workspace path for L2 project-level Brief scoping when sessionId is absent. */
let explicitWorkspace = null;
/** Optional host identifier stored as binding metadata. */
let explicitHost = null;
/** When true (--session_mode=strict), a missing session permits only unbound reads. */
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

const appHtml = readAppHtml();
const adapter = createAdapter({
  host: explicitHost, sessionId: explicitSessionId, workspace: explicitWorkspace, strictSession,
}, appHtml);
const APP_URI = adapter.resourceUri;
const TOOLS = createTools(adapter);
const readOnly = new Set(['brief_open', 'brief_get_state', 'brief_list', 'stop_doing_list']);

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

  if (snapshot.needsSessionBind) return 'SESSION_REQUIRED: Open Brif in a conversation to enable writes.';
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
    const { scope: scopeOpts, missing, hostScoped } = adapter.resolve(args, meta);
    const { sessionId, workspace } = scopeOpts;
    if (missing && !readOnly.has(name)) {
      throw new Error('SESSION_REQUIRED: No conversation ID. Reopen Brif in a conversation. No change was made.');
    }
    const readSnapshot = () => store.getSnapshot({ ...scopeOpts, strictSession: missing });
    const forPanel = state => hostScoped ? { ...state, hostScoped: true } : state;
    const isAgentCall = !missing && name !== 'brief_get_state' && args?.origin !== 'human';
    const withSession = { ...args, ...scopeOpts };
    const effectiveConsumer = consumerId || explicitConsumerId || DEFAULT_CONSUMER_ID;

    switch (name) {
      case 'brief_open':
      case 'brief_get_state':
        if (name === 'brief_get_state' && args.previewId !== undefined) {
          if (missing) throw Error('SESSION_REQUIRED: Open Brif in a conversation.');
          const b = store.getState().briefs.find(row=>row.id === args.previewId);
          if (!b) throw Error('Brief not found.');
          // No binding change, event consumption, model context or Clip bodies.
          const preview = {
            id:b.id, title:b.title, updatedAt:b.updatedAt, revision:b.revision || 0,
            commits:b.commits.filter(c=>!c.supersededBy).map(({type,text})=>({type,text})),
            clips:(b.clips || []).map(({title})=>({title})),
          };
          return {content:[{type:'text',text:'Preview only.'}],structuredContent:{sessionId,preview}};
        }
        snapshot = readSnapshot();
        break;
      case 'brief_confirmed_action':
        snapshot = store.changeConfirmed(withSession);
        return {content:[{type:'text',text:'Updated entry.'}],structuredContent:forPanel(snapshot)};
      case 'brief_clip_save':
        snapshot = store.saveClip(withSession);
        return {content:[{type:'text', text:'Saved Clip.'}], structuredContent:forPanel(snapshot)};
      case 'brief_clip_manage': {
        const data = store.manageClip(withSession);
        return {content:[{type:'text', text:'OK'}], structuredContent: args.action === 'read'
          ? {clip:data, sessionId, briefId:args.expectedBriefId} : forPanel(data)};
      }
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
        const snapForScope = readSnapshot();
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
        snapshot = readSnapshot();
        const humanEvents = isAgentCall ? store.consumeEvents(effectiveConsumer, { briefId: snapshot.brief?.id || null, sessionId, workspace }) : [];
        const humanBlock = formatEventSummary(humanEvents);
        const listLines = (snapshot.briefs || []).map(
          (b) => `- [${b.id}] ${b.title} (${b.status}${b.isActive ? ', active' : ''}): ${b.summary || '(empty)'}`
        );
        const text = [humanBlock, `Saved Briefs (${snapshot.briefs.length}):\n${listLines.join('\n')}`].filter(Boolean).join('\n\n');
        return {
          content: [{ type: 'text', text }],
          structuredContent: forPanel(snapshot),
        };
      }
      case 'brief_create':
        snapshot = store.createBrief(withSession);
        prefix = `Created new draft Brief "${snapshot.brief.title}". Previous Briefs preserved.`;
        break;
      case 'brief_select':
        snapshot = store.selectBrief(args.id, withSession);
        prefix = `Switched active Brief to "${snapshot.brief.title}".`;
        break;
      case 'stop_doing_list': {
        snapshot = readSnapshot();
        const humanEvents = isAgentCall ? store.consumeEvents(effectiveConsumer, { briefId: snapshot.brief?.id || null, sessionId, workspace }) : [];
        const prefixText = `Loaded ${snapshot.stopDoing.length} rules (${snapshot.activeGuardrails.length} active).`;
        return {
          content: [{ type: 'text', text: summarizeText(snapshot, prefixText, { includeAllRules: true, humanEvents }) }],
          structuredContent: forPanel(snapshot),
        };
      }
      case 'stop_doing_add':
        store.addStopDoing(args);
        snapshot = readSnapshot();
        prefix = `Saved Stop Doing rule: "${args.title}".`;
        break;
      case 'stop_doing_update':
        store.updateStopDoing(args);
        snapshot = readSnapshot();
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
    if (humanEvents.length) snapshot = readSnapshot();
    return {
      content: [{ type: 'text', text: summarizeText(snapshot, prefix, { humanEvents }) }],
      structuredContent: forPanel(snapshot),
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
            description: 'Side pane for decisions, clips and auditable rules (MCP App).',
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
    if (!adapter.accepts(params?.uri)) {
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
            uri: params.uri,
            mimeType: 'text/html;profile=mcp-app',
            text: appHtml,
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
