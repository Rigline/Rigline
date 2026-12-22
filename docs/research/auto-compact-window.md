# The auto-compact window, as Claude Code 2.1.336 implements it

What Claude Code does with its configurable auto-compact window, and what of it the VS Code
extension's bus carries. D121 as amended rests on it; it keeps what no decision used as well.

Read from Claude Code 2.1.336: the CLI (`resources/native-binary/claude.exe`, a Bun build whose
JavaScript `grep -a` reads), and the extension's `extension.js`, `package.json` and
`webview/index.js`, against 2.1.310 and 2.1.301. The CLI was also driven headless, `-p
--input-format stream-json --output-format stream-json`, sending `initialize` and then
`get_context_usage`. The raw reads, with locators into that build, sit beside the reference snapshot
at `c:\dev\kb\vscode-claude-code-versions\2.1.336\notes\` on the maintainer's machine.

Each claim is marked: **[code]** read in the source, **[live]** seen in a headless run, **[panel]**
seen in VS Code through Rigline, **[inferred]** reasoned from code and not seen, **[gap]** searched
and not settled.

## How the window resolves

Highest first. Every branch is clamped to the model's own window, and the floor is 100k. **[code]**

1. **Per turn:** a *load raise* (below), and a subagent definition's `autoCompactWindow`, which only
   lowers what the subagent would inherit.
2. **`CLAUDE_CODE_AUTO_COMPACT_WINDOW`**, which applies even while auto-compact is off. A value under
   100k is raised to 100k with a warning **[live]**; an unusable one is ignored with a warning. Bare
   numbers are tokens here, where `/autocompact` and `--autocompact` read 100 to 1000 as thousands.
3. **The session's configured size, captured at launch.** `--autocompact N` is a session-only size
   reported as source `settings` **[live]**; `--autocompact auto` ignores every settings file
   **[live]**. Otherwise settings merge user < project < local < flag < policy: a higher file's
   top-level `autoCompactWindow` replaces the default and drops lower files' per-model entries, and
   `modelSettings.<model>.autoCompactWindow` overlays one model, matching its dated, `[1m]`, Bedrock
   and Vertex spellings. `"auto"` defers to step 4.
4. **Auto**, while auto-compact is on: a per-model size served with the account (*clientdata*);
   then experiments, among them the lowered auto window; then a *model default* (a size in the
   served model catalog, a built-in 500k for Sonnet 5 on two cloud surfaces, 200k under
   `CLAUDE_CODE_DISABLE_1M_CONTEXT` **[live]**, or the model's window); then *unknown-model*, unless
   `CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT`; then *auto*, the model's window **[live]**.

The settings schema's ceiling of 1M went in 2.1.336, leaving the 100k floor; the clamp still caps a
larger size at the model's window. **[code]**

### The lowered auto window

- **Which models.** A served feature flag maps models to sizes, accepted between 300k and 1M, and
  applies only to models whose window is natively 1M with no opt-in. As cached on one machine it gave
  400k to every current Opus, Sonnet, Haiku and Fable model it listed, with no default entry, so a
  200k model gets nothing. **[live]** Where the flag cannot reach (third-party providers, telemetry
  off) a built-in 400k applies on the CLI, VS Code, Desktop and SDK entrypoints. **[code]** The CLI's
  changelog, 2.1.334: "Changed auto-compact's per-model auto setting to near 400K on most current 1M
  models, `-p` and SDK runs too (rolling out; on now with third-party providers or telemetry off)".
- **Enrolment.** It applies only once a request enrols the session; until then the answer reports
  the unlowered window. **[code]** Seen in VS Code on 2026-12-08: a new Opus 5.5 session on auto read
  a 1M window, then 400k after its first reply. **[panel]** Seen again on 2026-12-22 with Opus 5.6 on
  2.1.354. **[panel]** Asked at launch with no prompt, 2.1.354 answered 1M from `model-default` for
  Sonnet 5.6, which had no saved size, and 1M from `settings` for Opus 5.6, which had 1M saved; the
  answer for Sonnet 5.6 carried no `autoWindow` and nothing else about a lower size. **[live]** A
  headless run with one prompt did not enrol, most likely because its feature flags were not yet
  fresh. **[inferred]**
- **What prevents it** **[code]**: a number saved for the model (a saved `"auto"` does not), a
  conversation already near or over the lowered threshold, stale flags or flags for another
  identity, and `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, which zeroes it. A saved size above the lowered one
  undoes it. While enrolled, a model's size only rises.
- **The load raise.** Where what every request carries after a summary (system prompt, tools,
  instruction files, the summary) fills more than half the size at which it would compact, the
  conversation's window is raised, reported as `loadRaise { fromWindow, toWindow }`. **[code]**

## The threshold

- **The real trigger** is `min(W − min(maxOut, 20000) − 13000, compactAtMost)` for window `W`. With
  `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=p` it is `min(floor((W − min(maxOut, 20000)) × p / 100), …)`, the
  percentage applying after the output reserve. Warnings start 20k below the trigger; the blocking
  limit is `W − min(maxOut, 20000) − 3000`, or `CLAUDE_CODE_BLOCKING_LIMIT_OVERRIDE`. **[code]**
- **`get_context_usage` reports `W − min(maxOut, 20000) − 13000`**, ignoring the percentage override
  and `compactAtMost`. With the override at 50 it reported 967,000 **[live]**, where the trigger
  would be 490,000 **[inferred]**.
- For Opus 5.5 (output reserve 20k): 1M gives 967,000, 500k gives 467,000, 400k gives 367,000, 200k
  gives 167,000. **[live]**
- **Source `auto` skips threshold compaction**: compaction is reactive, when the API refuses an
  over-long prompt, and the terminal's indicator shows the percentage used rather than a countdown.
  The answer still carries `autoCompactThreshold` (Haiku 4.5: 167,000) and no buffer category.
  **[code]**, not seen compacting.
- **`/context` in the terminal** uses the same analysis but can show the lowered window before
  enrolment; the control request cannot. **[code]**
- Under `CLAUDE_CODE_DISABLE_1M_CONTEXT`, a window resolving above 200k or to `auto` draws "the 200K
  limit isn't enforced for {model}, so this session can grow past it". **[code]**

## What the bus carries

- **`get_context_usage`.** `maxTokens` and `rawMaxTokens` are both the resolved window, no longer the
  model's **[code] [live]**. `autoCompactThreshold` is as above, absent while auto-compact is off.
  `autocompactSource` is one of `env | settings | clientdata | experiment | model-default |
  unknown-model | auto` **[live]**, though not in the CLI's own published response schema. Optional:
  `loadRaise`, `autoWindow` (the lowered size, once enrolled), `autoWindowAnnouncement`,
  `lastCompactedAt` **[code]**, none seen headless.
- **`detail`.** `"summary"` "answers from the last response's usage and local estimates without the
  per-category token-count calls"; `"full"`, the default, counts each category with the token-count
  API. **[code]** 2.1.336's extension forwards `detail: "summary"` and drops any other value;
  2.1.310's called the SDK with no argument, so every ask was full. A summary ask to a CLI whose
  `initialize` reported no `claude_code_version` is answered with neither `usage` nor `error`.
  **[code]**
- **`result.modelUsage[model].contextWindow`** is always the model's window. **[code] [live]**
- **Nothing else local states the window.** Not `system/init`, not `initialize`, not
  `compact_boundary`'s metadata. **[live] [code]** An `autocompact_state` message carrying `{ enabled,
  effective_window, threshold, enforced, source }` is emitted only in cloud sessions; the SDK and the
  extension would forward it as an `io_message`, and the panel has no handler. **[code]**
- **Notices.** `system/informational` with `tag: "auto_compact_window"` carries the lowered-auto
  notice ("This session is on auto, which now autocompacts near {size} tokens instead of 1m … To opt
  out, run /autocompact 1m.") and the load-raise one. `system/notification` keys
  `auto-compact-window-env` and `model-context-window` carry the startup warnings. **[code]**
- **No request reads or sets the window** besides `get_context_usage`. `update_settings` takes only
  `outputStyle` and `effortLevel`. `get_settings` returns the raw layers, not the resolved window.
  `apply_flag_settings` accepts `autoCompactWindow` and the per-model key, but a running session's
  answer did not move. **[code] [live]**

## Changing it

- **`/autocompact`** works as a user message in stream-json **[live]**. Bare, it prints a status:
  "Auto-compact window for Opus 5.5: 1m tokens (default for this model)", with `from
  CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `from settings` and `default for an unrecognized model` as the
  other origins. With a size or `auto` it writes `modelSettings.<model>.autoCompactWindow` in user
  settings, for the current model only, and refuses while the env var is set. **[code]** The
  announcement's answers are `auto all` (every lowered model, keeping earlier sizes aside), `auto
  model`, `keep all` (1M, or the saved size, for each lowered model) and `not now`. **[code]**
- **A running session** captures its configured size at launch, and no general path refreshes it.
  **[code]** Going back to 1M is the exception: `/autocompact 1m` in a session on the lowered
  window put it back on 1M at once, answered by the next `get_context_usage` before any further
  request. **[panel]**
- **A model change** is answered for at once: with no prompt sent, a `get_context_usage` straight
  after `set_model` succeeded named the new model with its own window and source, 1M `model-default`
  for Sonnet 5.6, 200k `auto` for Haiku 4.5 and 1M `settings` for Opus 5.6, which had 1M saved
  (2.1.354). **[live]**
- **On resume** the window is resolved afresh and enrolment decided again. **[inferred]**
- **The terminal** also has an *Auto-compact window* row in `/config` and an offer dialog; the
  panel has neither. **[code]**

## The panel (2.1.336)

- **Its gauge** divides by `min(contextWindow − min(maxOutputTokens, 20000) − 13000,
  autoCompactThreshold)`, the formula over `result.modelUsage`; before any result, over `rawMaxTokens`.
  2.1.310 used the formula alone. It reads the threshold with summary asks: on a live assistant frame
  while stale (after launch, a compaction or a model pick), and again after a turn with a tool round
  while the window is the lowered one and the gauge is showing. Only for the session's reported
  model. A stale threshold keeps capping until the next read. `isAutoCompactEnabled` is never
  consulted. **[code]** The CLI's changelog: "[VSCode] Fixed the context usage indicator showing full
  after a session went back from the 400K auto-compact window to 1M".
- **When it shows** is a setting new in 2.1.336, `claudeCode.contextUsageThreshold`: percent used
  above it, default 50, 0 from the first reply. The tooltip still reads "N% of context remaining
  until auto-compact". The new look draws a continuous ring, and a click opens *Context usage*, which
  shows `totalTokens / rawMaxTokens` from a full ask. **[code]**
- **The lower-auto card** is its only control for the window, mounted above the composer form. Its
  wording is all `autoWindowAnnouncement`'s, and its buttons send `/autocompact auto all`, `auto
  model` or `keep all` as a human message, after a fresh summary read. It shows at most three times
  per account and remote, never again once closed, which the extension keeps in `globalState` and
  pushes as `update_state.config.lowerAutoCard`; the webview reports it with `note_lower_auto_card`.
  **[code]**
- **The extension passes nothing about the window** to the CLI: no env var, no spawn-time flag
  setting, no dialog kind. **[code]**
- **A compaction** zeroes the gauge's count and marks the threshold stale; the transcript row reads
  "Compacted · auto|manual · from Nk tokens". **[code]**
