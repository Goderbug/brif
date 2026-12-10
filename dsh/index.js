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
const BUILD = '0.2.4';
const DATA_DIR = process.env.BRIF_DATA_DIR || path.join(os.homedir(), '.brif');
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
    available: true,
    dataDir: DATA_DIR,
    activeBriefId: active.id,
    briefs: state.briefs.map((brief) => ({
      id: String(brief.id ?? ''),
      title: String(brief.title ?? ''),
      status: String(brief.status ?? 'draft'),
    })),
    brief: {
      id: String(active.id ?? ''),
      title: String(active.title ?? ''),
      from: active.from ? String(active.from) : '',
      status: String(active.status ?? 'draft'),
      updatedAt: active.updatedAt ?? null,
      commits: Array.isArray(active.commits) ? active.commits.map(pickCommit) : [],
      openQuestion:
        active.openQuestion?.status === 'open'
          ? {
              text: String(active.openQuestion.text ?? ''),
              options: Array.isArray(active.openQuestion.options)
                ? active.openQuestion.options.map(String)
                : [],
            }
          : null,
      pendingDiff: active.pendingDiff
        ? {
            commitId: String(active.pendingDiff.commitId ?? ''),
            oldValue: String(active.pendingDiff.oldValue ?? ''),
            newValue: String(active.pendingDiff.newValue ?? ''),
            reason: active.pendingDiff.reason ? String(active.pendingDiff.reason) : '',
          }
        : null,
    },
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
function toToolCall(action) {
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

export const inject = ['webServer', 'tools', 'skills'];

function registerRoute(ctx, path, handler) {
  try {
    ctx.webServer.register({ kind: 'exact', path, handler });
  } catch (error) {
    console.warn(`[brif-pane] route ${path} not registered:`, error);
  }
}

export function apply(ctx) {
  registerBundledSkill(ctx);

  registerRoute(ctx, ROUTE_STATE, (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method not allowed' });
      return;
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
    } catch (error) {
      sendJson(res, 500, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
