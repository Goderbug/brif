export const antigravity = {
  requiresSession: true,
  session: meta => [meta.conversationId, meta.sessionId],
  pane: {
    'com.google.antigravity/ui': {
      entrypoints: [
        { type: 'aux_pane', title: 'Brief Card' },
        { type: 'global', title: 'Brief Card' },
      ],
    },
  },
};
