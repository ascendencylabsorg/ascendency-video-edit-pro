# ADR 0002: Build on OpenCut's archived web editor

- **Status:** Accepted, effective from Phase 1
- **Date:** 2026-11-30

## Context

We surveyed open-source video editors on 30 Nov 2026. Figures are live repository metadata from that date.

| Project | Licence | State | Fit |
|---|---|---|---|
| [OpenCut-app/OpenCut](https://github.com/OpenCut-app/OpenCut) | MIT | Rewrite in progress. Web editor is a stub; last push 24 Sep 2026. | Not usable yet. |
| [OpenCut-app/opencut-classic](https://github.com/OpenCut-app/opencut-classic) | MIT | Complete browser editor, 95 contributors. Archived by its authors in May 2026. | **Best permissive base.** |
| [Augani/openreel-video](https://github.com/Augani/openreel-video) | MIT | Active. Ships a prebuilt binary renderer. | Did not pass our security review. |
| [jub0t/Concat](https://github.com/jub0t/Concat), [0xsline/OpenChatCut](https://github.com/0xsline/OpenChatCut) | AGPL-3.0 | Active. | Incompatible with ADR 0001. |
| Shotcut, Kdenlive, Olive | GPL | Mature desktop editors. | Incompatible licence and not browser-based. |
| [browser-use/video-use](https://github.com/browser-use/video-use) | MIT | Active agent editing engine with no timeline. | A model for our agent layer, not a base. |

Before adopting any external code we scan it in an isolated environment. That scan never runs, installs or builds the
code. opencut-classic's result was **WARN, with no blocking findings**. Notes carried into Phase 1:

- the repository is archived, so we become the maintainers of our copy;
- 274 dependency entries have known vulnerabilities, which must be upgraded before any release;
- inherited agent-instruction files and setup scripts that download and run code will be removed.

## Decision

Phase 1 imports opencut-classic **with its full git history**, keeps its MIT licence notice (recorded in `NOTICE`), and
rebrands it as Ascendency Video Edit Pro. We will make clear that we are an independent continuation, not the
OpenCut project.

## Consequences

- We start from a working editor instead of an empty repository.
- We own its upkeep: dependencies, security and design debt.
- Later OpenCut work, such as the rewrite, stays available to learn from under its MIT licence.
