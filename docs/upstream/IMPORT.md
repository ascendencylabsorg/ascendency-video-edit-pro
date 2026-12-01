# Import of OpenCut (classic)

| | |
|---|---|
| Source | https://github.com/OpenCut-app/opencut-classic (archived by its authors, May 2026) |
| Upstream commit | `cf5e79e919144200294fb9fed22a222592a0aeea` (2026-05-17) |
| Licence | MIT. Kept in full at [`LICENSES/OpenCut-MIT.txt`](../../LICENSES/OpenCut-MIT.txt) and credited in [`NOTICE`](../../NOTICE) |
| History | All 1,567 upstream commits kept, with original authors. See [ADR 0002](../adr/0002-base-opencut-classic.md) |
| Original README | [`OpenCut-README.md`](OpenCut-README.md) |

## Security review before import

The repository was scanned twice in an isolated, disposable environment, which never ran, installed or built the
code. Both scans returned **WARN with no blocking findings**. Every commit of the upstream history was also scanned
for secrets. The only findings were a published placeholder labelled "example organization key", recorded in
[`.gitleaksignore`](../../.gitleaksignore).

## Changes made at import

| Removed | Why |
|---|---|
| `AGENTS.md`, `apps/web/src/services/storage/migrations/AGENTS.md`, `.github/copilot-instructions.md` | Instructions aimed at AI coding agents. Ours are set by this project. |
| `script/setup-rust`, `script/setup-rust.ps1`, `apps/desktop/script/setup.ps1` | They download and execute installers. Toolchains are set up by CI configuration instead. |
| `.github/workflows/bun-ci.yml` | Replaced by this project's CI. Build, test and lint jobs return in Phase 1. |
| `.github/CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `SECURITY.md`, `SUPPORT.md`, `pull_request_template.md` | GitHub reads `.github/` before the root, so these would have overridden this project's policies. |

Where both projects had the same file (README, LICENSE, issue templates), this project's version was kept. The
`.gitignore` files were merged.

## Changes after import

| Date | Change | Why |
|---|---|---|
| 2026-12-01 | Removed `apps/desktop/` (unfinished GPUI desktop app) from the repository and the Rust workspace | It has no features yet and is not part of this project's scope (the web editor). It brought in 763 Rust crates, including most of the Rust security advisories. |

## Known follow-ups (Phase 1)

- Dependency security: the pre-import scan listed 274 dependency entries with known vulnerabilities. All are to be
  upgraded, with a CI audit gate.
- Branding: user-facing OpenCut names and marks are to be replaced, with credit kept here and in `NOTICE`.
- Build, test and lint CI for the web app and the Rust/WASM engine.
