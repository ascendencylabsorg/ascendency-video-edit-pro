# Changelog

All notable changes to this project are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project will use
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) from its first release.

## [Unreleased]

### Added
- CI runs type checking, the production build, unit tests and lint on every pull request. Upstream CI ran no tests. Tests and lint are gated against a recorded baseline (#9, #10).

### Fixed
- The web app builds again: Next.js aligned to 16.2.4, two missing keybinding guards added, five calls updated to current storage/registry signatures, two tests corrected for `MediaTime`.
- Imported the OpenCut (classic) web editor with its full history and MIT attribution ([ADR 0002](docs/adr/0002-base-opencut-classic.md), [import record](docs/upstream/IMPORT.md)).
- Phase 0 foundations:
  - project charter and roadmap;
  - Apache-2.0 licence;
  - governance, contribution guide (DCO), code of conduct and security policy;
  - architecture decision records 0001-0003;
  - CI with secret scanning and DCO checks.
