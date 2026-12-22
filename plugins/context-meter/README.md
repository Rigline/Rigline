# context-meter

How full the session's context is, at all times: a percentage and a bar, in the row under the
composer's controls.

<p align="center">
  <img src="../../docs/media/context-meter.png" width="692" alt="The context meter in Rigline's second row: 41% and a green bar a little under half full.">
</p>

## What it shows

- **The percentage the panel's own indicator shows**: tokens in context, against where Claude Code
  compacts on its own. The panel shows its indicator only once half the context is used, and only
  after a turn has finished in that panel; this shows from the moment a session opens.
- **Colour by how close that is**: green, then yellow from 63%, then red from 87%, where the panel's
  own indicator changes its glyph. The colours are VS Code's chart colours, which follow the theme.
- **A dimmed `–%`** while there is nothing to show: before the first reading or a known limit,
  and after a compaction until the next reading. Hover for which.
- With auto-compact switched off, the percentage is of the whole window, and the tooltip says so.
- **The auto-compact window in force**, beside the percentage: `400k`, `1m`, spelled as
  `/autocompact` spells it. Claude Code picks one per model unless you have set one. On a 1M model it
  can settle on about 400k, and only at that model's first reply in the session, so until then this
  and the percentage read a dimmed `–`. A window you have set shows from the start, and both follow
  a model you pick as soon as you pick it.

Each is an element, so any can be moved or switched off from Rigline's menu or with `rigline
layout`. The bar belongs in `rigRow`; the percentage and the window also fit in the composer footer.

## When it changes

Once per call Claude Code makes to the model: when the call starts, which counts the whole prompt,
and when it ends, which adds the reply. A tool's output is counted at the next call, so a long tool
shows up a moment after it finishes. In a remote window the start of a call is not reported, and
the count moves when each reply arrives.

## What it depends on

- **`context: true`** (required): `ctx.onContextUsage`, which the host derives from the
  conversation stream and from asking Claude Code. How, and when it asks, is D121 in
  `docs/decisions.md`.
