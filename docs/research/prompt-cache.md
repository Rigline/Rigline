# The prompt-cache indicator, as Claude Code 2.1.340 keeps it

When the panel's own prompt-cache indicator shows, how it decides the cache has lapsed, and what it
reads to decide. D152 rests on it; it keeps what no decision used as well.

Read from Claude Code 2.1.340's `webview/index.js` and `extension.js`, against 2.1.336 and 2.1.310.
The raw reads, with byte offsets into that build, sit beside the reference snapshot at
`c:\dev\kb\vscode-claude-code-versions\2.1.340\notes\prompt-cache-indicator.md` on the
maintainer's machine.

Each claim is marked: **[code]** read in the source, **[panel]** seen in VS Code through Rigline,
**[harness]** seen against the real bundle in the harness, **[inferred]** reasoned from code and
not seen, **[gap]** searched and not settled.

## When it shows

- **New look:** only once the cache is cold. A warm cache draws nothing in the footer, and its
  minutes left become a second line on the model pill's tooltip, "Prompt cache expires in about N
  min.", withheld while the cache is *in doubt*. **[code]**
- **Old look:** warm and cold, a clock with `Nm` beside it while warm, and the clock alone in
  `--app-error-foreground` once cold. **[code]**
- **2.1.336's new look** drew the warm state as a bare clock, with no figure and no tooltip, so
  something was always there. 2.1.340 dropped it. **[code]**
- Nothing in either look while the cache is *unknown*. **[code]**
- In the new look it sits after the footer's spacer, between Rigline's pill and the microphone
  slot; in 2.1.336 it was before the spacer. **[code]** **[panel]**

## How the panel decides

- **Cold** when the conversation has been compacted since the last reply, or when the lifetime has
  run out since the anchor. **Unknown** without an anchor or a lifetime. Re-evaluated every
  second. **[code]**
- **The lifetime** is read from each reply's `usage.cache_creation`: one hour if
  `ephemeral_1h_input_tokens` is above zero, else five minutes if `ephemeral_5m_input_tokens` is,
  else the previous reply's. It is set at all only when the reply read or wrote cache tokens, and
  a reply with no input, cache read or cache write is skipped entirely. **[code]** On this machine
  every write in a session's transcript was to the one-hour cache. **[panel]**
- **The anchor** is the time of the request: the latest main-conversation `user` record since the
  last new reply, if it is not after the reply's receipt; else the receipt; else the record's own
  `timestamp`. Later records of the same message keep the first anchor. **[code]**
- **Receipt** is the extension host's `hostForwardedAt` on the `io_message` envelope, corrected by
  the least gap seen between it and the webview's clock, or the webview's `Date.now()` where there
  is no stamp. The stamp is in 2.1.300 and later and not in 2.1.289 or earlier. **[code]**
- **Which records:** the main conversation's, with no `parent_tool_use_id`, not the CLI's
  `<synthetic>` model: `message_start` stream events and assistant records. A subagent's calls
  never move it. **[code]**
- **A compaction** is a `compact_boundary` system record, at the webview's `Date.now()`, or a
  `user` record with `isCompactSummary`, at its `timestamp`. A later live reply clears it, and so
  does a loaded reply written after it. **[code]**
- **A side question** that the model answered re-anchors the clock while warm. **[code]**
- **In doubt** is no model served yet, or a model pick, a fallback, an effort or a thinking change
  since the last answered turn. It withholds only the warm tooltip. **[code]**
- **A session load** runs each saved record through the same handler, with no receipt, so the
  anchor is the saved records' `timestamp`s. **[code]** Whether the extension's load keeps each
  record's `usage` was not read in `extension.js`, whose reader is the CLI's session store. **[gap]**
  The panel's own handling of loaded replies would be dead code without it. **[inferred]**

## Cost notes

With the cache cold and at least 100,000 tokens to re-cache, the new look adds a row to the
transcript when a message is sent: "Idle Xm. Your next message can be slower and cost more (about
Nk tokens)." **[code]**

## Seen against the real bundle

In the harness on 2.1.340, in both looks: a `compact_boundary` record makes the panel draw its
indicator, which carries `data-cache-window` on itself and is wrapped in the `a_iRsA` module's
`host` class. **[harness]** The wrapper class is applied at one site in 2.1.340 and two in 2.1.336,
its bare warm icon and its full indicator; the module map is unchanged from 2.1.278, and absent
before. **[code]**
