---
name: brief
description: >-
  Chat-first Brief Card workflow synchronized with the Antigravity side pane MCP App.
  Use when turning a vague idea or one-liner into an append-only semantic decision log,
  tracking settled consensus vs AI assumptions vs rejected shifts, revising via explicit
  old→new diffs, exporting Markdown, or enforcing persistent Stop Doing guardrails.
---

# Brief Card — Append-Only Decision Log & Guardrail Protocol

This skill pairs your normal Antigravity conversation with the **Brief Card MCP App** (`brief-card_brief-card`) in the side pane.

## 3 Core Product Values (Always Enforce)
1. **Keep confirmed decisions in view (Anti-Drift)**: Keep the side-pane decision log synchronized via `brief_record_delta` so confirmed decisions (`established`) and dropped options (`killed` + `shift` + `reason`) stay visible without scrolling 10 screens up.
2. **Expose AI assumptions vs confirmed decisions (Anti-Blind-Trust)**: Any AI-inferred assumption MUST be recorded as `type: "assumed"` so it surfaces in amber for the user to **Confirm (`确认`)** or **Drop (`排除`)**. Never silently overwrite an existing item — always propose an explicit **Suggested edit (`建议修改`)** via `brief_propose_diff({ commitId, newValue, reason })`.
3. **Enforce persistent Rules**: Call `stop_doing_list` before drafting so active personal rules surface on the Brief. Overriding a rule requires an explicit non-empty reason via `guardrail_override`.

## Standard Workflow
1. **Semantic Continuation Check**: On cold start or `/brief`, call `brief_list` and `stop_doing_list`. If the user's request is semantically related to a saved Brief, **suggest** continuing it (`brief_select`) vs creating a new one (`brief_create`) — **NEVER silently switch or overwrite**.
2. **Record Deltas (`brief_record_delta`)**:
   - When the user shares an idea or confirms a point, call `brief_record_delta` (single or batch `items[]`) with `established` (Confirmed), `assumed` (Assumed), or `killed` (Dropped, with optional `shift` and `reason`).
   - Only auto-set `title` (4–12 concise words) when the active Brief still has a default name (`新 Brief` / `New Brief`); never overwrite a user-customized title.
   - Trigger cues: *"就这么定 / 确认 / 改成 / 不要做 / 排除 / 别用"* → immediately record the delta or propose a suggested edit.
3. **Revise via Suggested Edit**: To modify an existing item's wording, call `brief_propose_diff({ commitId, newValue, reason })` so the user can **Apply (`应用`)** or **Discard (`忽略`)**.
4. **Capture Rules Naturally**: When the user says *"don't / never / avoid / 不要再 / 别用…"*, ask briefly if they want to save it to **Rules (`规则库`)** via `stop_doing_add`.
5. **Apply to Chat, Detach & Export**: Use `brief_attach` / `brief_detach` (or side-pane **Apply to chat (`应用到对话`)** / **Detach (`停止应用`)**), and `brief_export_md` (or `.md`) to export clean bilingual Markdown anytime.
