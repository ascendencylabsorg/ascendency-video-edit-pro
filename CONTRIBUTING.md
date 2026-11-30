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
