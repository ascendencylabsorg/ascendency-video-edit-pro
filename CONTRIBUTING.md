# Contributing to Ascendency Video Edit Pro

Thank you for helping. This project is young, and early, skilled feedback is what we value most: on architecture,
editing workflow, performance and accessibility. You don't need to write code to contribute.

## Ways to help

- **Discuss:** propose ideas or ask questions in [Discussions](https://github.com/ascendencylabsorg/ascendency-video-edit-pro/discussions).
- **Report:** file a bug or a concrete proposal using the issue templates.
- **Review:** comments on open pull requests and architecture decision records (ADRs) are welcome.
- **Build:** pick an issue labelled `good first issue` or `help wanted`, comment that you're taking it, then open a pull request.

## Ground rules

- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security issues privately. See [SECURITY.md](SECURITY.md). Never use public issues for them.
- Discuss anything large (new dependencies, architecture or data-format changes) in an issue or ADR before writing it.

## Building the web editor

Use Bun 1.2.18 and Rust 1.95.0 (the CI toolchain). Build the local renderer before installing JavaScript dependencies:

```bash
export RUSTUP_TOOLCHAIN=1.95.0
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --version 0.15.1 --locked
wasm-pack build rust/wasm --target bundler --out-dir pkg --locked
bun install --frozen-lockfile
cd apps/web
bun run build
```

Both manifests use `file:` dependencies on the generated, gitignored `rust/wasm/pkg`. This avoids adding a
generated package to the workspace list. After changing Rust, rebuild WASM and reinstall dependencies.
The web build checks that generated, installed and bundled WASM bytes match. If Bun retained an old copy,
remove only `node_modules/opencut-wasm` (and `apps/web/node_modules/opencut-wasm` if present) and reinstall.
The root `build:web` command runs the web build directly so Turbo cannot reuse an output from an older renderer.

`getRendererBuildInfo()` returns JSON from the loaded WASM with its crate version, SHA-256 of Rust source,
Cargo manifests/lock and colour contract, and registered shader IDs. Development exposes it at
`window.__RENDERER_BUILD__` once renderer initialization begins. Enable `window.__renderPerf = true`
to see the same identity in the existing console diagnostics after 60 rendered frames.

Renderer checks (from the repository root):

```bash
cargo test -p effects -p opencut-wasm --locked --lib
# Requires a real native GPU; failure to acquire one is reported, never silently skipped.
cargo test -p effects native_gpu --locked -- --ignored --nocapture
```

The native test runs the production pipeline against the colour-grade golden inputs, including transparent
and partially transparent alpha. CPU golden tolerance is `1e-5`; GPU tolerance is `2/255`.

## Developer Certificate of Origin (DCO)

Every commit must be signed off, which certifies that you wrote the change or have the right to submit it under the
project licence. See [developercertificate.org](https://developercertificate.org/).

```bash
git commit -s -m "feat(timeline): add ripple delete"
```

This adds `Signed-off-by: Your Name <you@example.com>` to the commit. CI rejects pull requests with unsigned commits.
If you forget: `git commit --amend -s`, or `git rebase --signoff main`.

## Pull requests

- Branch from `main` and keep each pull request focused on one change.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages: `feat`, `fix`, `docs`, `refactor`,
  `test`, `perf`, `ci` or `chore`, with a scope where it helps.
- Include tests for behaviour changes and update the docs and `CHANGELOG.md` (under *Unreleased*).
- All CI checks must pass, and a maintainer must approve, before merge. We squash-merge.
- Don't commit secrets, personal data, large binaries or generated build output.

## Licensing of contributions

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE). Code copied
from other projects must have a compatible licence (MIT, BSD, Apache-2.0 or ISC). Say where it came from in the
pull request, and add it to [NOTICE](NOTICE). We cannot accept GPL- or AGPL-licensed code.
