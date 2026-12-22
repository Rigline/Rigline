# The bus: what crosses it, who may read it, and who may change it

Every exchange between the panel and the extension host goes through one `postMessage`, and Rigline
wraps it. This is what the traffic actually looks like, what a tap is handed, and the rules an
outbound write obeys. The reasoning is D3, D8 to D10, D20, D21 and D51 in
[decisions.md](decisions.md); the code is `packages/host/src/pre.ts` and
`packages/host/src/kernel/`. [host.md](host.md) has the pre hook's job in summary;
[identifiers.md](identifiers.md) has how the message types and payload fields are harvested.

## What crosses it

Three shapes, and only three.

```js
{type:"request", channelId, requestId, request:{type:"rename_tab", …}}   // correlated
{type:"response", requestId, response:{type:"rename_tab_response", …}}   // its answer
{type:"update_session_state", sessionId, …}                              // bare notification
```

The app wraps a correlated request itself, in `sendRequest`; `send` posts a notification bare.
Inbound, one listener enqueues everything onto `this.fromHost` and a `for await` loop dispatches on
it; inbound *requests* from the host go through a second dispatch method. Those four sites are the
whole protocol, and they are where it is harvested from.

**From 2.1.340 a large inbound post arrives in frames.** At 128 KiB or more the extension host posts
`{type:"from-extension", parts}` in place of `message`: UTF-8 JSON frames, a session load split
into its envelope and slices of its messages, anything else one frame. The pre hook joins them by
the app's own rule before any tap or ask reads the post, and leaves the frames for the app, whose
listener consumes them next. A framing it has no rule for is a host error, and nothing is tapped
(D151; [research/framed-posts.md](research/framed-posts.md)).

`request` and `response` are envelopes, not message types. A plugin may tap either, and sees every
request or every reply crossing the bus; what it may never touch is `channelId` or `requestId`,
which are correlation state — the fields layer has no entry for an envelope, so neither has any
manifest.

**`io_message` is a protocol nested inside ours**, and is deliberately never unwrapped. It carries
one Claude Code CLI record — `{type:"assistant", sessionId, message}` — which in turn carries the
Anthropic message format. Those names belong to the CLI and to Anthropic, not to the VS Code
extension: there is nothing to harvest them from and no version to pin them to, so they are not
published as message types. What the host does instead is make the shape its own problem, in
`plugin-api/src/stream.ts`, so a plugin writes `ctx.onToolUse(…)` rather than learning three layers
of envelope.

## One egress

The app calls `acquireVsCodeApi` exactly once, during boot, and every outbound message goes through
the object it returns. The pre hook wraps that function before the bundle body runs, caches the
single real call, and returns its own object — so there is exactly one place an outbound message can
be seen or changed, and it is ours. Once the app has made that call, the kernel replaces the global,
before any plugin loads, with one that throws as VS Code's own does on a second call, so a plugin
reaches the bus through `ctx`. That is not a wall: a plugin shares the app's page and can reach the
app's own code (D79).

Inbound, a `message` listener registered at static-import time precedes the app's own.

If `acquireVsCodeApi` is not there to wrap, `diagnostics.acquireWrapped` is false and nothing here
can post. That is a real state *Diagnostics* reports rather than an assumption.

## Reading: a tap gets a frozen clone

`ctx.onMessage(type, handler)` is keyed on **type**, which means two things at once, on purpose.
Every message is recorded under its outer type, and a `request` or `response` envelope is *also*
recorded under its inner type, with the inner payload as the value. So `onMessage("request", …)`
sees every request crossing the bus, `onMessage("rename_tab", …)` sees just those and is handed the
request payload, and `onMessage("list_sessions_response", …)` sees just those replies. Unwrapping a
reply loses the `requestId` that says which request it answered; the envelope is still recorded
under `"response"` for anything that needs to join the pair itself.

**The inner payload is recorded under its type only when it carries one.** A reply whose payload
has no `type` string is recorded under `"response"` and nowhere else, so a tap on its
`<request>_response` name never fires. The harvest derives reply names by convention, so that
name can be in `generated.ts` and pass a manifest's check all the same. Before building on a
reply, read the extension host's side and confirm the payload names itself. Claude Code's
`get_claude_state` reply does, which is what makes `uses.models` possible.

**A handler is handed a frozen deep clone, never the object on its way past, and that is enforced
rather than documented.** Handing over the live object would make every read tap an undeclared write
capability: a handler could rewrite an outbound payload, rewrite the `requestId` an envelope
correlates on, rewrite an inbound message before the app's own listener saw it — this listener is
registered first — or mutate a replayed message already delivered to somebody else.

The freeze is deep for the same reason. A shallow `Object.freeze` leaves `envelope.request.title`
writable, which is the entire capability being closed. The `isFrozen` check inside the walk is the
cycle guard, not an optimisation: `structuredClone` preserves cycles.

One clone serves every tap on one message, so no tap can see another's view. A clone that fails is
fail-closed: the taps are skipped and the failure is recorded, because the only alternative is
passing the original.

Clones are what the guarantee costs, and the cost scales with payload size rather than message count
— a streaming delta clones in a microsecond or two, a `list_sessions_response` runs hundreds of
times that in proportion to how many sessions are on disk. `tapCloneMaxMs` and `tapCloneMaxType` are
tracked by name for that reason: the distribution is skewed enough that a total alone cannot be
acted on.

## The replay buffer, and why it is sealed

Plugins load from a *dynamic* import at the tail of the bundle, so the startup exchange — `init`,
`get_claude_state`, the session list, the first `get_session_response` — is already over before any
plugin can register. The pre hook buffers from boot and replays to a tap that registers late, so a
plugin sees the boot traffic it would otherwise have missed (D3).

Replay clones per late tap rather than at record time: gating the cost on a listener existing is
only sound if nothing safe has to be kept for a listener that does not exist yet, so the buffer
holds the app's own objects and the freeze happens on the way out.

The post hook seals the buffer once every plugin has had its chance, in a `finally`. That is not
tidiness. A panel is created with `retainContextWhenHidden`, so an unsealed buffer would retain
every message the window had ever seen — every streaming delta of every turn — for as long as it
stayed open.

Seal state is `diagnostics.bufferSealed`, and it is the signal a harness test waits on to know that
plugin loading is done, refusals included.

## Writing: the rewrite chain

The rules, together, are D20 and P4:

- **Outbound only.** The chain cannot originate a message or touch an inbound one. A plugin adds to
  what the app said; it does not speak for the app.
- **Patch-shaped.** A rewriter returns an object of fields to replace, or nothing. It never returns
  a message.
- **Declared.** Only fields named under `uses.rewrites` for that type, and only fields the harvest
  proved the app sends at every site.
- **Synchronous.** The chain runs inside `postMessage`, which cannot wait.
- **The app's message reaches the extension host whatever a plugin does.**

Per type, in registration order — which is registry order — each rewriter is handed a frozen view
with earlier patches already applied, and returns a patch or null. The result is a copy; the app
built that object and may still hold it, and a host that edited it in place would be doing to the
app exactly what the read-only guarantee stops plugins doing. With no rewriter registered for a type
— the overwhelmingly common case — the original object goes out untouched, so nothing pays for a
capability nothing used.

A request is patched *inside* its envelope, which is how `channelId` and `requestId` stay beyond
reach: what a rewriter is handed, and what it can replace, is only ever the inner payload.

The split between the two files is worth knowing before changing either. `pre.ts` owns the order
patches apply in and the guarantee that the message goes out either way — and stays free of the
manifest, so it names no harvested identifier and is version-independent. The `rewrites` capability
module owns entirely *whether a given patch is allowed*: the declaration, the validation and the
attribution. What reaches the pre hook is a function that returns a validated patch or null and
never throws.

### What `patchViolation` refuses, and what each rule closes

| rule | the silent failure it closes |
| --- | --- |
| the field must be declared | the manifest is the contract; an undeclared write is unauditable |
| the field must already be present | a rewrite replaces, never adds — a field renamed upstream becomes a named failure rather than a dead property nothing reads |
| the value keeps the `typeof` of what it replaced | the extension host applies `rename_tab` only when the title is a string, and otherwise drops it without a word |
| a thenable is rejected, not awaited | a returned promise means the plugin believes something untrue about when its work happens |

A violation, or a throw inside the transform, disables that plugin and posts the message unmodified.

`diagnostics.rewrites` carries one record per registration: plugin, type, fields, `ran`, `applied`,
`missed`. Those three answer the whole of "did my rewrite land" — `ran` is every time the chain
reached it, `applied` every time its patch stuck, `missed` the sends that went out before it
registered at all.

Where two plugins declare the same field of the same type, the install reports it by name and in the
order the patches compose. It is never refused: composition is well defined, and which of two
plugins should win is not Rigline's call.

## `resend`, and the boot race

A rewrite of an early message type always misses the first sends. `rename_tab` fires from a reactive
effect at session creation, long before a dynamically imported plugin could have registered. So for
such a type `ctx.resend(type)` is the normal pattern rather than a fallback: register the rewrite,
and once the app has sent the type, ask for it again.

What is stored is the app's **last original** message of each type, never the patched result, so a
resend re-runs the chain from what the app said rather than compounding patches. The envelope is
rebuilt with a **fresh** `requestId`: the app's outstanding-request map resolved and deleted the
original long ago, and reusing it would be claiming to be a reply to something. The app answers an
unknown id with a console warning that no handler matched, and drops it. Nothing else happens.

A resend while the chain is running is refused — a rewriter resending its own type would re-enter
the chain and never come back, and the failure is a hung webview rather than a disabled plugin, so
the guard is in the host rather than trusted to authors.

A resend is deliberately **not** tapped. A reader reports what the app said, and this is the plugin
layer speaking; `diagnostics.resent` is where it shows up instead.

`outboundSeen(type)` is read once when a rewriter registers, and that instant's count is `missed`.
It is counted at the egress rather than derived from the replay buffer, which is the obvious source
and the wrong one: the buffer stops recording at the seal, records both directions under one key for
an envelope type, and would freeze the number for exactly the plugin whose window is widest — one
registering from a promise or a timer, after `setup` returned.

## Asking: the host's own requests

The host may send a request the app itself sends, read-only and from a list in host code (D120).
`bus.ask(channelId, type, fields?)` posts `{ type: "request", channelId, requestId, request: { type,
...fields } }` with a fresh id, outside the rewrite chain and untapped, and in a microtask, so an ask a tap makes
goes out after the message it tapped: asked synchronously, one about a `launch_claude` reached the
extension before the launch and was answered "Channel not found". The inbound listener settles the ask by
`requestId` before anything is recorded, so the reply reaches no tap and no replay; the app still
receives it, warns that no handler matched, and drops it. Eight may await a reply at once, each for
a minute, after which it resolves to null. `diagnostics.asked` and the `ask` meter count them.

The one request on the list is `get_context_usage`, asked by the context service below. A write a
person causes goes through the panel's own controls instead, never an ask (D120 as amended): see
*Models*.

## Services derived from the bus

The capabilities below are not taps a plugin could write itself, because the derivation behind them is
read off minified code and inverts silently (P5). The host owns them, one tap serves every plugin,
and the tap is subscribed on first use rather than at boot — the pre hook clones a message only when
a tap exists, so an unconditional tap would charge every panel for a stream no plugin read.

**Session** (`ctx.onSessionId`). `update_session_state` is the one report of which session a panel
is hosting, and on a switch it first re-sends the *departing* id with `isFarewell: true`. That
farewell is what makes a switch observable rather than merely eventually-consistent. The rule has
one branch and it is easy to invert: a farewell for the id we are showing clears it; a farewell for
any other id is a report about a panel state we never saw and changes nothing. With only one session
open the two readings agree, which is why the wrong one looks like the feature working. `null` does
not distinguish "none assigned yet" from "the one we had has departed", because nothing downstream
needs them told apart.

Three alternatives lose, and are worth not re-proposing: `get_session_request` says a session was
fetched, never that one was left; `session_states_update` carries the workspace-wide active session,
not this panel's; and the panel's own `?session=` URL parameter is not an identifier layer a
manifest could declare against, so nothing could refuse a plugin when the extension moved it.

**Tools** (`ctx.onToolUse`, `ctx.onToolResult`). A `tool_result` block names no tool — it carries a
`tool_use_id`, the output and `is_error`, and nothing else. Joining it back to the call is the
difference between "something finished" and "`EnterWorktree` succeeded", and getting it wrong is
silent, with a plugin acting confidently on the wrong answer. So the host keeps a bounded,
insertion-ordered map of calls awaiting a result and does the join (D51). A result whose call is not
remembered — made before this panel connected, or aged out — is **dropped**, not delivered with a
guessed name: the tool's own name is exactly what is missing.

The map is bounded for the reason the buffer is sealed. A result follows its call within seconds and
the extension keeps the real history; an unbounded map would be D3's mistake made a second time, and
on a long-running panel the larger of the two.

Tool *names* are deliberately untyped and unchecked. They belong to the CLI and to whoever wrote the
tool, so a misspelled name matches nothing, silently. That is the accepted trade for the capability
existing at all, and it is why everything above the name — the envelope, the block shape, the id and
the input — is pinned where it can be tested.

**Context** (`ctx.onContextUsage`). How full the panel's session's context is, and where it
compacts (D121). The service follows one channel, the last `launch_claude`, and starts from nothing
on a new one. *Used* is one API message's tokens from the main conversation's records: a
`message_start` stream event, then `message_delta`, then the assistant records, each raising the
count, and a new message replacing it. *Limit* and *window* are Claude Code's answer where it has
given one, to the service's ask or to the panel's own, and the limit is the panel's arithmetic over
the `result`'s `modelUsage` otherwise. It asks when a channel starts, after a compaction, at a
`set_model_response`, and when `system/init` names a model not yet answered for, one at a time; where the panel asks for a summary, which counts no
tokens, also as the first message after each of those begins and at every `result`. The panel's own ask
and reply are tapped by their types rather than as envelopes, so a reply is matched to the oldest
unanswered ask. An answer that states a 1M window as the model's default, to an ask made before
the model's first reply on the channel, gives its count alone: that reply may lower the window, so
the limit and window wait for the next answer. From a compaction to the next reading the usage is
*stale*. The pure half is `plugin-api/src/usage.ts`.

**Cost** (`ctx.onSessionCost`). What the panel's session has cost, by Claude Code's own estimate
(D129). The service follows the channel the way the context service does, in `kernel/channel.ts`,
and reads each top-level `result`: `total_cost_usd` is the CLI's running total, restated in full
each time, so the latest wins and nothing is summed. A new channel starts from nothing, since a
reopened panel's history carries no cost. `metered` is read from the auth status that
`init_response`, `update_state` and `login_response` carry. The pure half is
`plugin-api/src/cost.ts`.

**Prompt cache** (`ctx.onPromptCache`). When the panel's session's prompt cache lapses, and
whether the settings have moved since (D152 as amended). Not derived from the bus: the panel's
session holds its own record, `promptCacheRecord`, which the service reads as the models service
reads the model, finding the session above `footerSpacer` on each commit. `expiresAt` is the
record's `anchorAt` plus its lifetime, already on the webview's clock, so the panel's own correction
for a remote host, its side questions and each version's rule all come with it. The service keeps
the settings live when each new reply reached the record (the resolved model, the effort or the
thinking level, and `fastModeState`), and `changed` names each that differs now. `expiresAt` is a
time, so the service publishes on the session's changes alone and the plugin keeps the clock. The
pure half is `plugin-api/src/cache.ts`. Our own derivation from the conversation records, before
it read the panel's, is in `1ac7f01`.

**Limits** (`ctx.onUsageLimits`). How much of the plan's five-hour and weekly windows is used
(D129), as the newest reading any panel on the machine has for the account (D147). Three sources:

- A session's `rate_limit_event`, in an `io_message` on the panel's own channels, observed at the
  envelope's `hostForwardedAt`.
- `panel_usage_update`, an inbound request on channel `""` that the extension pushes to every panel
  in its window, with no time of its own. A window sent as `null` is deleted, and one without
  `resetsAt` never replaces one with, as the panel merges.
- Other panels' readings, on the channel host.md describes, keyed by the account `config.account`
  names on `update_state` and the `get_claude_state` reply.

`supersedes` decides which reading stands. A window past its reset reads as used 0, on a timer of
the service's own. A change of signed-in identity clears the windows, because the panel clears its
own then. The pure half is `plugin-api/src/limits.ts`.

**Models** (`ctx.onModelState`, `ctx.applyChoice`). Which models the install offers, which model and
effort are live, the person's default, and whether this session still needs a choice (D120 as
amended, D139). Not derived from the bus, except whether a session has chosen: the panel's own
session holds all of it, and a choice goes through that session's own setters. Every shape here was
read in the webview and extension-host bundles; none is documented.

- **The composer footer is handed the session as its `session` prop**, two fibers above the
  `footerSpacer` element's in 2.1.301. Its signals `modelSelection`, `effortLevel` and
  `claudeConfig` (with `drawnClaudeConfig`, the live config falling back to the stored one, from
  2.1.300) are what Claude Code's picker draws, and `subscribe` follows them. Its `setModel`,
  `setEffortLevel`, `setThinkingLevel` and `setUltracode` are what the picker calls: each sets its
  signal first, then sends `set_model` or `apply_settings` on the session's channel, and rolls back
  and says why in a notification if Claude Code refuses. The panel-session harvest layer asserts
  them all (D11).
- **What `update_state` carries is not what is live.** `state.modelSetting` is the user setting,
  which seeds a session's `modelSelection` only when it launches. `state.settings` is the host's
  cache of `settings.json`, which the host writes for a model but not for an effort: it saves an
  effort through the CLI, so `settings.effortLevel` goes stale on the first change.
  `state.claudeSettings.applied` is the CLI's own answer, `{ model, effort, ... }`, and the panel's
  effort seeds from it.
- **A request sent around the panel leaves its picker behind.** The panel re-reads the CLI's
  applied settings only after a slash command's turn, a reconnect or a refusal fallback, so a
  `set_model` it did not send is applied by the CLI and never shown. That is why a choice goes
  through the setters.
- **`set_model` takes `{ model: { value } }`**, the picker passing the config's own entry, and
  `"default"` meaning none. It answers `set_model_response`, whose `applied` is the CLI's
  applied-settings object, absent where the write returned none.
- **`apply_settings` reaches six keys of Claude Code's own `WEBVIEW_WRITABLE_SETTINGS`**, each with
  its own value check, and throws by name on any other: `effortLevel`, `switchModelsOnFlag`,
  `remoteControlAtStartup` and `fastMode` at user settings, `outputStyle` at local settings, and
  `ultracode` at flags, which `flagsOnly: true` selects.

Whether this session has chosen is read off the bus: the panel's own `set_model`, or
`apply_settings` carrying `effortLevel`, which a choice applied here now sends too, and reset by
each `launch_claude` that does not resume. The pure half is `plugin-api/src/models.ts`.

**Editor context** (Rigline's own, no `ctx` member). Whether the open file or the selected lines go
with a message (D150). Not derived from the bus either: the panel's session decides what its `send`
attaches, so the hold is on the session. Read in the 2.1.310 bundle and driven in the harness; none
of it is documented.

- **`selection` is a signal on the same session the model capabilities read**, holding what the
  host's `selection_changed` last gave the session on screen: `{ filePath, sourceUri, startLine,
  endLine, startColumn?, endColumn?, selectedText? }`. With `selectedText` the send adds
  `<ide_selection>` carrying the text; without it, `<ide_opened_file>` carrying only the path. Lines
  are the block's own numbers, from `startLine` to `endLine`. The host leaves `selectedText` out for
  a file it excludes, by its own patterns or by a `.gitignore` while `claudeCode.respectGitIgnore`
  is on, so a selection there reads and sends as the file alone, in Claude Code's chip and in
  Rigline's (read in 2.1.330's `extension.js`).
- **Claude Code's chip renders while `selection.value` is set**, with a divider before it, and its X
  is `dismissSelection()`: the value moves to `dismissedSelection` and the signal empties.
  `applySelectionUpdate(sel)`, what `selection_changed` calls, keeps a dismissal while the new
  selection is the same one, or the same file with nothing selected, and otherwise clears it and sets
  the signal. Given nothing, it clears `dismissedSelection` without moving the signal, since the
  signal is empty already, which is why the chip re-reads after each `selection_changed`.
- **In the new look the chip outlives its selection**, from 2.1.336: the footer draws the last one on
  for 200 ms after the signal empties, for 2 s after an edit's diff closes, and for as long as an
  Edit or Write permission card covers the composer. So the chip is no evidence that anything is
  attached; the session is (read in 2.1.350 and 2.1.354, driven in 2.1.350).
- **`send` reads the selection synchronously, before any `await`**, and attaches it only where it
  differs from `lastSentSelection`, which it then sets to what it attached. A send with nothing
  attached resets it to nothing, but two sends in a row on unchanged lines attach only the first, so
  a tick clears `lastSentSelection`.
- **A new session paints Claude Code's chip for at least one frame** before anything can find it:
  the panel seeds a new or activated session's selection as it makes it, and the footer element is
  replaced with the session. A subscriber that dismisses synchronously, found on the next commit,
  keeps the selection out of every send; the frame is what the stylesheet is for.
- **An initial prompt only fills the composer.** `initialPrompt` is read into the editor, never
  sent, so a session activated with one carries no selection past the hold.

## Rates

`outbound`, `inbound`, `tapClone`, `resend` and `ask` each carry a per-second peak and when it happened, as
every hot path does (D53). A cumulative counter cannot be read: an hour of ordinary work and four
bad seconds are written identically. When a panel misbehaves, the peaks are the numbers that
separate them.
