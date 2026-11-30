# ADR 0001: Licence the project under Apache-2.0, with DCO sign-off

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The project is a free, public video editor. We want skilled engineers and companies to use it, contribute to it and
build on it. We also want a foundation that holds up to legal review for years. We considered:

| Option | For | Against |
|---|---|---|
| **Apache-2.0** | Permissive and widely trusted. Explicit patent grant and patent-retaliation clause. Compatible with MIT, BSD and ISC code. Standard for major foundations (Apache, CNCF). | Others may build proprietary products on it. |
| MIT | Simplest and very widely used. | No explicit patent grant. |
| AGPL-3.0 | Keeps every derivative open, including hosted services. Could reuse copyleft editors' code. | Many companies forbid contributing to it or using it. It shrinks the contributor pool and limits future uses. |

## Decision

Use **Apache-2.0** for all project code. Contributors certify their contributions under the
**Developer Certificate of Origin** (`git commit -s`), enforced in CI. We do not require a contributor licence agreement.

## Consequences

- We can incorporate MIT, BSD, ISC and Apache-2.0 code, with attribution in `NOTICE`. We will not incorporate GPL or
  AGPL code, though we may learn from such projects' public designs.
- Our planned foundation, OpenCut (MIT), is compatible.
- Contributions arrive under Apache-2.0 without paperwork. The DCO gives each contribution an auditable provenance record.
