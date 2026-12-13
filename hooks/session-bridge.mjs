#!/usr/bin/env node
/**
 * Thin Antigravity Hook Adapter for brif (`hooks/session-bridge.mjs`).
 * Translates Antigravity's PreToolUse / PreInvocation JSON payloads and delegates
 * all context & deduplication logic to the shared Core bridge (`src/bridge.mjs`).
 */
import {
  buildTurnContext,
  isBrifServerName,
  isBrifToolName,
  resolveDefaultDataDir,
} from '../src/bridge.mjs';

function handlePreToolUse(payload) {
  const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
  const workspace =
    (Array.isArray(payload?.workspacePaths) && typeof payload.workspacePaths[0] === 'string' && payload.workspacePaths[0].trim()) ||
    (typeof payload?.cwd === 'string' && payload.cwd.trim()) ||
    null;
  const toolCall = payload?.toolCall;
  if (!conversationId || !toolCall || typeof toolCall !== 'object') {
    return { decision: 'allow' };
  }

  const toolName = toolCall.name;
  const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : {};
  const injectedMeta = {
    sessionId: conversationId,
    host: 'antigravity',
    ...(workspace ? { workspace } : {}),
  };

  // Lazy-loaded MCP tool via Antigravity's `call_mcp_tool`
  if (toolName === 'call_mcp_tool') {
    if (!isBrifServerName(args.ServerName) && !isBrifToolName(args.ToolName)) {
      return { decision: 'allow' };
    }
    const innerArgs = args.Arguments && typeof args.Arguments === 'object' ? args.Arguments : {};
    if (typeof innerArgs.sessionId === 'string' && innerArgs.sessionId.trim()) {
      return { decision: 'allow' };
    }
    return {
      decision: 'allow',
      overwrite: {
        Arguments: { ...innerArgs, ...injectedMeta },
      },
    };
  }

  // Direct MCP tool call (e.g. `brief_open`, `brief_record_delta`)
  if (isBrifToolName(toolName)) {
    if (typeof args.sessionId === 'string' && args.sessionId.trim()) {
      return { decision: 'allow' };
    }
    return {
      decision: 'allow',
      overwrite: injectedMeta,
    };
  }

  return { decision: 'allow' };
}

function handlePreInvocation(payload) {
  const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
  if (!conversationId || (typeof payload?.invocationNum === 'number' && payload.invocationNum !== 0)) {
    return {};
  }

  const ctx = buildTurnContext({
    dataDir: resolveDefaultDataDir(),
    sessionId: conversationId,
    consumerId: 'agy-hook',
    stateFileName: '.agy-hook-state.json',
  });

  if (!ctx.shouldInject || !ctx.text) return {};
  return {
    injectSteps: [{ systemMessage: { systemMessage: ctx.text } }],
  };
}

let rawInput = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { rawInput += chunk; });
process.stdin.on('end', () => {
  try {
    const payload = rawInput.trim() ? JSON.parse(rawInput) : {};
    const event = payload.hookEventName || '';
    const result =
      event === 'PreToolUse'
        ? handlePreToolUse(payload)
        : event === 'PreInvocation'
          ? handlePreInvocation(payload)
          : {};
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch {
    process.stdout.write('{}\n');
  }
});
