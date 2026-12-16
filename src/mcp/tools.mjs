export function createTools({ resourceUri: APP_URI, pane: PANE_META }) {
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

  return [
    {
      name: 'brief_confirmed_action', title: 'Manage a confirmed entry',
      description: 'Explicit sidebar actions only. Edit, move to review, move to Clips, delete or undo deletion.',
      inputSchema: {type:'object',properties:{
        expectedBriefId:{type:'string'}, expectedSessionId:{type:'string'}, id:{type:'string'},
        previousText:{type:'string'}, text:{type:'string'}, title:{type:'string'}, token:{type:'string'},
        action:{type:'string',enum:['edit','restore_assumed','clip','delete','undo_delete']},
      }, required:['expectedBriefId','expectedSessionId','id','action']}, _meta:APP_ONLY_META,
    },
    {
      name: 'brief_clip_save', title: 'Save a Clip',
      description: 'Only on explicit request, save a verbatim text excerpt to the selected Brief. Preserve indentation, newlines and code fences. Never classify a clip as a decision.',
      inputSchema: {type:'object', properties:{
        expectedBriefId:{type:'string',description:'Current selected Brief ID. Empty only for a new draft in an unbound conversation.'},
        text:{type:'string',minLength:1,maxLength:100000}, title:{type:'string'},
        origin:{type:'string',enum:['agent','human']},
      }, required:['expectedBriefId','text']}, _meta:BOTH_META,
    },
    {
      name: 'brief_clip_manage', title: 'Read or manage a Clip',
      description: 'Panel actions on one saved excerpt in the selected Brief.',
      inputSchema: {type:'object', properties:{
        expectedBriefId:{type:'string'}, id:{type:'string'}, title:{type:'string'},
        action:{type:'string',enum:['read','rename','delete']},
      }, required:['expectedBriefId','id','action']}, _meta:APP_ONLY_META,
    },
    {
      name: 'brief_open',
      title: 'Open Brief',
      description:
        'Open Brif in a Codex chat or refresh the current sidebar. Opening it does not start recording. Call with `{}` to view confirmed decisions, AI assumptions, dropped items, and active rules.',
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
          expectedBriefId: { type: 'string', description: 'For automatic capture, pass the attached Brief ID. Reject stale or suspended bindings.' },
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
          expectedBriefId: { type: 'string', description: 'For automatic capture, pass the attached Brief ID. Reject stale or suspended bindings.' },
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
          expectedSessionId: { type: 'string' },
          expectedBriefId: { type: 'string' },
          expectedRevision: { type: 'integer' },
          origin: { type: 'string', enum: ['agent', 'human'] },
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
      description: 'Fetch the current state, or a read-only preview of one saved Brief without changing the selection.',
      inputSchema: { type: 'object', properties: { previewId:{ type:'string', minLength:1 } } },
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
}
