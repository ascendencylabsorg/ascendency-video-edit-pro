# Roadmap

Ascendency Video Edit Pro is built in phases. Each phase ends with something that works and that people can try. Dates
are not promised. Scope and decisions are recorded as [ADRs](docs/adr/).

## Phase 0: Foundations *(done)*
- [x] Research the open-source editing landscape and choose a foundation ([ADR 0002](docs/adr/0002-base-opencut-classic.md))
- [x] Licence: Apache-2.0 with DCO sign-off ([ADR 0001](docs/adr/0001-licence-apache-2.md))
- [x] Target architecture ([ADR 0003](docs/adr/0003-architecture.md))
- [x] Governance, contribution guide, code of conduct, security policy
- [x] CI: secret scanning and DCO check on every pull request
- [x] Repository protections: protected `main`, required checks, private vulnerability reporting, secret-scanning push protection

## Phase 1: A working editor, live on the web *(live: https://editor.ascendencylabs.org)*
- [x] Bring in OpenCut's archived web editor with full history and attribution.
- [x] Upgrade every dependency with a known vulnerability (0 open; audit required in CI).
- [x] Remove inherited agent-instruction files and setup scripts we don't use.
- [x] Rebrand, set up a reproducible build, add unit tests and CI build/test/lint.
  - [x] CI: type check and production build required; tests and lint gated against a recorded baseline
  - [ ] Clear inherited test failures ([#9](https://github.com/ascendencylabsorg/ascendency-video-edit-pro/issues/9)) and lint problems ([#10](https://github.com/ascendencylabsorg/ascendency-video-edit-pro/issues/10))
- [x] Deploy a free public build: static, isolated hosting with strict security headers ([ADR 0004](docs/adr/0004-static-local-first-deployment.md)).
- [x] Visual system: the Ascendency look for the landing page and editor ([#17](https://github.com/ascendencylabsorg/ascendency-video-edit-pro/issues/17)).
- [x] Read aloud: type a script and get a voiceover on the timeline, generated on your device ([#18](https://github.com/ascendencylabsorg/ascendency-video-edit-pro/issues/18)).

## Phase 2: The editor your AI can use
- Make the edit decision list (EDL) the single source of truth: open, versioned and documented.
- Add an MCP server so agents can read, propose and apply edits, each with a stated reason.
- Make transcript-first editing: cut by text and remove filler words, dead air and retakes.
- Run an automatic QA pass on every render (loudness, pacing, format, metadata) before it is shown.

## Phase 3: Pro features, on your own machine where possible
- Word-level captions with styling.
- Background removal and text behind the subject.
- Face-tracked vertical reframing.
- Animated graphics with alpha.
- Audio clean-up.
- Templates.

## Later
- Collaboration and review links.
- Optional server-side features using your own API key: generative b-roll, voice, lip-sync.
