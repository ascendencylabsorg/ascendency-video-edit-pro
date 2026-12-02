# Ascendency Video Edit Pro

**A free, open-source video editor that you and your AI can both drive.**

Ascendency Video Edit Pro is a browser-based, multi-track video editor in the class of CapCut. It is built for
an AI agent to rough-cut your footage, which you then finish by hand on a real timeline. It is free to use, built in
the open and licensed under [Apache-2.0](LICENSE).

> **Live: https://editor.ascendencylabs.org**. Phase 1 (a working editor, live on the web) is
> deployed. It is a static, private-by-design site: no server, no accounts, no tracking, and your media stays on your device.
> Security headers grade **A+** on [Mozilla HTTP Observatory](https://developer.mozilla.org/en-US/observatory/analyze?host=editor.ascendencylabs.org).
> See the [roadmap](ROADMAP.md). The project is maintained by [Ascendency Labs](https://github.com/ascendencylabsorg).

## Why another editor?

Open-source editing today splits two ways. There are excellent timeline editors with no AI, and there are excellent AI
editing agents with no timeline. You end up choosing between a tool you drive by hand and a tool you can only talk to.

Ascendency Video Edit Pro joins the two:

- **A real editor:** multi-track timeline, trim, split, reorder, captions, text, overlays and export, in the browser.
- **An editor your agent can use:** every edit is one open, versioned edit decision list (EDL). Agents (Claude Code,
  Codex or any MCP client) read and change it through a documented interface. You then review and fine-tune the same
  timeline by hand.
- **Measured quality:** every render can be checked automatically (loudness, pacing, format, dead air) before you see it.
- **Private by default:** captions, background removal and preview run on your own machine wherever the browser allows.

## Planned capabilities

| Area | What it does | Phase |
|---|---|---|
| Timeline | Multi-track editing, trim, split, ripple, snapping, keyframes | 1 |
| Captions | Word-level automatic captions, styled and editable | 3 |
| Smart cuts | Remove filler words, dead air and repeated takes from the transcript | 2 |
| Agent interface | EDL + MCP server so an AI agent can make and explain edits | 2 |
| Self-check | Automatic QA of each render: loudness, pacing, format, metadata | 2 |
| Background | Background removal and "text behind subject" | 3 |
| Reframe | Face-tracked vertical reframing and punch-ins | 3 |
| Graphics | Animated titles and overlays (HTML-based, rendered with alpha) | 3 |
| Audio | Noise clean-up and loudness delivery for social platforms | 3 |
| Read aloud | Turn a typed script into a voiceover on the timeline, generated on your device (live) | 1 |

## Connect Claude Code or Codex

An agent such as Claude Code or Codex can direct a project open in the editor. It reads the project and proposes changes. Each change waits in the editor for you to accept or discard, and it can never change anything you have protected. Your video stays on your computer: the agent reaches the editor through a small local companion, on `127.0.0.1` only.

The same steps are in the editor under **Director → Agent**.

1. **Get the companion (once).** In a terminal, with [Bun](https://bun.sh) and git installed:

   ```sh
   git clone https://github.com/ascendencylabsorg/ascendency-video-edit-pro.git && cd ascendency-video-edit-pro && bun install
   ```

2. **Add it to your agent (once),** in the same folder.

   Claude Code:

   ```sh
   claude mcp add --scope user ascendency-editor -- "$(command -v bun)" "$PWD/packages/companion/src/main.ts"
   ```

   Codex:

   ```sh
   codex mcp add ascendency-editor -- "$(command -v bun)" "$PWD/packages/companion/src/main.ts"
   ```

3. **Ask for a code.** Start a new agent session and say: *"Connect to my video editor and tell me the pairing code."* It replies with a 6-digit code, which works for 10 minutes.
4. **Connect.** In the editor, open **Director → Agent**, enter the code and press **Connect**.
   - Your browser may ask whether the site may reach apps on this device. Choose **Allow**: it only connects to the companion on your computer.
   - If you chose Block earlier, open the site settings (the icon left of the address bar), set **Local network access** to **Allow**, and press Connect again.

## Getting involved

We want skilled feedback early, while the design is still taking shape.

- Read [CONTRIBUTING.md](CONTRIBUTING.md). Every commit is signed off under the [DCO](https://developercertificate.org/).
- Ideas and questions go to [Discussions](https://github.com/ascendencylabsorg/ascendency-video-edit-pro/discussions).
- Bugs and concrete proposals go to [Issues](https://github.com/ascendencylabsorg/ascendency-video-edit-pro/issues).
- Report security issues privately: see [SECURITY.md](SECURITY.md).
- Project decisions are recorded as [architecture decision records](docs/adr/).

Everyone taking part follows our [Code of Conduct](CODE_OF_CONDUCT.md).

## Standing on shoulders

This project builds on the open-source video community. Our planned foundation is
[OpenCut](https://github.com/OpenCut-app/opencut-classic) (MIT), whose original web editor its authors have archived
while they rewrite it. We will carry it forward with full attribution. See [ADR 0002](docs/adr/0002-base-opencut-classic.md)
and [NOTICE](NOTICE). We also learn from, and credit, [video-use](https://github.com/browser-use/video-use),
[HyperFrames](https://github.com/heygen-com/hyperframes) and [WhisperX](https://github.com/m-bain/whisperX).

Ascendency Video Edit Pro is an independent project. It is not affiliated with or endorsed by CapCut, ByteDance or
the OpenCut team.

## Licence

Copyright 2026 Ascendency Labs and contributors. Licensed under the [Apache License, Version 2.0](LICENSE).
