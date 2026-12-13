import { createHash } from 'node:crypto';

export const codex = {
  requiresSession: true,
  session(meta) {
    return [meta.threadId, meta.sessionId, meta.conversationId];
  },
  resource(html) {
    const digest = createHash('sha256').update(html).digest('hex').slice(0, 12);
    return `ui://brief-card/app-${digest}.html`;
  },
  acceptsSavedResource: uri => /^ui:\/\/brief-card\/app-[a-f0-9]{12}\.html$/.test(uri),
  pane: {
    'openai/ui': {
      preferredModelDisplayMode: 'fullscreen',
      entrypoints: [{ type: 'thread' }],
    },
  },
};
