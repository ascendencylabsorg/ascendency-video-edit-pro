# ADR 0003: Target architecture, three layers around one edit decision list

- **Status:** Accepted (direction); details are refined in later ADRs
- **Date:** 2026-11-30

## Context

People want a timeline they can touch. Agents want a precise, text-first representation they can reason about.
Existing tools serve one or the other.

## Decision

```
          ┌──────────────── Editor (browser) ────────────────┐
 Human ──►│ Timeline UI · preview (WebCodecs) · captions      │
          └───────────────▲──────────────────────────┬───────┘
                          │  reads / writes           │ render request
                  ┌───────┴─────────────┐     ┌───────▼────────┐
 Agent ──MCP────► │  EDL (single source  │────►│ Render + QA    │
                  │  of truth, versioned)│     │ (ffmpeg, gates)│
                  └───────▲─────────────┘     └───────┬────────┘
                          │                            │ measurements
                  ┌───────┴──────── AI modules ────────▼───────┐
                  │ transcript · smart cuts · captions · matting │
                  │ reframe · audio clean-up (local-first)       │
                  └──────────────────────────────────────────────┘
```

1. **The EDL is the single source of truth.** It is an open, documented, versioned JSON format that describes every
   track, clip, cut, caption and effect. The timeline UI, the agent interface and the renderer all read and write it.
2. **Agent interface:** an MCP server exposes the EDL with read, propose, apply and explain operations. Agents work
   from the transcript plus on-demand visual summaries (filmstrip, waveform, word labels), never from raw frames. This
   approach comes from video-use (MIT).
3. **Render and QA:** a deterministic ffmpeg render. Every output is measured (loudness, true peak, pacing, dead air,
   format, metadata) against published rules before it is presented.
4. **AI modules, local-first:** captions, smart cuts, background removal, reframing and audio clean-up run in the browser
   or on the user's machine where possible. Any server-side or third-party AI is opt-in and uses the user's own key.

## Consequences

- A human edit and an agent edit are the same kind of change. Both can be diffed, reviewed and undone.
- The EDL format becomes a public interface. Changes to it require an ADR and a migration.
