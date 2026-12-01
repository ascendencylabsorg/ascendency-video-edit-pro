# Visual system

The look of Ascendency Video Edit Pro, where it comes from, and how to keep it consistent. Issue #17.

## Source

The palette, type and spacing come from the Ascendency design system v1.0 (17 November 2026): architectural
ivory, brushed steel and **one** cobalt accent, with readability first. This project applies that system; it does
not invent a separate one.

## Tokens

All colours are CSS variables in `apps/web/src/app/globals.css`, mapped onto the editor's existing theme
variables, so every inherited component picks them up.

| Role | Light | Dark |
|---|---|---|
| Page (stone) | `#F3F0E9` | `#11110E` |
| Panel (raised) | `#FBFAF6` | `#1B1B17` |
| Sunken / hover | `#E9E4DA` | `#26251F` |
| Ink (body text) | `#15140F` | `#EFEBE2` |
| Secondary text | `#48453E` | `#BEB9AD` |
| Muted text | `#636058` | `#9D988C` |
| Hairline | `#D9D3C7` | `#2F2E29` |
| Control border | `#8C877C` | `#6E6A60` |
| Cobalt accent | `#1F2BD8` | `#8C95FF` |

**Cobalt is used only for:** the one primary action on a screen (Export, Open the editor, New project), the
playhead, timeline bookmarks, links and focus rings. Everything else stays in ink, stone and steel.

Timeline tracks use system materials rather than bright hues: titles steel `#42423D`, audio terracotta `#9C4426`,
graphics green `#1D6A44`, effects ochre `#865600`. Each carries white labels at 6:1 or better, and every track also
has an icon, so a track's type is never shown by colour alone.

## Type

| Use | Family | Licence |
|---|---|---|
| Display (headings, the product name) | Instrument Serif, regular and italic | SIL OFL 1.1 |
| Interface and body | Instrument Sans (variable 400–700) | SIL OFL 1.1 |
| Timecodes, labels, kickers | JetBrains Mono | SIL OFL 1.1 |

The fonts are self-hosted from `apps/web/public/fonts/`, so no font request leaves the site. Licence texts sit
alongside the files and are listed in `NOTICE`.

## Signature: the playhead

The product's single cobalt line is the playhead. On the landing page it rises out of the real screenshot of the
editor, continuing the editor's own playhead (measured at x = 1403.5 of 1600). Section numbers are timecodes
(`00:00`, `00:01`, `00:02`). Use the playhead motif only where it means something: time, position, the current
moment.

## Themes

Light is the default, as the design system requires. Dark is a user choice (theme toggle), offered for
colour-critical editing in dim rooms and built from the same system's dark tokens.

## Contrast (WCAG 2.2 AA)

Checked on 1 December 2026: 18 key pairs pass, including body text 16.2:1, muted text on panels 6.0:1, white on
the cobalt button 8.8:1, and control borders at 3.1:1 against the 3:1 non-text minimum.

## Product imagery

The landing screenshots (`apps/web/public/landing/editor-{light,dark}.webp`) are captured from a production build of
this repository at 1600 × 1000. The editor is shown with an abstract clip generated with FFmpeg's `gradients` source
in the system palette, plus a title on a second track. They contain no stock footage and no personal media. Re-capture
them whenever the editor's look changes, so the page never shows an interface that no longer exists.

## Rules

1. Do not hard-code a colour in a component. Add or reuse a token.
2. One cobalt primary action per screen.
3. Headings in Instrument Serif; interface text in Instrument Sans; numbers that measure time in JetBrains Mono.
4. Claims on the landing page describe what works today. Anything else goes under "In development" and is marked
   "Not available yet".
