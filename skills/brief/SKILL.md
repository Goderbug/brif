---
name: brief
description: >-
  Chat-first Brief Card workflow synchronized with brif MCP tools and side panels.
  Use when turning a vague idea into an append-only decision log, separating confirmed
  decisions from AI assumptions, recording direction turns vs rejected options, revising
  via explicit old→new diffs, or enforcing persistent Stop Doing rules.
---

# Brief Card — Append-Only Decision Log & Guardrail Protocol

Pair the conversation with the **brif** MCP tools. Keep the ledger high-signal: a short, accurate brief beats a noisy transcript.

## 3 Core Rules (Always Enforce)
1. **Strict Write Bar (Anti-Noise)**:
   - **`established` (Confirmed)**: ONLY when the user explicitly commits or makes a trade-off (*"就这么定 / 确认 / 选 A / 用这个 / let's go with…"*).
   - **`assumed` (Assumed)**: Default for exploratory ideas the user floats casually, tentative scope, or ANY inference made by the AI. **AI inferences NEVER self-promote to `established`.**
   - **Skip noise**: Do NOT record greetings, intermediate debugging, status chatter, or restatements of existing commits.
2. **Separate Direction Turns from Rejections**:
   - **`killed` (Dropped)**: Use when a specific option is explicitly rejected (*"不要做 / 排除 / 别用 / drop…"*). **Always include a concise `reason`** (and `shift` if replaced by another option).
   - **`turn` (Phase Shift)**: Use when the conversation naturally pivots to a new phase or focus without invalidating prior decisions. Never mass-kill earlier commits just to change direction.
   - **No silent overwrites**: To revise wording of an existing commit, call `brief_propose_diff({ commitId, newValue, reason })` instead of silently replacing it.
3. **Enforce Persistent Rules**:
   - Call `stop_doing_list` on cold start so active rules stay in view.
   - Overriding a rule requires an explicit, non-empty reason via `guardrail_override`.

## Standard Workflow
1. **Cold Start / Continuation**: Call `brief_list` and `stop_doing_list`. If the request relates to an existing Brief, **suggest** continuing it (`brief_select`) vs creating a new one (`brief_create`) — never silently switch.
2. **Record Deltas (`brief_record_delta`)**:
   - Record single or batched `items[]` right after clear decisions, assumptions, rejections, or phase turns.
   - Only auto-set `title` (4–12 concise words) while it is still the default (`New Brief` / `新 Brief`); never overwrite a user-edited title.
   - When panel updates arrive (such as `[brif] Panel updates since your last call` or live context sync), treat the updated Brief state as source of truth — never resurrect dropped assumptions.
3. **Revise & Resolve**: Use `brief_propose_diff` for edits to existing items, and `brief_resolve_question` only when an open blocking question exists.
4. **Capture Rules Naturally**: When the user states a lasting constraint (*"don't / never / avoid / 不要再 / 别用…"*), briefly ask whether to save it via `stop_doing_add`.
5. **Attach, Detach & Export**: Use `brief_attach` / `brief_detach` to control whether the Brief applies to the current chat, and `brief_export_md` when the user wants Markdown.
