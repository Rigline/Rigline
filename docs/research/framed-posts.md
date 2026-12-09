# Framed posts, as Claude Code 2.1.340 sends them

How the extension host's posts to the panel changed shape in 2.1.340, and what else changed beside
it in the same function. D151 rests on it; it keeps what no decision used as well.

Read from Claude Code 2.1.340's `extension.js` and `webview/index.js`, against 2.1.336, which has
none of it. 2.1.339 was never installed here and is not in the corpus, so the change may have landed
there. The raw reads, with locators into that build, sit beside the reference snapshot at
`c:\dev\kb\vscode-claude-code-versions\2.1.340\notes\` on the maintainer's machine.

Each claim is marked: **[code]** read in the source, **[panel]** seen in VS Code through Rigline,
**[inferred]** reasoned from code and not seen, **[gap]** searched and not settled.

## When a post is framed

The extension host's `send()` posts `{type:"from-extension", message}` while its estimate of the
post's size is under 131,072, and `{type:"from-extension", parts}` from there up. **[code]** The
estimate walks the value counting what `JSON.stringify` would write and stops at the threshold, so
it is cheap for a large post; a `bigint` anywhere counts as unbounded. **[code]** Whether the count
is in characters or UTF-8 bytes was not settled. **[gap]**

`parts` is a list of `Uint8Array`, each `TextEncoder` over one `JSON.stringify`. **[code]**

- **A session load**, `{type:"response", response:{type:"get_session_response", …}}`: the first
  frame is the whole post with `response.messages` left out; then the messages in order, in slices
  of `max(50, ceil(n / 100))`. So about a hundred slices at most once a transcript passes 5,000
  messages, and 50 messages a slice below that. **[code]**
- **Anything else**: one frame holding the whole post. **[code]** Any post type can be framed, an
  `io_message` relaying a large tool result included. **[inferred]**

## How the panel joins them

The app's `message` listener enqueues `parts ? join(parts) : message`. `join` takes the first frame
off the array with `shift()` and decodes it; if that is a session load, it sets `messages` to an
empty list and pushes each remaining frame's decoded slice onto it, shifting each off in turn. It
consumes the array it was posted. **[code]** A listener that runs before the app's, as Rigline's
does, sees the frames whole and must leave them so. **[inferred]**

## What it broke

Rigline's listener read only `message`, so every framed post was dropped before any tap saw it. A
reopened session's transcript is the post most likely to pass the threshold, and it is the only
source of times for the rows it brings, so a session with history lost every row's time:
**[panel]** 2026-12-09, a reopened session reported `rows=247 entries=247 timed=0`, and
`time-marks` "1241 rows, none carried a time". A new session's rows are timed by `io_message`
records, each small, which is why new sessions looked fine. **[inferred]** With D151, the same
session reopened read `timed=247` of 247, and `time-marks` marked 494 of 494; cloning the joined
`get_session_response` for the taps was the bus's worst at 1.9 ms. **[panel]**

## Also new in the same `send()`

Neither changes anything Rigline reads; kept because both change what crosses the bus.

- **Back-pressure.** Behind a served experiment flag, a post is held until the previous one has
  been answered whenever the bytes posted and not yet answered would pass the same 131,072.
  **[code]**
- **`update_state` is trimmed.** Behind another served flag, an `update_state` request identical to
  the last one posted is not sent at all, and one whose `config` is unchanged since the last is sent
  with `config` removed and `configRepeated: true`. Whenever the page speaks the repeat is
  forgotten, and the last `config` too when it is a new page. **[code]** Rigline's readers of `update_state` read `state`, apart from the limits service's
  account, which treats a missing `config` as no news. **[code]**
