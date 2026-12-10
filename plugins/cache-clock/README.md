# cache-clock

How long the session's prompt cache has left, at all times: a clock and the minutes, in the
composer footer, red once your next message would miss it.

## What it shows

- **The minutes until the cache lapses**, rounded up as Claude Code rounds them, so the last minute
  reads `1m`. Hover for the time it lapses. The figure is Claude Code's own, read from the panel.
- **A red clock, with no figure,** whenever your next message would re-cache the conversation,
  which is slower and costs more:
  - once the cache has lapsed;
  - from a compaction until the next reply, since the cache does not hold the compacted
    conversation;
  - while the model, the effort, the thinking level or fast mode differs from what the cache was
    written with. Hover to see which. Switch back and the countdown returns, since the cache is
    still there until it lapses.
- **A dimmed `–`** before the session's first reply that read or wrote the cache.

From 2.1.340, Claude Code's own indicator shows only once the cache is cold, and puts the minutes
left on the model pill's tooltip. While this clock is shown, Claude Code's indicator is hidden, so
the footer never has two. Switch the clock off from Rigline's menu, or with `rigline layout`, and
Claude Code's comes back.

The clock is an element, so it can move to a row under the composer instead.

## When it changes

The lifetime is set by each reply: an hour or five minutes, whichever the request wrote the cache
for, counted from when the request went out. Claude Code picks the lifetime; on a claude.ai plan it
is usually an hour. A subagent's requests use their own cache and leave the clock alone.

Opening a saved session, or reloading the window, sets the clock from the session's history, so a
session you left an hour ago opens red. A setting changed before the session was opened is not
seen; one changed after is.

## What it depends on

- **`promptCache: true`** (required): `ctx.onPromptCache`, which the host reads off Claude Code's
  own session in the panel. How is D152 in `docs/decisions.md`.
- **`style: true`** (required): the rule that hides Claude Code's own indicator.
- **The anchor `cacheIndicator`** (optional): Claude Code's indicator. Where a version has none, the
  clock is shown and nothing is hidden.
