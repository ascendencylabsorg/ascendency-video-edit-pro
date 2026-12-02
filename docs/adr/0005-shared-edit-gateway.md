# ADR 0005: One edit gateway for people and AI

- Status: Accepted
- Date: 2026-12-01
- Supersedes: nothing; refines the "open EDL" intent of ADR 0003 for the browser editor.

## Context

The editor must let a person and an AI assistant (built in, or an external agent such as Claude Code or Codex) change
the same project. Three properties of the existing code shaped the design:

1. `CommandManager` keeps undo history as command objects and applies ripple after each command runs.
2. `BatchCommand` runs child commands in sequence with no rollback, so a failure part-way leaves a partial edit.
3. `TracksSnapshotCommand` already publishes whole immutable track states, and the timeline has a preview overlay that
   shows uncommitted changes through the same renderer used for export.

## Decision

All changes that come from a plan go through `EditGateway` (`apps/web/src/editing`):

1. **Typed plans.** A plan is a zod-validated document: project, base revision, idempotency key, purpose, operations
   (`apply_look`, `remove_look`, `set_params` so far) and evidence. Planners never mutate the project.
2. **Content-addressed revisions.** A revision ID is a 64-bit FNV-1a fingerprint of the canonical JSON of the active
   scene's tracks (runtime audio buffers excluded). Any change by anyone produces a new ID, and returning to an earlier
   state returns its ID. A plan made against another revision is refused as stale.
3. **Staging on detached data.** Operations apply to immutable copies of the tracks. Nothing touches the live project
   until the whole plan has staged, so a plan applies completely or not at all.
4. **Protection on the element.** `element.protection` records what a person approved: source take, timing, words,
   look and styling, sound, and an optional role (opening, ending, title). It travels with the element and is covered by
   undo, redo, saving and the revision for free. The gateway enforces it by comparing each protected element before
   and after staging, so no combination of operations can change a protected aspect unnoticed. Roles are checked too:
   an ending must still end the film; an opening must still start it. Only `setProtection` with a human actor can
   change protection; agents can read it.
5. **Publish once.** A validated plan is published as one `EditTransactionCommand`. It declares that it already
   contains its consequences, so the command manager does not apply ripple a second time.
6. **Journal.** Each applied plan is recorded in `project.editing.journal` (storage version 32) with its key, plan hash,
   base and result revisions, actor and summary. Repeating a delivered plan has no effect; reusing a key for a different
   plan is refused.
7. **Preview through the real renderer.** A proposal is shown with the existing preview overlay, so the viewer uses the
   same compositor and effect code as export. Accepting discards the overlay and publishes the staged tracks.

## Consequences

- People and agents share one validation path; new operation kinds are added in one place with tests.
- Protection cannot be bypassed by omitting or rewording operations, because it is checked on the outcome.
- Stale plans must be re-proposed rather than silently rebased. Safe automatic rebasing is future work.
- The journal is a delivery log: undoing an applied plan does not make the same request deliverable again.
- Candidate renders beside the main viewer (several alternatives at once) need renderer isolation first; the
  shared compositor is a singleton today.
