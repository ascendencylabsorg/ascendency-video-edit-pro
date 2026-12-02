# Engineering programme: AI-assisted cinematic editing

The public record of the work that takes the editor from a timeline into an AI-native creative tool. Code and approved
documents live on GitHub; this page says what exists, who owns what, and what is next. Status words are exact:
NOT STARTED, IN PROGRESS, IMPLEMENTED (on a branch, tested), LIVE (deployed and verified on the live site).

## First milestone

> "Make these selected clips warmer. Preserve my title and ending. Show me the change."

A person adjusts a title and protects the ending; asks for a warmer treatment of selected clips; sees a structured
proposal previewed through the real renderer; accepts it; the protected title and ending are untouched; undo, redo,
reload and export all agree.

## Lanes

| Lane | Scope | Owner | Status |
|---|---|---|---|
| Core editing | Plans, revisions, protection, transactions, journal ([ADR 0005](../adr/0005-shared-edit-gateway.md)) | Claude Code | IMPLEMENTED |
| Renderer and colour | Local WASM build with a runtime build ID, `colour-grade` shader ([contract](contracts/colour-grade-v1.md)) | Codex | IN PROGRESS |
| Director and product | Director panel, protection controls, on-device planner | Claude Code | IMPLEMENTED |
| Independent review | Codex reviews Claude's core; Claude reviews Codex's renderer; end-to-end evidence | Both | IN PROGRESS |
| Creative intelligence | Style recipes, taste records, teach by demonstration, auditions | Not yet assigned | NOT STARTED |
| Agent connection | Local companion and MCP so Claude Code and Codex can direct the editor through the gateway | Not yet assigned | NOT STARTED |

## Contracts between lanes

- `docs/engineering/contracts/colour-grade-v1.md`: the shader's inputs and arithmetic, with golden vectors generated
  from the CPU reference (`apps/web/src/colour/grade.ts`). Both implementations are tested against them.

## Next, in dependency order

1. Integrate the renderer lane; prove the look in preview and in a decoded export (milestone acceptance).
2. Agent connection (companion + MCP) so external models plan through the same gateway.
3. Two-source transitions with handle planning; then style recipes composed from looks, titles and transitions.
4. Taste records from controlled comparisons; teach-by-demonstration for titles and captions.
5. Source analysis with measured word timing; transcript-aware edits; anchored reaction notes.

The full backlog (VE01 to VE50, E00 to E19, R1 to R8) is in the project's engineering pack; items move here when work
starts.
