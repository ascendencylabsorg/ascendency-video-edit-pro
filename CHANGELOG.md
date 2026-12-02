# Changelog

All notable changes to this project are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project will use
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) from its first release.

## [Unreleased]

### Added
- Agent `move_range` edits for cold opens and timeline reordering across every track, with original-time cuts, captions and punch-ins in one protected, undoable proposal.
- Local `colour-grade` renderer shader with a versioned uniform contract, golden-vector CPU tests, WGSL validation and an opt-in native GPU test.
- Renderer build identity from the WASM binary, exposed in development and render performance diagnostics.
- CI runs type checking, the production build, unit tests and lint on every pull request. Upstream CI ran no tests. Tests and lint are gated against a recorded baseline (#9, #10).

### Changed
- Web builds consume locally generated WASM and verify its bytes in the installed package and static export. CI and deployment build Rust before installing web dependencies.
- Rebranded as Ascendency Video Edit Pro: name, mark, metadata, onboarding and links. Privacy, terms and roadmap pages are rewritten for this project.
- The editor is now a static, local-first site with no server ([ADR 0004](docs/adr/0004-static-local-first-deployment.md)). The editor lives at `/editor?project=<id>`.

### Removed
- OpenCut's logos, social-share images, brand page, sponsor and vendor lists, and X/Discord links.
- Accounts, database, Redis, feedback API, Freesound proxy and online sound library, blog/sponsors/contributors pages, BotID, and the Cloudflare/OpenNext deployment.
- Third-party analytics (Databuddy), which was configured with OpenCut's client id.
- OpenCut's in-app product changelog and its content pipeline. This file is the changelog.

### Security
- Deployment hardening:
  - static hosting in an isolated environment, published only from protected `main` through a GitHub environment holding the only deploy token;
  - Content-Security-Policy with per-build hashes for every inline script and no `unsafe-inline` or `unsafe-eval` scripts;
  - HSTS, framing protection, nosniff, a locked Permissions-Policy and same-origin isolation headers.
- The ONNX Runtime used for in-browser captions is served from this site instead of a public CDN.
- Upgraded every dependency with a known vulnerability: 72 high/critical findings and 156 in total, down to 0 open, with 3 reviewed exceptions in `osv-scanner.toml` (each with a reason and an expiry date). This includes Next.js 16.4.6, fixing a critical unauthenticated RCE in image optimisation.
- Added a required **Dependency audit** CI job (osv-scanner) over both the npm and Rust lockfiles.
- Removed the unfinished desktop app (763 Rust crates).

### Fixed
- The web app builds again: Next.js aligned to 16.2.4, two missing keybinding guards added, five calls updated to current storage/registry signatures, two tests corrected for `MediaTime`.
- Imported the OpenCut (classic) web editor with its full history and MIT attribution ([ADR 0002](docs/adr/0002-base-opencut-classic.md), [import record](docs/upstream/IMPORT.md)).
- Phase 0 foundations:
  - project charter and roadmap;
  - Apache-2.0 licence;
  - governance, contribution guide (DCO), code of conduct and security policy;
  - architecture decision records 0001-0003;
  - CI with secret scanning and DCO checks.
