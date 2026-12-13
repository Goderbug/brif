import { codex } from './codex.mjs';
import { antigravity } from './antigravity.mjs';

const baseUri = 'ui://brief-card/app.html';
const first = (...values) => values.find(v => typeof v === 'string' && v.trim())?.trim() || null;
const generic = { session: () => [], pane: {} };
const adapters = new Map([['codex', codex], ['antigravity', antigravity]]);

export function createAdapter(options, html) {
  const adapter = adapters.get(options.host) || generic;
  const resourceUri = adapter.resource?.(html) || baseUri;
  // Older Antigravity installs used an unnamed server. Keep their entrypoints.
  const legacy = options.host ? {} : antigravity.pane;
  return {
    resourceUri,
    pane: { ui: { resourceUri }, ...legacy, ...adapter.pane },
    accepts: uri => uri === baseUri || uri === resourceUri || !!adapter.acceptsSavedResource?.(uri),
    resolve(args, meta) {
      meta ??= {};
      const host = first(options.host, meta.host, args.host);
      const profile = adapters.get(host) || adapter;
      const hostId = first(...profile.session(meta));
      const sessionId = first(hostId, args.sessionId,
        meta.sessionId, meta.conversationId, options.sessionId);
      const missing = !sessionId && !!(profile.requiresSession || options.strictSession);
      // Session-capable clients must never implicitly change the shared workspace.
      const workspace = missing ? null : first(args.workspace, meta.workspace, options.workspace);
      return { scope: { sessionId, workspace, host }, missing, hostScoped: !!hostId };
    },
  };
}
