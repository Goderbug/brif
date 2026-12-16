import { codex } from './codex.mjs';

const baseUri = 'ui://brief-card/app.html';
const first = (...values) => values.find(v => typeof v === 'string' && v.trim())?.trim() || null;
const generic = { session: () => [], pane: {} };
const profileFor = host => host === 'codex' ? codex : generic;

export function createAdapter(options, html) {
  const adapter = profileFor(options.host);
  const resourceUri = adapter.resource?.(html) || baseUri;
  return {
    resourceUri,
    pane: { ui: { resourceUri }, ...adapter.pane },
    accepts: uri => uri === baseUri || uri === resourceUri || !!adapter.acceptsSavedResource?.(uri),
    resolve(args, meta) {
      meta ??= {};
      const host = first(options.host, meta.host, args.host);
      const profile = profileFor(host);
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
