# ADR 0004: Ship a static, local-first editor with no server

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

The inherited OpenCut web app combined the browser editor with a server stack:

- accounts (better-auth), Postgres (drizzle), Redis (Upstash);
- a feedback API, a blog fed from a CMS (Marble), a server-side proxy that held a Freesound API key;
- bot protection (BotID), third-party analytics (Databuddy, configured with OpenCut's own client id);
- a Cloudflare server deployment (OpenNext).

The editor itself never needed any of this. It decodes, edits and stores projects in the browser (IndexedDB). Every
server component adds attack surface, secrets to protect, personal data to hold and dependencies to keep patched.

## Decision

The public build is a **static export** (`output: "export"`): HTML, JavaScript, WebAssembly and assets only.

- **Removed:**
  - accounts, database, Redis, feedback API, Freesound proxy and online sound library;
  - blog, sponsors and contributors pages;
  - BotID, third-party analytics and the Cloudflare/OpenNext deployment;
  - all of their dependencies (1,197 packages before the security pass, 746 after).
- **Editor URL:** `/editor?project=<id>`. One static page reads the project id from the query string.
- **Privacy:** user media and projects never leave the user's device. There are no cookies, no accounts and no tracking.
- **Hosting:** static hosting in an isolated environment that holds no other workloads or credentials. Strict security
  headers (Content-Security-Policy, HSTS, framing and permissions policies) are set at the host.
- Optional networked features (for example an online sound library or AI services) may return later only as opt-in
  integrations that run in the browser with the user's own key. They need a new ADR.

## Consequences

- There is no server to compromise and no secret in the deployment, and no personal data is collected.
- Features that genuinely need a server are out of scope until they are designed as opt-in integrations.
- Projects live in one browser profile. Export/import is the portability path.
