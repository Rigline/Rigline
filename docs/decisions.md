# Decisions

The durable record. Principles are the rules the architecture is derived from; decisions are
choices made under them. Amend by editing the entry and noting the date; the file should read as
what is true now, never as a history of what was once true.

A decision's number is its identity, not its position: source comments cite them, so a new entry
takes the next free number and sits in the section it belongs to, and numbering runs monotonically
within a section rather than down the file.

Measurements cited here were taken during a prototype investigation across extension versions
2.1.200 to 2.1.268, whose notes are not in this repository. Treat every one of them as indicative
and re-measure before quoting it as current; none of them is load-bearing for a decision in the
sense that the decision would reverse on a different number.

## Principles

**P1. Anchor only on names that cross a serialisation boundary.** CSS-module class names, JSON
field names, unmangled property names. Never a minifier-chosen identifier, in any layer, for any
reason. Build-time harvesting may anchor on unminified property names (`sendRequest`,
`processRequest`, `memoizedProps`) because codegen asserts every anchor against the pinned bundle
and fails loudly; a plugin may not, because its failure is a blank panel with no attribution.
Match shapes, never a particular identifier: `processRequest($)` in one build is
`processRequest(e)` in another.

**P2. Declared dependencies are enforced, not trusted, and enforcement means identifiable and not
merely present.** The manifest is data, read without executing the plugin, checked against what the
installed extension contains, and a plugin whose declaration does not hold is refused by name with
the specific missing identifier. A capability that hands over derived state still declares what the
host taps for it, so a retirement upstream refuses the plugin instead of leaving a handler that
never fires. Proving an identifier *exists* is the easy half and was for a long time the only half:
a CSS-module class names a look, not a thing, so a check that stops at existence will pass a name
that points at two different controls and let a plugin decorate the wrong one in silence (D7).

**P3. One plugin's failure never costs another plugin, or the loader.** Refusal at load, isolation
at runtime, and an install that reports a plugin problem and injects around it. What blocks an
install is only what makes injecting itself wrong: a collapsed harvest, which blocks that one version
(D104), or a failure in Rigline's own build.

**P4. Reads are immutable; writes are declared, patch-shaped, outbound and synchronous.** A tap is
handed a frozen deep clone. A rewrite returns a patch over declared fields of a message the app
chose to send, applied by the host, composed in registry order, and the app's message reaches the
extension host whatever a plugin does.

**P5. A derived value is null when unknown, never approximated.** The host owns a derivation when
getting it wrong is silent. A plausible substitute is worse than an absence because the consumer
cannot tell them apart.

**P6. The plugin contract is an output, not a toolchain.** One browser-target ES module plus a
manifest. A convenience build preset is shipped; "plugins are built with X" is never published.

**P7. Version-specific data is derived where it is installed, never shipped.** The payload is one
prebuilt pair that fits any version; the identifier tables beside it are harvested from the
bundle being patched, per installed directory. There is no version matrix. The same holds for the
identifier types an author compiles against, which is why none are published (D40).

**P8. Loud beats silent, and absent beats wrong.** Every failure mode must be attributable to a
plugin or to a named anchor. A feature that is cleanly missing is preferred to one that is subtly
wrong. Where a check cannot be made loud, the reason is written down beside it.

**P9. The line is a person's control and Anthropic's restrictions, not read against write.** Rigline
may do anything that leaves a person in control of their own tools and leaves every restriction
Anthropic wants to enforce standing. It never subverts Anthropic's control over model access, how
subscriptions and API keys work, or the prohibitions on reverse-engineering model weights and
decompiling Claude into something a person can read. Direction is the wrong test because it does not
track harm: a write a person asked for, to a choice the panel already offers them, takes nothing from
anybody, where a read that gathered their usage off the machine would. The test is whether a person's
gesture causes it, whether the panel already offers them that same choice, and whether every
restriction still stands once it has run. A capability failing any of the three is refused whatever
its shape; one passing all three is not refused for being a write. D77 is this stated publicly, and
D120 derives the host's own requests from it.

## Decisions

### Injection and boot

**D1. Injection is two lines added to the installed `webview/index.js`.** A static `import` at the
head, which runs before the app boots, and a dynamic `import()` at the tail, which runs after
`createRoot().render()`. Neither names a minified identifier, so the patch is version-independent.
Module scripts propagate their nonce to imported descendants, which is what lets the CSP admit it.

**D2. Only Rigline's own pre hook is in the static import.** A throw there fails the module graph
and the panel renders blank with no attribution. Plugins load after boot, dynamically, each in its
own try/catch.

**D3. The pre hook wraps `acquireVsCodeApi`, taps both directions, buffers the startup exchange
and replays it to read taps that register late.** Without replay a plugin misses the boot exchange,
which is where session and worktree state arrives. The buffer is sealed when plugin loading
completes, so it is bounded by boot traffic rather than growing for the life of a panel created with
`retainContextWhenHidden`. Replay is for reads only; a rewrite applies from registration forward.

**D4. Every installed extension version is patched, each with tables harvested from its own
bundle.** An update installs a new directory beside the old one and VS Code keeps serving the old
one to windows already open, so patching only the newest reads as the install having silently
failed.

### Identifier layers

**D5. Identifier layers are an open registry in core.** Each layer supplies a harvest, a floor that
guards the harvest's own regex, a diff and a declaration check. Initial layers: CSS-module classes,
the protocol in four directions, outbound payload fields, host replies, React internals. Adding a
layer is one module; nothing else enumerates them.

**D6. Class names resolve module-scoped, through a map harvested from the bundle, never through
substring selectors.** Local names collide across modules (`tab` lives in two), so a flat map
silently resolves the wrong one. The map is grouped by the six-character hash suffix, which is the
module identity and has never been observed to change while the module survives.

**D7. A curated anchor table maps stable names to module-scoped classes, refined where a class is
not an identity, and is the primary way a plugin targets UI.** `modelPill` rather than `("gGYT1w", "modelPill")`. The update flow validates
the table once per extension version; a retired anchor refuses only the plugins that use it. Raw
`cls(module, local)` stays as the escape hatch so curation never blocks an author. Confirmed by
Leo 2026-09-13. It is also the only thing that can repair a plugin whose author has not touched it,
which is what makes curation load-bearing rather than cosmetic (D44).

**A class names a look, not a thing (amended 2026-09-14).** `modelPill_gGYT1w` is on the model
picker *and* on the agent-map button, because both are pills and sharing a pill style is what a
style is for. `watch` resolved the class and took the first match, so three first-party decorations
spent an afternoon glued to the agent map — passing every check, including the probe's own ordering
check, because they were correctly placed against the anchor they were given. Measured across
2.1.270, five of fifteen identity anchors have this property: `modelPill` (3 application sites),
`transcriptRow` (3), `assistantRow` (8), `userRow` (3), `sessionListItemName` (2).

So three things change. `kind` splits three ways rather than two, because "element" conflates a
**singleton** (the model pill, the composer: exactly one, and a second match is a bug) with a
**collection** (transcript rows: many by design, where the question is whether everything carrying
the class really is one), and the uniqueness rule is not expressible until they are told apart.
`style` keeps its meaning and is exempt: a borrowed class being used in several places is the point
of borrowing it.

**An anchor resolves to a CSS selector, and the host queries with `querySelector`.** Resolving to a
bare class and reaching for `getElementsByClassName(...)[0]` is what made a refinement look like a
new feature needing a new word; against a selector it is simply the rest of the selector, and
`.modelPill_gGYT1w[role="combobox"]` is plain CSS with no vocabulary of ours in it. `singleton`
against `collection` then stops being a taxonomy and becomes which of the two standard calls to
make, and a descendant or child relationship becomes expressible for nothing — which the
module-and-local pair can never do, and which may well be the cleanest reading of
`sessionListItemName`. A singleton whose class is applied at more than one site must carry a
refinement or fail codegen by name.

`modelPill` takes `[role="combobox"]`, which the picker has and the agent map does not. ARIA is what
P1 asks for: it crosses a serialisation boundary, it is a contract the extension is unlikely to break
quietly, and it is not minifier output. The transcript rows take `[data-transcript-message]`, which
the app queries itself, and the assistant row `[data-testid="assistant-message"]`.

**An ambiguous singleton fails codegen and does not block an install.** The verdict is data — the
anchor resolves to null, with its reason carried beside it — and the two consumers read it
differently. `rigline codegen` exits non-zero and names the anchor, because in this repo an
ambiguous singleton is the table being wrong and a maintainer is standing there. `check` and
`install` report it for attention and let the per-plugin refusal do the rest, because an upstream
release that starts reusing a class is neither a collapsed harvest nor a failure of our own build,
and those are the only two things that may cost every other plugin its injection (P3). A module
whose class-map variable the harvest cannot find is *uncounted*, which is not zero: its anchors
still resolve and are reported as unverified, because an unknown read as "exactly one site" is the
silent pass this whole layer exists to stop.

**Only in Rigline's own checkout does it fail codegen (amended 2026-09-29, W39).** In a plugin
author's workspace nobody standing there can change the table, and failing there failed a new
scaffold's first `pnpm codegen` with advice naming a file the workspace does not have. There the
verdict is a note naming the anchor and the two repairs, a Rigline release or
`~/.rigline/anchors.json`, and `codegen` exits 0.

**`knownSites` is the acknowledgement, and it is bounded.** The count is an upper bound — it counts
every reference to a class, so the bundle handing one somewhere as a value reads as a site, which is
what one of `modelPill`'s three already is. Without a way to say "I have read these and they are one
control", a maintainer facing that has only two discharges: invent a refinement against something
that discriminates nothing, or relabel the anchor `collection`, which is a lie that switches the
check off for good. Under weekly extension releases the lie is the cheaper move every time, so the
rule would corrode itself. So a singleton may carry `knownSites: { count, why }` and is ambiguous
only above that count. It takes a `why` for the same reason a host patch does: the field exists to
be read by the next person, and a bare number invites bumping without looking. It does not blanket-
exempt — a count that climbs past the acknowledged one fails again, naming both numbers.

**Refusal is whole-plugin, not per-capability.** A tempting alternative nulls only the selector, so
`watch` refuses while the bare class survives for `ctx.anchor()` — on the grounds that the host
picking the wrong element silently is the real bug, and a plugin scoping its own CSS is responsible
for its own hygiene. Rejected, and worth writing down so it is not reopened: it hands a plugin a
class the host has just concluded is untrustworthy, with no channel to say so, and the CSS use is
the one that has already damaged a layout once. A name that means two controls is not a name, and
half-refusing it trades a legible failure for a subtle one (P8). Confirmed by Leo 2026-09-14.

What stays bespoke, and should, is substituting the harvested class into that selector: class names
are hashed per build, so a table cannot hold `.modelPill_gGYT1w` and stay true, and the substitution
is the whole reason the layer exists. `ctx.anchor()` keeps returning a bare class because a style
anchor is *borrowed* rather than queried — a plugin passes it to `classList.add`, never to a query —
so the two resolved forms serve the two kinds and neither plugin nor author ever assembles a
selector by hand.

And the count becomes a harvested fact rather than an assumption. The class harvest already reads
each module's map; counting how many places apply each class is the same pass, and it makes
ambiguity a build-time verdict per version and a `diff` signal the week an update *starts* reusing a
class. That is the failure this whole layer exists to catch, and until now it was the one kind of
drift nothing looked for.

The pattern worth carrying elsewhere: **a class proposes, something else disposes.** The transcript
capability survived the same ambiguity untouched, because `sweep` never trusts the class — it reads
each candidate's fiber and drops anything without a row identity, so a stray match costs it a little
work and nothing else. `watch` had no second opinion.

**D8. The protocol is harvested from anchored dispatch sites, never by scanning for `type:"…"`.**
The loose scan was measured at 41% other protocols (markdown AST nodes, Zod issue codes, MCP tool
names, Anthropic streaming events) while missing every inbound request type. Requiring an
underscore does not separate them.

**D9. Replies are derived from the request side.** A reply is declarable exactly when this webview
sends the request it answers. Scanning the host bundle for reply literals mixes in types that can
never arrive here (`control_response` belongs to the CLI's own protocol), and scanning forward from
a dispatch case mispairs when the case delegates.

**D10. Payload fields: reads never declare, writes always do.** The field harvest is a lower bound
where a send site spreads a variable in, so requiring declaration to read would falsely refuse a
plugin, while an undeclared write would land on nothing in silence. A missing read degrades
visibly as `undefined`; a missing write does not.

**D11. Build-time React anchors are asserted, not collected.** The devtools hook name, the fiber
props and the renderer descriptor fail the harvest outright when missing, so a build that would
leave the transcript capability silently empty cannot produce generated tables at all. Amended by
D102: a missing one now refuses the transcript's plugins, not the install.

### Plugins and the manifest

**D12. A plugin is a `rigline.json` manifest plus one browser ES module whose default export has
`setup(ctx)` returning an optional teardown.** The manifest is JSON, `api: 1`, schema-validated,
with every dependency under `uses` and host patches under `patches`. JSON rather than a JS export
so the host can report what an update broke without evaluating the plugin, module evaluation
being exactly where a broken plugin throws.

**A key the engine does not know refuses the plugin, and only that plugin (amended 2026-09-26).** A
top-level key was ignored where a `uses` key was refused, so a plugin written for a later 1.x would
have loaded without the key it relied on; both now refuse, `$schema` excepted. So does a key in a
`patches` entry (2026-09-27), which is where a later 1.x would narrow where a patch applies: dropped,
the substitution would be written everywhere. The rule holds at every depth, and `schema.test.ts`
compares each closed object in the schema with the validator's keys for it. And a manifest that
does not hold refused every plugin, because discovery threw: it is now named under *Needs you* and
the rest load (P3). It keeps its name, so a same-named plugin further down the roots does not stand
in for it. `add` still refuses outright, before anything is written. Tightening what refuses a
plugin is only possible before 1.0 ([stability.md](stability.md)).

**D13. Plugins are authored in TypeScript and built to one file by `rigline build`.** The output
contract (P6) is unchanged; the preset is a convenience. First-party plugins are packages with
`src/`, tests and a README.

**D14. Discovery happens at install time in Node; the installer bakes a registry the post hook
imports.** Forced by the webview CSP, which has no `connect-src`, so the webview can neither read a
manifest nor list a directory. The manifests are parsed as data and never evaluated.

**D15. A capability violation refuses at load and disables at runtime, by name.** Not "warn": a
warning implies `cls()` returns something, and whatever it returns renders as misplaced markup. A
runtime violation of something the compiler would have caught means the plugin was built against a
different extension version, and is reported as that.

**The disable does not depend on the throw escaping (amended 2026-09-26).** A throw disabled a plugin
only inside `setup()` or a callback the host wrapped, so a plugin that caught its own violation, or
made one from a timer of its own, stayed `loaded` and silent, and whatever it registered after the
host's teardown outlived it. A violation is now a `CapabilityViolation`, which the kernel turns into
a disable before it leaves `ctx`, and `own()` on a disabled plugin tears down at once. Any other
throw from `ctx` stays the plugin's to catch: probe catches a missing React renderer on purpose, so
the panel that reports it survives it.

**D16. Capability switches expand to the identifier-layer dependencies the host taps for them, and
the gate checks the expansion.** A boolean that grants a capability is still a dependency
declaration. The mapping lives in exactly one table read by both the Node gate and the load-time
check, so the grant and the gate cannot drift apart.

**D17. Refusal fixtures are test-only.** Plugins that exist to be refused (an unknown class, an
unknown field, a failed required patch) are never installed by default. Installing them live would
force an expected-refusals list to be maintained wherever refusals are scored. A `fixtures/`
directory was the planned home; the harness gives them a stronger one, as module source strings
handed to `preparePayload` (see [verification.md](verification.md)), so there is nothing on disk for
discovery to find at all.

**D40. No harvested identifier types are published; an author harvests and commits their own.**
`@rigline/plugin-api` ships the curated anchor names, the manifest type and the context types, and
no literal unions over the extension's own identifiers. It declares an interface, `RiglineIdentifiers`,
that is empty as published; `ModuleId`, `ModuleClasses`, `MessageType` and `OutboundFields` are
derived from it by conditional lookup, each falling back to its `string`-shaped default when the
key it looks for is absent. `rigline codegen` writes an author's harvest as a module augmentation
filling those keys in, and the author commits that file the way they commit a lockfile — a record of
the version they built and tested against, and the baseline `rigline diff` reads after an update.
The augmentation merges through an alias, so it names the package (`declare module
"@rigline/plugin-api"`) even though the interface is declared in a module the index only re-exports,
and it may live anywhere the author's tsconfig pulls in — verified in both resolutions, source
through `paths` and the emitted `.d.ts` through `node_modules`.

A published snapshot can never carry the version released tomorrow, which is exactly when an author
needs it; a green typecheck against one asserts only that the identifiers existed wherever codegen
ran, which is not the question anybody is asking; and shipping several under a selector rebuilds the
version matrix P7 exists to refuse, with ceremony. The contract is the install-time check on the
user's machine (D43); types are dev-time ergonomics and are scoped to that. With no local harvest
every union widens to `string` and a plugin still compiles, so a scaffold builds before codegen has
ever run.

The exception draws the line in the right place. `AnchorName` is Rigline's own vocabulary, curated
in this repo and versioned with the package, while module hashes and local class names are the
extension's vocabulary and are harvested where they are used. A plugin written entirely against
anchors needs no generated file at all, so the type system enforces D7's preference instead of
restating it.

**D41. Optional declarations sit in `uses.optional`, and refuse nothing.** It mirrors `uses` key for
key. An optional is checked against the installed version's tables exactly as a required one is, and
a missing optional is reported at install and carried into diagnostics; it simply never refuses the
plugin. Only the two lookup-shaped capabilities need a runtime grant: `ctx.optional.anchor(name)`
and `ctx.optional.cls(module, local)` return `string | null`, so `strictNullChecks` makes the author
handle absence, while `ctx.anchor` and `ctx.cls` keep returning `string` because the declaration
check already refused a plugin whose required identifier is gone. An optional message, rewrite or
switch needs no API at all: the handler never fires, which is already what absence does, and the
declaration only stops it refusing the plugin. `ctx.watch` is the one place that rule needed
extending rather than restating, added 2026-09-14 when the grants were built: it takes an anchor
*name*, not a class, so an optional anchor would otherwise be resolvable and unwatchable. It accepts
an optionally-declared name and returns a no-op teardown when the class is absent, which is the same
"the handler never fires" answer, reached the only way the signature allows. The rule the grants follow,
learned by getting it wrong first and fixed 2026-09-14: a lookup-shaped capability has two methods
and each reads its own half, so `ctx.anchor` refuses a name declared only optionally and sends the
author to `ctx.optional.anchor`, where the null is unavoidable; everything else has one method,
which reads both halves. Optional decides the verdict when the thing a declaration rests on is
gone, never whether the method exists. Reading the required half alone made a plugin that declared
`tools`, a message tap or a rewrite optionally throw on its first call and disable itself — on
every version, including the ones where the identifier was present — which is not a weaker form of
the guarantee but the opposite of it. Two of the three first-party plugins found it independently,
from different capabilities. Nesting `optional`
under `uses` rather than beside it keeps the check as the same walk over the same contracts with a
different verdict, so a capability added later is optional-capable without anything being taught
about it. In code that walk is one method: a contract answers `gaps()` with every identifier its
declaration depends on that the tables lack, and the two verdicts are the first gap over the
required half and all of them over the optional half.

Two grants rather than one function typed from the manifest. Making `ctx` generic over a
`const`-asserted import of the plugin's own `rigline.json` does work, and is rejected: it makes the
entry module compile-depend on its manifest through import attributes, it is fragile across a
stranger's tsconfig, and it buys a keystroke. Two grants keep the load-bearing dependencies legible
in the source — what a plugin hard-depends on is what it calls without `.optional` — and for code
that runs in the app's realm with full DOM access, reviewable beats terse.

**D42. A plugin ships one build; per-extension-version variants are rejected.** Rejected rather than
deferred, so it does not come back. Variants address backward spread only, and an author cannot
build one for a version that does not exist yet, which is where the cost actually falls: the painful
window is between an extension update and the maintainer catching up, not between a user and an old
release. Declared identifiers plus D41 already say "works wherever these exist", forward, without
prophecy. Users take the extension update almost immediately, so backward spread is transient on one
machine (the D4 window) and narrow across users, and a user who pins is served correctly by D43's
check with no mechanism of its own.

**D108. `@rigline/plugin-api`'s root is what a plugin is written against, and nothing else
(2026-09-27, Leo).** 1.x keeps every export of the root (stability.md), so an export is a promise.
The root holds the context and what it hands out, the manifest as an author writes it, and the
anchor and identifier vocabulary. What host and core share so that Node and the webview cannot
disagree — the validators, the capability contracts, the layout and save machinery, the parsers,
`ANCHORS` with this version's hashes — is `@rigline/plugin-api/internal`, a superset of the root,
which stability.md names as not kept. No plugin needs it: core pins plugin-api to its own version,
so only Rigline's packages import it.

### The context

**D18. `ctx` is built per plugin, scoped to its manifest, by a registry of capability modules.**
A capability module carries its declaration schema, its layer expansion, the sentence
`describeUses` prints, its runtime grant, its diagnostics and the checks it contributes to the
panel (D63). The kernel knows none of them by name.
Plugins never import the host; a module singleton would defeat both the scoping and the
attribution.

**D19. Initial capabilities:** `classes` (`cls`), `anchors` (`anchor`), `messages` (`onMessage`),
`mount` (`mount`, `mountAfter`, `mountBefore`, `watch`), `style`, `rewrites` (`rewrite`, `resend`), `tools`
(`onToolUse`), `session` (`onSessionId`), `transcript` (`decorateTranscript`), and `surface`.
`watch` is host-managed re-anchoring on the shared re-render signal (D52), so no plugin polls for an
element; `style` is a host-managed stylesheet removed on teardown; `surface` names the full editor,
the sidebar or the session list.

**D20. Bus-write invariants.** Outbound only. The handler sees a frozen clone with earlier writers'
patches applied. It returns a patch or nothing; the host merges. Every patch key must be declared.
A patch may replace a present field but never add one, which is what makes a renamed field loud. A
value keeps the `typeof` of what it replaces, because the host applies `rename_tab` only when the
title is a string and otherwise drops it without a word. `type` and the envelope are never
reachable. A handler that throws or returns a promise disables its plugin and the app's original
goes. Synchronous. Not replayed. Read taps see the app's original; only the chain sees the
accumulated value. Two writers on one field compose in registry order and are reported, never
refused.

**D21. `resend(type)` replays the app's own last message of a type the plugin rewrites, with a
fresh request id, and general emit is out of scope.** A rewrite only fires when the app sends,
which is not always when a plugin learns something. Replaying the app's own message means a plugin
cannot invent a type, a field value or an envelope. A resend from inside the chain is refused
because it would recurse.

**D51. `tools` reports outcomes as well as calls, and the host owns the correlation.** `ctx.onToolUse`
reports what the assistant *asked for*; a plugin that acts on it is acting on an intention, and an
`EnterWorktree` the user declined or that failed looks exactly like one that worked. The outcome is
on the same bus: the CLI relays a `tool_result` block on a `type: "user"` record, carrying
`tool_use_id`, `content` and `is_error`, and the extension itself reads precisely that three-state
answer — no result yet is pending, `is_error: true` is failure, anything else is success. A declined
permission arrives as `is_error`, which is the case worth having.

So `ctx.onToolResult(handler)` joins the result back to the call it answers and hands over
`{ id, name, input, ok, content }`. Joined, because a `tool_result` alone carries no tool name and
every plugin would otherwise keep its own map; owned by the host for the reason P5 gives, since
getting the correlation wrong is silent — the visible symptom is a tab confidently naming a
worktree the session is not in. It is granted by the same `tools` switch and expands to the same
`io_message`, because it is a second reading of one stream rather than a second dependency.

The map of calls awaiting a result is bounded and drops its oldest entries. A result follows its
call within seconds, the extension keeps the real history, and an unbounded map here would be the
replay buffer's mistake made twice (D3).

**D22. A DOM capability hands out data, never an element, where the host discovered the element.**
Transcript rows are keyed by index upstream and React reuses elements when the list is spliced, so
identity is the host's problem, and keeping it there lets the mechanism change without any plugin
noticing.

*Amended 2026-09-30 and 2026-10-06.* From 2.1.285 rows are keyed by what a message is, not by index
([transcript.md](transcript.md)). That does not make an element safe to hand out: the record
completing a streamed row keys as the streamed row did, so React hands it that row's element, on
every version since. And older versions stay installed.

**D23. Mounts sharing an anchor are ordered by the host in registry order, and every host-placed
node is stamped `data-rigline-mount`.** The naive insert gives the slot to whichever plugin mounted
last, which is invisible to authors and was observed to displace a decoration.

**D52. Re-placement and re-anchoring run on the React commit signal, never on a document-wide
mutation observer.** Every mutation the mount service cares about — an anchor element swapped for a
new one, a foreign child detached by a parent whose whole child list was replaced — is a React
commit, and the pre hook already taps the devtools hook and notifies commit handlers once per frame.
So the commit notice is the signal itself rather than a proxy for it, and it arrives coalesced.

What it replaces was a `MutationObserver` over `document.body` with `subtree: true`, which carried
two costs and one hazard. Its callback took no records argument, so a record was allocated for every
childList change in the document and thrown away unread. It scanned every active mount and ran a
`getElementsByClassName` per watch on every mutation batch, through token streaming, with one mount
per transcript row and a measured session 319 rows deep. And it mutated the DOM from inside its own
callback: a MutationObserver callback is a microtask, so insertions that never stick re-queue it
without the event loop ever getting a turn.

An observer stays as the fallback for a webview where the hook never injected, routed through the
same per-frame coalescing rather than working in its own callback. `requestAnimationFrame` pauses in
a hidden webview, so re-placement defers until the panel is on screen again, which is right —
nothing needs re-placing while nothing is visible, and becoming visible is itself a commit.

**A pass re-checks position, not only presence (amended 2026-09-14).** The first version skipped
every mount whose own node was still connected, which meant an anchor a re-render *moved* rather
than replaced left its mount stranded where the anchor used to be. That is the prototype's
vanishing session-id pill, reproduced here within a day of the note being written: an attachment
chip in the composer reordered the footer row, the model
pill went to the end of it, and all three first-party decorations stayed behind — silently, and
permanently, because nothing ever looked again.

So the pass asks where each mount *belongs* and moves only when the answer has changed. Idempotence
is what makes that affordable and is not optional: `after()` and `insertBefore` remove and re-insert
unconditionally, so a version that repositioned a correctly-placed node would write to the DOM once
per mount per frame — one per transcript row — and drop any text selection inside one.

Drift is counted separately from re-placement, because the two answer different questions and one of
them is a warning. `replaced` is a node put back after removal; `moved` is a node that had drifted.
A `moved` rate that does not settle means the host and the app are fighting over a position, each
undoing the other every frame, which is the one way this change could be worse than the gap it
closes — so it is a number on the panel rather than something to be discovered.

**Re-placement stays, though its count reads zero** (amended 2026-09-21). The host counts
re-placements and the probe reports the count, because the 0.x prototype measured a node in a
React-owned container surviving *zero* removals, and re-placement is not free at 319 mounts. The
count read zero on 2.1.278 over 328 mounts and 144,548 commits ([history-m6.md](history-m6.md)),
which is the absence of the trigger rather than of the need: nothing detached because nothing moved,
and a transcript row React rebuilds takes its anchor with it, so its mount is skipped rather than
counted. So a zero reading does not retire `replaceLost`. A demonstration that the app cannot detach
a mount would, and no counter can be that.

**D54. A decoration does not join a container whose owner measures its children, and the host
stops when it finds itself in a fight.** The composer footer runs a three-stage fit ladder over the
measured widths of its own element children and resets it, through `flushSync`, on any foreign
mutation inside it. The app exempts the one child it moves itself — the model pill — from that
reset; nothing exempts ours. So a decoration anchored to the pill both changes the layout decision
and re-triggers it every time the decision moves the pill, which oscillates at one cycle per frame
whenever the footer is near its threshold. A selection chip is enough to put it there.

Footer decorations therefore anchor to the `spacer`, which renders in both layouts, and reach it
through `mountBefore` so they land at the end of the left cluster rather than beside the send
button. The point is not the position: it is that the width a decoration contributes stops
depending on the stage, so the ladder converges. It converges at stage 2 while a chip is attached,
which is the honest cost of adding width to a full row and is not a defect to tune away.

**The RIG pill mounts after the spacer** (amended 2026-12-04, Leo). It is a control, as the
permission-mode picker and the send button are, not a reading about the session, so it sits with
them: last of the mounts after the spacer, and so first of the app's own controls there, which moves
none of them. The spacer renders at every stage, so the pill's width is as constant after it as
before. That was immediately before the picker until 2.1.340, whose new look renders a cold-cache
reading and a slot for its mic button between the spacer and the picker (amended 2026-12-09). The
pill stays left of them rather than mounting against the picker, which would put it in among the
app's controls, between the mic and the picker.

The general half is the damper. The host takes exactly one kind of corrective action — put this
mount back where it belongs, re-anchor this watch to the element that replaced its own — and
either, repeated on consecutive passes without settling, means the app is undoing it as fast as it
is done. D52 named that condition and made it a number; this stops it. After a bounded run the host
abandons the mount or the watch, tears the node down rather than leaving a ghost, records the plugin
and the anchor in diagnostics, and logs once. Nothing retries: a fight the host cannot win by
repeating is not one it should re-enter, and the panel is worth more than the decoration.

The measurement skips children with `position: absolute`, and a decoration could have hidden in
that exemption instead. Rejected: it buys invisibility to the ladder by giving up layout space, so
the decoration has to overlay the footer rather than sit in it, and a badge meant to be read and
copied is the wrong thing to make an overlay. The exemption is right for a marker, not for this.

**D24. A row's own timestamp is never read.** It is `Date.now()` from when the row object was
built, so every row in a reopened session claims to be from just now. Real times come from the bus
(`get_session_response` and `io_message` records), and an entry with no record is `null`.

**D63. A diagnostic check is contributed, and a plugin's is a closure the host hands nothing.**
`ctx.check(name, run)`, `run` taking no arguments and returning a verdict and a line. It declares
nothing, because a declaration exists to be checked against the identifier tables: a check names no
identifier, so a `uses.checks` key could never produce a gap and would only ever answer yes, and a
key whose validation is a constant is a label rather than a declaration. Nothing needs to be handed
in — a plugin's own bookkeeping is in scope, and so is its own `ctx`, so a check asking whether its
anchor still resolves calls `ctx.anchor()` inside the closure and stays capability-scoped by
construction. It joins `surface` as an undeclared member of `ctx`, under the rule that makes that
safe: **an undeclared member may not widen what a plugin can reach.**

The host's own checks take the other path. The kernel and each capability module contribute through
`CapabilityModule.checks(kernel)` and are handed the `Kernel`, because they are host code and their
checks are readings of state they already own. That asymmetry is the same answer applied twice — what
a contributor is handed follows from where it sits in the trust model — and is not to be unified.

The probe is left as one contributor among several, keeping only what is an experiment rather than a
reading, which is the test of whether the shape is right (D17).

**D64. Checks are pulled on the renderer's cadence, and a check reads rather than computes.** The
host owns the registry and the running; the renderer decides when to ask, which is once a second.
There is no `report()` a contributor must remember to call after every state change, so a verdict
cannot go stale — and a stale `pass` is indistinguishable from a fresh one, which makes it the
failure mode that matters rather than the tidy one. The badge's failing count is always on screen, so
the cadence cannot be narrowed to panel-open; the cost of that lands on the contributor as a rule
with the same standing as "a rewriter is synchronous". A check that wants an expensive answer caches
it where the work already happens.

**A check about state the host corrects judges persistence, not an instant (amended 2026-09-24).**
The host puts a mount back on the frame after React moves it, so a check reading the DOM at a moment
can land between the two, and a red that turns green by itself teaches the reader that red is noise.
Placement fails only once a node has been out of place for a second, on a clock the pass restarts
whenever it finds or puts the node in place; a watch's five seconds of settling is the same answer.
A fight the host cannot win is still reported, by `abandon` (D54).

**D65. A check that throws fails its own line and does not disable its plugin.** The one plugin
callback the host calls without `guard`. `guard` disables because a throw inside the app's message
flow or a React commit means the plugin is broken at its job and has left the host somewhere nobody
can reason about; a throw here means the *diagnostic* is broken. Tearing down a working decoration on
that evidence would inflict the failure the panel is reporting, and the disable would be reported
too — one bug in the least important code a plugin has, rendered as two red lines and no feature,
which inverts P8's "absent beats wrong" by making the working thing the absent one. A malformed
return is treated the same way. Nothing is written to `diagnostics.errors`, which feeds `core`'s own
*no host errors* check and would otherwise count one fault twice under the wrong layer's name.

**D66. The panel groups by contributor: `core` first, then plugins in registry order.** Registry
order because the codebase already has one answer to "in what order" — it is how mounts on a shared
anchor are placed and how rewriters compose — and a second rule is a second thing to hold in your
head. `core` first because a host failure explains a plugin failure: tables that did not load refuse
every plugin downstream, and reading top-down gives cause before effect.

The ordering is fixed rather than derived from the verdicts, and that is the part that is load-bearing.
Sorting failures to the top reorders the panel as verdicts change, which slides a line out from under
a pointer mid-click and rearranges a report while somebody is reading it. `core` is flat, with the
capability in the check's name, because a group per module would be nine headers for one to three
lines each.

**D67. A check that has not had its chance yet says `n/a`, and the host is what knows.** A badge
that goes red at boot and green a second later teaches the reader that red is noise, which costs
more than the second of silence buys — the same argument that makes a switched-off plugin `n/a`
rather than failing. The line splits by who can answer, not by giving every check a timer: whether an
anchor *ever* appeared is the host's question, because it owns the watch and has a clock, so
`watchesFoundVerdict` waits the same five seconds the transcript check waits before it will fail.
A plugin's own check says `n/a` until the host has handed it something and leaves that question
alone — a plugin asking "has my watch ever fired" is asking core's question from a worse position,
and at boot it answers it wrongly.

**D68. `ctx.watch` honours the anchor table's `surfaces`, and a plugin that has nothing to do on a
surface says so in its manifest.** Two mechanisms, one for each half of *does this work here*.

A watch for an anchor this *surface* does not render watches nothing and tears down cleanly, which
is what an optional anchor this *extension* has not got already did (D41): both are the same answer
to the plugin, that there is nothing to mount on. The table has recorded `footerSpacer` as editor
and sidebar only since it was written, and the host was not reading it — so a plugin spanning all
three surfaces reported a decoration missing on the one surface where it was never going to appear.
Only where the table has measured it: `surfaces` absent means *not yet measured*, and reading absence
as exclusion would switch off every watch depending on one of the half of entries that lack it.

That covers a plugin that does *some* of its work on a surface. A plugin that does *none* of it there
declares `surfaces` in its manifest and is skipped as `inactive`, which is not a failure and never
was. session-id had claimed all three while its entire output was a composer-footer badge.

`decorateTranscript` reads its own anchor the same way, and there the reading pays for itself
immediately: the sweep runs on the React commit signal, so a decorator registered on a surface whose
`transcriptRow` cannot render queried for rows once per commit for the life of the window — 27,000
times in the run that found it. A missing React renderer remains a throw, because that is a fault
and this is not.

**D107. A stylesheet may not name, by any selector, a class in this extension's class table that the
plugin did not declare (2026-09-26, Leo).** Refusing is only possible before 1.0: refusing later
would break plugins that load today, while relaxing a refusal breaks nobody (P2). A plugin reaching
the extension's classes through `ctx.style` without declaring them is the one hand-written class
the host can see, and without this it styles nothing the week the hash moves, with nothing said.

What it means:

- **The class table is `moduleClasses`.** Nothing else the harvest learns widens it: 2.1.282 carries
  hashed `@keyframes` names in no class map, and a layer that harvests them later does not change
  what `style()` refuses.
- **Declared** is every class the manifest resolves to on this version: the pairs under
  `uses.classes` and `uses.optional.classes`, and the classes the anchors under `uses.anchors` and
  `uses.optional.anchors` resolve to.
- **A selector on the `class` attribute is refused in every form**, since `[class*="modelPill"]` is
  written to survive the hash changing, which is to say to escape the declaration.
- **An `@import` is refused (amended 2026-09-27).** The sheet it imports is a file the webview has
  no way to read, so its classes cannot be checked, and refusing the rule is the only check there
  is.
- **The check runs in the `style()` call**, because nothing earlier sees the CSS: time-marks builds
  its selector from `ctx.anchor()` at runtime. It is a violation, so it disables the plugin even
  where the plugin catches it (D15). It fires on the path that runs, so `check` cannot predict it.

This is the intent, and the scanner implements it: a form the scanner misses is a bug, and fixing
it is a 1.x change ([stability.md](stability.md)).

Two things pass, each with a cost recorded so it is not re-derived:

- **A declared anchor's bare class.** Refusing it would refuse time-marks, which scopes its one rule
  to `transcriptRow`'s class. So the authoring guide's rule against scoping a stylesheet to an
  anchor's bare class can never be enforced for stylesheets within 1.x; `ctx.selector` is its only
  remedy. A resolved selector with a `within` also carries its ancestor's class, which this
  definition of declared does not cover, so a `ctx.selector` result passed to `style()` would be
  refused until declared is widened to every class in `anchorSelectors[name]`, which loosens the
  rule and can land in any 1.x.
- **A hash-shaped class this version has not got.** It is how a class hand-written against an older
  extension looks, and it styles nothing. Absent beats wrong (P8): styling nothing is a milder failure
  than disabling the plugin over it. A known module hash with an unknown local is a narrow enough
  test to note without false positives, and `install` notes it where a plugin ships it (below).

Not a boundary. A plugin can append a `<style>` of its own, render one in JSX, or put a
hand-written class on its own markup, and the check sees none of them. It makes the sanctioned path
honest and guarantees nothing, so it is not in [plugin-policy.md](plugin-policy.md)'s list of what
the host makes impossible.

Rejected: an install-time scan of the shipped source as the check, since it would see a template
literal where time-marks builds its selector. It is a note instead (2026-09-27): `install` names a
class of the extension's spelled out in any script or stylesheet a plugin ships, whether this
version has it or only its module, in the `--verbose` log beside `capabilityUseNotes`. It sees what
the runtime check never does — a `className`, a `<style>` of the plugin's own, an `@import`ed sheet
— and refuses nothing.

**D109. What a plugin written for a later 1.x asks of this one is loud (2026-09-27, Leo).** 1.0.0 is
the oldest host that will ever load a plugin written against a later 1.x, so whatever it does not
understand has to be loud now: deciding any of it later would break a plugin this release loads.

- **A member this release lacks.** `ctx` and `ctx.optional` are handed over behind a Proxy. Reading
  a string key they lack disables the plugin by name and throws a `CapabilityViolation`, wherever
  it happens: `setup`, a handler, the plugin's own timer. `then`, `toJSON` and symbols read as
  absent, so awaiting `ctx` or serialising it is harmless. Feature detection is `"name" in ctx`,
  which answers truthfully; reading a member to test for it switches the plugin off where it is
  missing.
- **A new ability is a new member.** Every member ignores an argument it does not take, so a new
  argument or option would be dropped by an older release without a word — P8's worst case. So a
  member only ever accepts more values for an argument it already takes. A prop a minor adds to a
  `/ui` component is ignored by an older panel, so such props stay cosmetic, and `Pill` forwards
  only `aria-*`, so what reaches its element is what its type admits.
- **`setup` is synchronous.** A thenable from `setup` disables the plugin. Awaited, it would lose
  its teardown, leave its rejection unhandled, and miss the replay for every tap registered after
  its first `await`. Allowing it later is free; refusing it later could not be done within 1.x.

Rejected: refusing surplus arguments. It would have to ship now or never, and it trips on
`names.map(ctx.anchor)`.

### Host patches

**D25. A plugin may declare byte substitutions in `extension.js`, applied by the installer.** The
bundle is rebuilt from `extension.js.orig` on every install, so applying is idempotent and
disabling a plugin removes its patch. `find` must match exactly once (more than once is drift too).
`replace` must keep the byte length so no offset moves. Overlapping patches refuse both plugins,
naming each other. `required` refuses the plugin when the patch cannot apply; optional loads
without. The file is written only when the bytes change, because a change needs a window reload
that ends every session in the window.

**D26. A plugin's declared host patch applies because the plugin is enabled.** Installing a plugin
is the act that says yes, and nothing after it asks again — the same bargain VS Code strikes with an
extension. The install names the plugins whose patches it applied; the author's `why` lives in
`doctor` rather than being repeated per version in a log nobody reads (D55).

The safety net is a backup, not a question put to the user. `extension.js.orig` is written before
the first patch lands, every install rebuilds the host bundle from it, disabling a plugin removes
its patch, and `restore` needs neither VS Code nor a working extension. That asks nobody to have
predicted a problem, which is the one thing a prompt cannot do.

**D86. A host backup belongs to its live bundle when the two are the same size, and no hash replaces
that (2026-09-21).** Size is exact because a declared substitution never resizes the file (D25), and
its blind spot is narrow. Every extension version has its own directory holding its own backup, so
`extension.js.orig` goes stale beside its own `extension.js` only when a same-version rebuild lands
at an identical byte size in a directory the installer did not wipe. The cost of that is one
`rigline restore`.

A hash costs more than the fault. Hashing the pristine bundle records bytes nothing ever mutates, so
it detects nothing. Hashing the bytes the injector wrote does detect it, and is destructive while
`hostBackupIsCurrent` answers two questions for its one caller in `inject.ts`: which bytes to rebuild
from, and whether to overwrite the backup. Bytes it does not recognise become the new pristine
baseline, so a foreign patch that preserves the size would be baked into the backup. Recomputing
`applyPatches(backup, declared)` against the live file fails the same way. Doing it honestly means
splitting that answer and adding a third file to the extension directory for `restore`, `doctor`
and `status` to know about. `registry.js`, where D75 keeps its stamp, would not do, because `restore`
removes the payload directory and `codegen` and `diff` read directories that have none. That is a
redesign of what the injector does with unrecognised bytes, not a swapped comparison.

The check guards the harvest and the install's rebuild. `restore` reverts from any backup there is
and never asks.

### Update flow

**D27. The update flow never blocks on a plugin's problem.** It reports the plugin by name, injects
around it, and the post hook refuses it at load. An update has already removed the loader, so
blocking to report one plugin would cost every working plugin and the probe badge that names the
broken one. What blocks: the class harvest falling under its floor, or a failure in Rigline's own
build or typecheck. The exit code is non-zero whenever a human is needed, including from `check`
and `watch`. Narrowed by D104: a harvest under its floor blocks its own version, not the run.
Amended by D153: what only a release can fix is listed apart, and does not make the exit non-zero.

**D28. "Regressed" is named answers, not a percentage.** Does every declared identifier still exist,
and does the repo still typecheck against the regenerated types. Roughly 6% of class names go
missing over 58 releases, nearly all of them names nothing depends on, so a retention threshold
measures the wrong thing. Both questions are asked of the installed bundle alone, never
differentially, because the flow advances its own baseline and a differential gate would pass on
the second run having been satisfied by its own side effect. The one threshold, the harvest floor,
is a smoke alarm for our own regex and not a judgement about the extension.

**D29. The baseline for "what changed" is the committed `generated.ts` for this repo, and
`~/.rigline/baseline.json` on a user's machine.** The old extension directory is gone by the time
anything notices an update, and "what moved since the version my plugins were compiled against" is
the more useful question anyway.

**D30. The update flow writes its artefacts and tells you to commit them; it never commits.** From
`watch` it runs unattended, and the diff is the most useful thing an update produces.

**D55. The flow is spelled `install`; `update` means plugins (2026-09-15, Leo).** The flow keeps its
name in the code and loses it on the command line. `install` is the one write command *about the
injection* — inject the loader everywhere, say what moved since the baseline, record the new one —
`check` is its read-only half, and `watch` loops `install`. `update` is reserved for the sense every
package manager already gives it: update the things I installed. `npm update`, `pnpm update` and
`cargo update` all read that way, and this extension's users also type `claude update`.

**"The one write command" has a carve-out, and it always did** (amended 2026-09-21). `add`,
`remove`, `disable` and `enable` all re-inject, and `update` re-injects when a plugin moved. That is
not a drift from this decision but the rest of it: those commands change the plugin *set*, the
registry is baked at install time (D14), and leaving the payload stale behind them would mean a
person who added or switched off a plugin has to know about a second command before anything
happens (D56). What `install` remains the only write command about is the *injection itself* —
nothing else patches a bundle it was not asked to. Stated here because the unqualified sentence was
copied into CLAUDE.md twice and read as a rule the code was breaking.

**A command never explains what it used to do.** Output that recounts its own past is output nobody
has trimmed. `update` falls through to the usage rather than to an error narrating a retirement, and
the host patch's `why` stays out of the install log — a paragraph of an author's rationale, repeated
per installed version, where the plugin's name is the whole of what a reader needs. `doctor` carries
the full text, for the one case that wants it.

**D43. The declaration check runs in Node at install, per extension directory, and names what it
refused.** The same `capabilityViolation` the kernel asks at load is asked of every enabled plugin
against the tables harvested from the directory being patched, and the outcome is reported per
version: refused on 2.1.268 naming the identifier that is gone, installed on 2.1.270. The webview
keeps its own check, because a baked registry can outlive its tables; this one exists so a person
learns from the install rather than from a console line after a reload. It refuses a plugin for one
directory and never blocks the install (D27). Its output is also the maintainer's bug report — an
identifier name instead of "it stopped working".

**D44. The anchor table is the repair path, and `~/.rigline/anchors.json` overrides it.** When a
curated pair retires, one edit to one table repairs every plugin that used the name, and nothing
else in the system can repair a plugin whose author has not touched it. That makes the shipped
table's publish cadence a real cost, because the extension updates weekly and npm does not. So the
table is overridable and extensible from `~/.rigline/anchors.json`: a two-line pair posted in an
issue thread reaches every user the day it is found, with no publish and no round of maintainer
releases. An override is reported at install by name, so it is never invisible. The same reasoning
makes raw `cls()` worth counting — those are the dependencies an anchor-table fix cannot reach, and
the install says how many a plugin has.

**An override carries a refinement, not only a pair (amended 2026-09-14).** "A two-line pair" was
written when the only way a name stopped resolving was the class retiring. There are now two, and
the second — a singleton whose class the version applies in more than one place (D7) — cannot be
repaired by a pair, because the class is right there and it is the *identity* that has gone. So an
override may supply `refine` and `within` as well as `module` and `local`, and `knownSites` too:
that is the other of exactly the two discharges D7 allows for an ambiguous singleton, and leaving
it out would send half of those repairs back to a release for no reason anybody could defend.

**An entry is a partial spec over the shipped one, and carries a `why`.** The file is
`{ "anchors": { "<name>": { … } } }`. An entry for a curated name merges field by field over the
table's, so a repair states what moved and nothing else, and `null` takes a field back out — which
is how a refinement that has stopped refining, or a `within` the markup no longer nests, is undone
rather than replaced. An entry for a name the table has not got adds one, and must carry what a
spec requires. `why` is required on every entry for the reason `knownSites.why` and a host patch's
`why` are: this is the thing that gets pasted into an issue thread and copied by strangers, and the
next person to read it — usually its author, weeks later — needs to know what it repaired.

**A malformed override never blocks, and never silently wins.** The file is user state, so it is
neither of the two things allowed to cost every plugin its injection (D27): a file that will not
parse is reported and ignored, a single bad entry is reported and dropped while the rest apply.
Against that, every entry that does apply is named in the install report, with what this version
makes of it — whether it repairs a name this version would not otherwise resolve, adds one, changes
what a resolving one matches, or changes nothing because the shipped table already resolves it the
same way (amended 2026-09-29: a `refine` alone was reported as changing nothing). An override that
*stops* a name
resolving is an attention line: a local file breaking an anchor that was working is silent
otherwise, and the plugin refused for it would be blamed on the extension.

**`rigline codegen` reads the shipped table only.** Its verdict is about this repository's table —
D7 has it exit non-zero on an ambiguous singleton because a maintainer is standing there and the
repair is a refinement they can write today. A local override would let that maintainer's own
machine go green over a table that is still wrong, and would put local state into the comments of a
committed file. `install` and `check` read the merged table, because they are about the machine in
front of them — with one carve-out that is the same rule again: the `generated.ts` `install`
rewrites is rendered from the shipped table, because that file is committed and read by every other
checkout, and one machine's repair belongs in none of them.

**The installed table is the authority on which anchor names exist, so the manifest's shape check
stops asking `ANCHORS`.** A table that can be extended locally means plugin-api's compiled-in names
are no longer the full set, and a shape check that says otherwise refuses a manifest this install
can honour, and refuses it wholesale rather than naming the anchor (D12). An
anchor name the installed table has not got is reported by the declaration check instead (D43),
which refuses that one plugin and names the anchor. The JSON schema keeps its enum of curated
names: a typo is made while authoring, which is where the schema is read and where the curated set
is the right answer.

**D45. A retired identifier is reported with its likely successor, and never remapped.** A rename
usually shows in the diff as one local name gone from a module and one new name arrived in the same
module; naming that pairing hands the maintainer and the curator an answer instead of a question,
for the cost of a line in `formatDiff`. Applying it automatically is exactly the subtly-wrong
outcome P8 refuses: a class that resolves to the wrong element renders as misplaced markup no plugin
can be blamed for, and absent beats wrong.

### Distribution and state

**D31. Distribution is `@rigline/core` plus the `rigline` CLI now, with a companion VS Code extension
as a later phase; core is designed so either can be its consumer.** Confirmed by Leo 2026-09-13.

**D69. The engine cannot update the engine, so `rigline` is a retrieval layer above `@rigline/core`
and belongs in no project's dependencies (2026-09-21).** A process cannot replace the package it is
running out of — that is the whole of the npm self-update failure record — so whatever performs an
update sits above the thing being updated. `update` therefore cannot live in core, and the package
that holds it is the one that installs the engine.

So `rigline` owns bytes and nothing else: `update`, the remote half of `add` (D70), installing the
engine (D73), and forwarding every other verb verbatim. It writes no user state beyond the engine
directory and its own staging directory, reads no `config.json`, and opens no plugin manifest. It
holds **no verb list**, which is what lets core add a command without a wrapper release; the price
is that a typo reaches the engine and triggers a first-run install, and that is the right answer
rather than a tolerated one, because the alternative goes stale in the direction that matters —
refusing a verb that exists. The engine prints the usage for everything, its own refusals included,
so the `rigline` surface is documented in one place.

**`--version` is the one thing the wrapper answers itself**, printing its own version and the
installed engine's, or naming the absence before a first run, and installing nothing. The line is
not taste: a version is a question about what is on this machine, which the wrapper can answer from
the manifest it already reads to find the bin, while a usage is a question about what the tool can
do, which only the engine knows — and a version query is what somebody runs when something is
already wrong, so making it reach the network first is the opposite of a diagnostic.

It declares no dependency on any Rigline package, and appears in no project's dependencies — not
this repository's root, not an author's workspace, not the scaffold. A project that can declare
dependencies does not need a delivery mechanism: it declares `@rigline/core` and spells the bin
`rigline-engine`. Taking `rigline` as a devDependency is the payload mistake one layer down,
treating the shell as the substance. The price is duplication — `UserError` and the `$RIGLINE_HOME`
rule are two files rather than one, each with a test holding the copies together — and it is
cheaper than the dependency that would undo the split.

**Amended by D106:** the wrapper owns installing the engine and nothing else. Its `update` moves the
engine and hands the rest to the engine's own `update`, and `add` is forwarded whole.

**D70. The wrapper vets the container; the engine vets the content (2026-09-21).** There is exactly
one `add`, in the engine, and it takes a path. The wrapper's remote handling is a prefix that turns
a spec into one: resolve, fetch, check integrity, apply the release-age gate, read the archive
through a reader that refuses (D57), unpack into a staging directory, hand over the path and a
source record. `add ./dir` skips the prefix entirely and is forwarded.

A wrapper that validated would hold an opinion about what a valid plugin is, and pinned to a
different `@rigline/plugin-api` than the engine it could refuse a plugin the engine would have run —
an updater vetoing working software, with no way to argue. So manifest shape, the entry file
existing, capability declarations, anchor existence, the installed directory's name, `describeUses`
and the collision check are all the engine's, which already reports a plugin it refuses by name
without blocking the install (D27, D43).

It is also what keeps an author's loop working with no wrapper anywhere: `add <path>` is an engine
command, reachable from a workspace that depends only on `@rigline/core`.

**Amended by D106:** the engine vets the container too. The split of judgement above stands; the
remote half moved into the engine because the wrapper is the one that goes stale.

**D73. The engine installs into `<RIGLINE_HOME>/engine` through npm, never globally, and is the only
engine on the machine (2026-09-21).** `npm install --prefix <RIGLINE_HOME>/engine --save-exact
--ignore-scripts @rigline/core@<version>`, into a directory the user unconditionally owns. No
`EACCES`, because it is their own home; no bin collision, because core's bin lands in that prefix
rather than the global one; no PATH dependency and no package-manager detection, because the wrapper
knows where it put it; and rollback is the same command with the previous version. Recovery is `rm
-rf` on that directory and any command.

**The wrapper carries no bundled copy**, so there is no precedence rule, no semver ordering and no
way for the engine you ran to differ from the one you installed. It compares the installed version
against the resolved one for equality, which is what "install only when it moved" means and is not
the ordering D58 refuses.

**Do not reach for a launcher, a versions directory, background update checks, release channels or
staged upgrades.** Claude Code does all of those, on this machine, and is the nearest neighbour a
reader will find — but that machinery exists because a session is open for hours and an update lands
underneath it. `rigline` exits in seconds, having been asked to run.

Mechanics that are not optional, each confirmed by running it on Windows under the npm that ships
with Node 26. `--save-exact`, or npm writes a caret range into that manifest and a bare `npm install`
there becomes a second mechanism deciding what is installed — what D58 refuses for a plugin source,
and narrower than it looks on a prerelease (D50). `--ignore-scripts`, which is the workspace's own
`allowBuilds: {}` posture and the carve-out D47 needs. npm found beside the running Node, never on
PATH, because under corepack, volta or fnm the shim on PATH is not necessarily the npm beside this
Node — and refused by name, with the command to run, when it is not there. `process.execPath` with
an argv array and no shell, never a `.cmd` shim, which is what makes a prefix containing spaces safe
and what avoids the `EINVAL` Windows has thrown since the 2024 CVE fix. And the entry read from
`bin["rigline-engine"]` in the installed manifest, never hard-coded.

**Majors move together.** The wrapper installs within its own major and refuses an installed engine
outside it, saying so and naming `npm i -g rigline@latest`. On a fresh machine that is one command,
and it is the only case where a first run cannot complete.

The costs, stated: npm must be beside the running Node; the first run needs the registry, seconds
after the user ran `npm i -g rigline`; and a user cannot override the engine with `npm i -g
@rigline/core`, which is the price of never colliding.

**Amended by D143:** an installed engine of an older major is no engine, and the wrapper installs
over it as on a first run.

**D32. User state lives under `~/.rigline`**: config, installed plugins, anchor-table overrides
(D44), the harvest baseline, and — since 2026-09-21 — `engine/`, the npm prefix the wrapper installs
`@rigline/core` into (D73). A clone of this repo is for developing Rigline, not for using it. The
engine directory is named here because the recovery instruction is `rm -rf` on it, and a person
about to run that should be able to find out what else is in the neighbourhood first.

**D33. Plugins are distributed as npm packages carrying `rigline.json` and a built entry, or as a
local directory for development.** A git-repo source was weighed and deferred rather than
overlooked, and why it lost is worth keeping so it is not retried: a repo holds source, so
installing from one means either running an author's build on a user's machine or requiring a
committed `dist/`. The cadence argument that favoured git belongs to the anchor table instead, which
is the repair path needing no author at all (D44); plugin republishing is the slower tier on
purpose. A source is recorded by kind from the first entry (D49), so git arrives later as an adapter
rather than a migration.

**D46. Our packages publish from CI, and the plugin template ships the same workflow.** GitHub
Actions authenticates to npm over OIDC, so no npm credential sits in the repository, and `npm stage
publish` puts a version in a queue that nobody can install until the owner approves it with `npm
stage approve <id>` — which does require 2FA. That is ordinary release hygiene and nothing more:
an approved stage says the owner meant to ship, never that the code is safe, and no part of Rigline
reads a publishing arrangement as evidence about a plugin. The template carries the workflow so an
author gets the good path by generating a repository rather than by reading a guide, and a plugin
published any other way installs identically (P6).

The one control that matters is the credential inventory: there is no org-wide or package-wide
switch that requires staging, so the gate holds exactly as long as every credential able to publish
is stage-limited. Both kinds support it — `Read and write (stage only)` on a granular token,
stage-only permissions on a trusted publisher — and one forgotten full-rights token silently voids
it.

Floors: npm CLI 11.15.0 and Node 22.14 — the Node one sits above the workspace floor (D59) and
below the 26 that CI and a release run on, so it binds nobody here — and pnpm 12.3.4, which is
where `pnpm stage publish` was checked end to end. `pnpm stage publish -r` stages every publishable
package whose version is not yet on the registry, in dependency order, so our four — `rigline`,
`@rigline/core`, `@rigline/plugin-api` and `create-rigline-plugin` — go up as one CI step; `pnpm
stage approve` then takes the whole batch under a single OTP, skipping any package whose workspace
dependency did not make it rather than publishing against a dependency the registry never got. A
single-package plugin repo needs no flag.

**That skip stopped covering `rigline` on 2026-09-21**, and the runbook carries the check it no
longer performs. The protection is a property of the dependency graph: pnpm can only decline to
publish a package whose workspace dependency was left behind. `rigline` now declares none (D69), so
a staged release where `@rigline/core` failed to go up leaves a wrapper that installs an engine
version the registry has not got — on the one package where the failure is invisible until a user
runs it. [releasing.md](releasing.md) asks for the pair by hand.

**pnpm completes the exchange itself**, verified against a stand-in registry rather than inferred:
it reads `ACTIONS_ID_TOKEN_REQUEST_URL`, asks GitHub for a token with `audience=npm:<registry
host>`, `POST`s it to `/-/npm/v1/oidc/token/exchange/package/<name>`, and staged with what comes
back. Two consequences. The exchange is **per package**, so a trusted publisher is configured per
package — four entries naming the same workflow file, which is the same friction D50 names for a
second plugin. And `workspace:*` is replaced with the exact version in the staged manifest, so the
four are internally consistent or none of them are.

Provenance is opt-in: pnpm asks a second time with `audience=sigstore` only under `--provenance`,
and npm binds the attestation to the package's `repository` field, so a package without one cannot
carry provenance at all.

Three steps cannot be automated and are Leo's: the GitHub repository, whose org, name and workflow
filename every trusted publisher entry names; the npm organisation; and a bootstrap publish of each
package, since a brand-new package can be neither staged nor trusted-published. A bootstrap publish
is also the first thing anybody sees of these packages, so the README, LICENSE and `repository`
field land before it, not after.

**The bootstrap publish supplies an OTP rather than creating a token.** npm demands proof of
presence to publish and a login session is not it, which leaves two options: `--otp`, or a granular
token with *bypass 2FA*. The OTP wins on the credential-inventory argument above — it creates
nothing, so there is nothing to revoke and nothing to forget. The token would also be worse than
that argument's general case: a granular token can only name packages that already exist, so
bootstrapping the two unscoped names through one would mean write on **all packages**, which is
exactly the credential that voids the gate.

**D47. A plugin is distributed built, so `rigline add` never runs a package manager.** The
distributed form is one browser ES module plus a manifest (P6) and the webview cannot resolve a bare
specifier, so a published plugin has nothing left to resolve: `add` fetches the tarball, checks it
against the registry's integrity hash, extracts it, and validates the manifest as data (D12). No
`node_modules`, no dependency resolution, no lifecycle script — the surface is declined rather than
defended, which is stronger than passing `--ignore-scripts`. A plugin that cannot be installed this
way is a plugin we do not install.

**The engine is the carve-out** (amended 2026-09-21). `@rigline/core` is an ordinary npm package with
an ordinary dependency graph, and installing it is exactly what npm is for, so the wrapper shells out
to npm for that one job and for nothing else (D73). The headline still holds unqualified — it is
about `rigline add`, and no plugin install has ever run a package manager. The engine install passes
`--ignore-scripts`, which is the weaker guarantee this decision prefers not to rely on, and relies on
it only where the alternative is writing a package manager.

**D48. A published version must reach a minimum age before `add` or `update` will take it: 1440
minutes by default, `--now` to override.** The number matches pnpm's `minimumReleaseAge` default and
rests on the same evidence — a compromised publish is generally caught within a day, and a day of
latency costs a plugin user nothing they can perceive. The delay is affordable here for a specific
reason: the urgent repair does not route through it. When an extension update retires a curated
anchor, the fix is a two-line pair in `~/.rigline/anchors.json` (D44), which reaches a user the hour
it is written with no publish at all. What the delay does hold back is a fix to a plugin's own logic
or its raw `cls()` use, so a withheld version is reported rather than hidden (P8): `update` names the
version, its age, and the flag that takes it early.

**D49. A source is recorded by kind and pinned identity, and `update` reads it.**
`~/.rigline/config.json` holds `{kind: "npm", name, version, integrity}` per plugin that `add`
brought in. The kind discriminator is present from the first entry so the git source deferred in D33
arrives as an adapter. The integrity hash says the bytes are the ones the registry served, which is
hygiene rather than a judgement about the plugin.

`update` fetches a newer version and installs it, and never stops to ask about what that version
declares: a user who installed a plugin should not be re-asked because its author shipped a feature,
and a fetch that halts on a widened declaration is the failure that makes people stop fetching.

A plugin the user placed in `~/.rigline/plugins/` by hand has no source record at all. It loads on
the next inject with everything it declares, and `update` cannot move it, which is the honest cost of
dropping a directory in: the user owns the version because the user owns the provenance. `list`
reports that rather than leaving it to be inferred from silence.

**The engine writes the record it is handed, and skips a kind it cannot read** (amended
2026-09-21). `add` takes an optional source alongside the path, which is how the wrapper's remote
half reports what it fetched without writing `config.json` itself (D70, D74). An `add` handed a kind
this engine does not know refuses that one plugin and names the kind; `readConfig` **skips** an
unrecognised entry with a line and carries on, where it used to throw. The wrapper is routinely
newer than the engine — that is what an acquisition layer is for — so the first wrapper to write a
new kind must not break `list` on every engine that predates it.

**Amended by D106:** the premise reversed, since the companion keeps the engine current and nothing
updates the wrapper. The engine writes every record itself, so nothing hands one in. The skip stays:
an engine rolled back must still read what a newer one wrote.

**D74. A plugin spec names its source; the manifest's `name` remains the identity; the engine owns
`config.json` (2026-09-21).** `add` accepts a path, `npm:<name>[@<version|tag>]` and, when the
deferred git work lands, a URL with an optional `#ref`. A bare name still means npm, as it always
did, so nothing breaks and no surface is removed; the `npm:` spelling is the explicit form the other
schemes need to sit beside. What a spec never decides is what the plugin is called: the manifest's
`name` is the runtime identity and the installed directory's name, so two specs for one plugin are
one plugin, and D56's collision rule has one thing to compare.

**All of `config.json` is the engine's, sources included** — one writer, and the wrapper is not it.
That is what makes `rigline-engine list --json` load-bearing rather than a convenience: `update`
needs to know what it may move, and the wrapper asks instead of reading, because a second reader of
that file is a second opinion about what is installed.

**Amended by D106:** `update` is the engine's, which reads its own listing, so `list --json` is a
person's again and nothing of Rigline's parses it. **Amended by D110:** its shape is fixed for 1.x,
and is no longer the listing itself.

**D56. A plugin name is unique across discovery roots, first root wins, and `add` refuses to make a
collision it cannot undo.** Discovery flattens its roots into one ordered list, so two directories
of the same name baked two registry entries, copied over each other into the payload, and loaded the
plugin twice — two setups, two mounts, two taps, and one name to blame them on. `add` is what made
that reachable, so the rule lands with it: discovery keeps the first of a name and reports the one it
shadowed, and `add` refuses a name already discovered outside `~/.rigline/plugins/` rather than
shadowing a plugin it does not own. Adding over a name already in `~/.rigline/plugins/` replaces it,
which is what re-adding a plugin you are working on means.

First root wins rather than last because the root order is also load order, and it is stated by the
caller: reading it one way for ordering and the other way for precedence would make the same list
mean two things. The shadowed directory is named rather than silently dropped, since a plugin
missing from the panel with nothing said about it is the failure P8 exists to refuse.

**`add`, `remove`, `disable` and `enable` re-inject.** D55 keeps `install` the one write command
about the *injection*; these are about the plugin set, and leaving the payload stale behind them
would mean a user who added or switched off a plugin has to know about a second command before
anything appears. `dev` already drives the installer for the same reason. The reload is still the
user's — nothing can avoid that — so the report ends where `install`'s does.

**A bundled name may be taken, and that is the one collision that is allowed** (amended
2026-09-21). The rule above refuses a name already discovered in a root `add` does not own, which is
right for this checkout's `plugins/` and wrong for core's `dist/bundled/plugins`: overriding a
bundled plugin is the point, because `~/.rigline/plugins` outranks the bundled set and that is what
repairs a broken first-party plugin without waiting for a release (D71). So `add` takes the name,
reports that the bundled copy is now shadowed, and discovery records the same fact on the winner
rather than logging it per collision. `remove` reads the same root and refuses, naming `disable`,
since there is nothing of the user's to delete and an engine update would put it back.

**`dev` adds each build, then drives the installer** (amended 2026-09-28, Leo). Outside this
checkout the discovery roots are the home and the bundled set, so building in place and injecting
re-injected the copy an earlier `add` made. A directory whose parent is a discovery root still loads
from where it is; any other is added after each build, under the injection lock with the install
that follows, so stopping `dev` leaves the latest build installed — which is also what the
companion re-injects at the next window start.

**D57. A tarball is read by a reader that refuses, not by an extractor that reproduces.** Node has
no tar, so this was a fork: depend on `tar`, which is general, battle-tested and streaming, or write
the reader. The reader, for the reason D47 gives about package managers — what we want from
extraction is not fidelity but refusal. A published tarball is flat ustar under one leading
directory, and everything Rigline needs is a list of `if` and `throw`: regular files only, no
absolute path, no `..` in any segment, no drive letter anywhere, no symlink, hardlink, device or
anything else with a type byte, a cap on entry size and on entry count, and exactly one root
directory — stripped, whatever it is called, because `npm pack` writes `package/` while `@types/*`
write `node/`, and a reader insisting on the first refuses a package the registry serves. That last
rule was written the other way and corrected by the first live fetch, which is the argument for
running one. A general extractor's job is
to put back what somebody put in; ours is to take a small flat set of files and decline the rest,
and the refusals are the part worth owning and testing. It also keeps `@rigline/core` at zero
third-party runtime dependencies, which for a package that rewrites an editor's own bundle is worth
something on its own — though that is the second reason, not the first, and if the reader ever
starts growing features to accommodate a real archive, that is the signal it was the wrong call.

**D58. A source pins an exact version and records the tag it was following; there are no ranges.**
`~/.rigline/config.json` already holds one version per plugin (D49), so a range would be a second
mechanism for deciding what is installed, disagreeing with the first the moment they differ. `add
<name>` resolves a dist-tag, `latest` unless another is named, and records both the version it took
and the tag it followed; `add <name>@<version>` records the version and no tag, which is a person
pinning and is respected — `update` reports it and moves nothing.

So "newer" means "the tag resolves somewhere you are not", never a comparison of version numbers,
and no semver ordering is computed anywhere. Following a tag backwards is therefore possible, and is
the right answer — a maintainer who moves `latest` back has un-recommended what it pointed at — so
`update` says which version it is moving from and to rather than assuming the number went up.

**A version too young is refused, never walked back from.** The obvious alternative — take the
newest version old enough, ordering by the packument's `time` map — was considered and rejected:
publish order is not tag order, so a patch published to an old line after the tag moved would be
installed as though the maintainer were recommending it, and installing a version nobody pointed at
is a wrong answer arrived at quietly. So the age gate is a gate. `add` refuses and names the
version, its age and `--now`; `update` leaves the plugin where it is and says the same thing, which
is what D48 means by a withheld version being reported rather than hidden. Only the resolved
version's own publish time is ever read.

**D50. The plugin template is a pnpm workspace holding many plugins; one plugin is that workspace
with one member.** The multi-plugin shape is a superset — it scaffolds correctly for one plugin,
whereas a single-plugin template cannot grow into a workspace without a restructure, and adding a
second plugin should be a directory copy. It also costs us close to nothing to write, being the
shape of this repo. `pnpm stage publish -r` stages only packages whose version is not yet on the
registry, so bumping one plugin releases one plugin and no changeset tooling is needed. The
harvested `generated.ts` is produced once at the workspace root by `rigline-engine codegen --out`
and imported by every plugin in the repo, since they all compile against the same installed
extension (D40, P7). A scaffolded workspace declares `@rigline/core` and spells the bin, never
`rigline`, which is a delivery mechanism and not a dependency (D69). pnpm is the template's package manager for what its defaults do rather than for
consistency with us: `minimumReleaseAge` defends the author's own machine and CI on exactly the
reasoning D48 applies to that author's users, and `allowBuilds` turns a dependency's build script
into an explicit grant. The cost of the shape is per-package npm setup — a trusted publisher is
configured per package, so each plugin needs its own entry naming the same workflow file, and its
own bootstrap publish (D46). That is friction on a second plugin, never on a second release.

**The template's dependency ranges are derived from the scaffolder's own version, never written by
hand.** A caret range excludes prereleases unless it names one with the same major, minor and patch,
so a template pinning `^1.0.0` produces a workspace that cannot install anything while the only
published versions are `1.0.0-alpha.*` — `ERR_PNPM_NO_MATCHING_VERSION`, on the first command the
guide tells an author to run. `create-rigline-plugin` therefore substitutes `^` plus its own
version, which is right while we are on alphas, is still right at 1.0.0, and never needs anybody to
remember to bump it. The first published scaffold had the hand-written range and was broken by it,
which is the argument for running the published artifact rather than the one in the tree.

**The scaffold ships CI as well as the release workflow, and the publishable metadata a scaffold
can know** (amended 2026-09-20). D59's argument, one level out: with only a release workflow, the
first thing that runs an author's tests is a release, and a contributor's pull request is checked
by nothing at all. `ci.yml` runs typecheck, build and test on the same three Node rungs, so the
`engines` floor a scaffolded workspace declares is one its own CI stands on — and a scaffold that
is cut back to a single rung should drop that claim to match.

**One dependency is hand-written, and has to be: rolldown** (amended 2026-09-21). `build` is a
convenience over rolldown (D13), and rolldown stopped being a published dependency when it became a
lazy import — undeclared and static, it threw before the command had read its own arguments, and it
put 20 MB of native binding in every published tarball. A scaffolded workspace had been getting it
transitively, so it declares its own now. The lazy import is also what makes `build` work after the
split: the engine resolves rolldown from the plugin's directory, which walks up to its workspace's
own `node_modules`, and only then from wherever the engine sits. A build happens in a workspace,
but `rigline build` and `rigline dev` reach one from the engine in `<RIGLINE_HOME>/engine`, which
has no rolldown, so resolving from the engine alone refused them with advice that could not help
(amended 2026-09-29, W38). `__RIGLINE_RANGE__` cannot supply it: that
substitution is the scaffolder's own version, and this is the bundler's. It ships in the same
release that removed it from what a user installs, because a phase between the two is a published version where
`pnpm build` fails on the first command the guide tells an author to run — which is the failure this
decision already records happening once.

**A scaffolded workspace exempts the two Rigline versions it was scaffolded with from the
release-age gate, by version** (amended 2026-09-21). A workspace scaffolded on release day could
not install the release that produced it: `pnpm install`, the first command the README gives,
refused `@rigline/core` and `@rigline/plugin-api` with `ERR_PNPM_NO_MATURE_MATCHING_VERSION`.

The gate is not a refusal in general — pnpm resolves to the newest version in range that is old
enough, so `vitest: ^5.0.0` installs on the day 5.0.1 ships by taking 5.0.0. What decides it is
whether the range's floor is itself the newest published version, because `^X` means `>=X` and a
floor with nothing beneath it admits one candidate. A derived range always has that shape, which is
why this bites on every release day and not only during the alpha line: when `1.1.0` ships, `^1.1.0`
admits `1.1.0` alone. A hand-written range only has it when somebody bumps a floor to a same-day
release — so the invariant to keep is *no dependency floor is the newest published version*, and the
template's hand-written floors satisfy it today by having been written earlier, which is luck rather
than a mechanism.

The exclusion is written as `name@version`, substituted with the scaffolder's own version, because
that is the exact extent of what justifies it. The author reached this workspace by running
`create-rigline-plugin@X` through `npm create`, which is that same release executing on their
machine with no gate at all, so holding its library half back for a day protects nobody. That
argument is about release X. It does not reach a `pnpm update` six months later pulling an
`@rigline/core` published ten minutes ago, where nothing has been spent and the gate should hold; a
scope glob would have exempted that, and every `@rigline/*` package not yet written, in every
author's repository. The stale entry left behind once an author bumps is inert, and naming versions
costs one more substitution.

Loosening the gate generally was the alternative, and is over-broad. pnpm 12.3 applies the same
1440-minute cutoff by default but does not enforce it — non-interactively it records the young picks
in `minimumReleaseAgeExclude`, in the tracked workspace file where they show up in a diff, and
proceeds. Setting `minimumReleaseAge` explicitly is what flips `minimumReleaseAgeStrict` on, at any
value, 1440 included. So this block's premise, that a default is not a position, is false for this
one setting: writing the default down is what makes it refuse, and both copies of that comment said
otherwise until this amendment. It stays written down, because a third-party dependency published
ten minutes ago is what the day is for and a recorded acceptance is still an acceptance.

The plugin manifest carries what a scaffold can know: the `rigline-plugin` keyword a plugin is
found by on npm, which nothing in Rigline reads, and `publishConfig.access`, inert on the unscoped
name it ships with and the difference between a publish and npm's least helpful error on a scoped
one. It does not carry `repository`, which is the one field a publish genuinely needs and a
scaffold genuinely cannot know: npm binds a provenance attestation to it, and a guessed URL is a
wrong one in the registry rather than a missing one (P8). So the release workflow refuses a
publishable package that has none, by name, before it builds anything, and the README says so
where an author is reading about their first publish. A `LICENSE` file is left out on the same
reasoning — the copyright line is the author's to write, and npm ships one whatever `files` says.

This does not weaken P6. The template is a convenience, exactly as the build preset is: a plugin is
one browser-target ES module and a manifest however it was produced, and one built with npm, yarn,
bun or a shell script is discovered, checked and loaded identically. What is published is the output
contract, never the toolchain — the template is how the good path is made the easy one, not a
requirement we could enforce or would want to. The package name stays singular, because
`create-rigline-plugin` is what an author types.

**D60. One root changelog, written as the change lands; a pushed tag is what starts a release
(2026-09-20, Leo).** Entries go under `## Unreleased` in `CHANGELOG.md` in the same commit as the
change they describe. `pnpm release <increment>` — `patch`, `minor`, `major`, `prerelease` and the
`pre*` pair — computes the version from what is in the tree, rolls that heading into it, sets it in
every `package.json`, commits, tags `v<version>` and pushes. The workflow triggers on the tag. One
commit carries the bump and the notes, and the release refuses to stage a version the changelog has
no section for.

An increment rather than a typed version, because a typed version is a number a person has to get
right twice — once against what is published and once against what they meant — and `semver.inc`
already knows both. The command prints what it computed before it writes anything, because the
answer is not always the obvious one: from `1.0.0-alpha.2`, all three of `patch`, `minor` and
`major` give `1.0.0`.

A tag rather than a dispatch input, because a release that begins in a browser cannot end in the
terminal it started from, and because the tag is the record. `git describe` resolves, the commit
that shipped a version is unambiguous, and the GitHub release has something to hang from. What makes
this safe here is the approval gate: a tag pushed by accident produces a stage nobody approves,
which expires. Tag-triggering a pipeline that published directly would be a different proposition.

The bump stays in a commit rather than moving into the workflow because of what `--provenance`
attests. A version staged from a runner-side edit is one no commit in the repository declares, so
the attestation names a tree whose `package.json` disagrees with the tarball; a workflow that bumps
*and* pushes fixes that but needs `contents: write`, and then attests a commit it created after
checkout rather than the one the tag names. Both are workable and both spend the audit trail D46
bought. Verification is the half CI is good at and can have for free: it reads the registry and the
tree and refuses a release whose facts do not line up, which needs no credential and no permission.

Every package moves together, so one changelog at the root is one file rather than four copies of
it. It is not in any tarball: `files` cannot reach above a package root, so shipping it would mean
copying it into four directories at pack time and ignoring four copies, which buys less than it
costs. Each package's README links to it instead.

**Not changesets, and not conventional commits.** Changesets earns its complexity on independent
per-package versions, and every version here moves in lockstep — and it wants to own publishing,
which is the stage-and-approve split (D46) and the last thing to put another tool inside. Commit
message conventions would generate the changelog from what is already written, at the price of
writing `ci: add dependabot config` where this repository writes *A bot watches the action pins,
because a person did not*. GitHub's generated release notes read merged pull requests, so they are
empty for a repository that commits to `main`, and they live where an installed tarball cannot see
them. The entry-file shape changesets uses is the right upgrade when a second contributor makes
`Unreleased` a merge conflict; it solves nothing for one committer working serially.

**D61. Both dist-tags are derived from the version and the registry; neither is ever chosen, and
`next` never moves backwards (2026-09-20, Leo).** There is no dist-tag input anywhere, because there
was never a judgement to make. Two sentences describe what the tags mean, and everything else falls
out of them: `next` points at the newest version, and `latest` points at the newest version a naive
`npm install` should get — which is the newest stable one, or the newest of any kind while no stable
one exists.

So the tag a release is staged under is computed: `latest` when the version is above what `latest`
holds and is either stable or the line has no stable version yet, `next` when it is above what
`next` holds, and otherwise nothing this pipeline can express. That last case is a release on a
superseded major — `1.2.4` while `latest` is `2.0.0` — which belongs on a line tag such as `1.x`
and is refused by name rather than approximated, because both of the tags on offer would be wrong
and one of them would be a downgrade for everybody.

`next` is then reconciled after approval: point it at the released version when `semver.gt` says the
release is newer, and leave it otherwise. It moves `next` up behind a release to `latest`, does
nothing after a release that was staged to `next` because the tag is already there, and declines to
drag `next` off a preview that is ahead of a maintenance release. The comparison is `semver.gt` and
not a string compare, which sorts `1.0.0-alpha.10` below `1.0.0-alpha.2` and would move the tag
backwards on precisely the release nobody would check.

**Amended 2026-09-21, after the first release drove it: `next` is not maintained at all while no
stable release exists.** Until then `latest` already means "the newest of any kind", so a `next`
beside it names the same version and says nothing — and the reconciliation is a separate
authenticated write per package, every release, because `npm dist-tag` cannot batch and each
invocation asks for its own second factor. Four browser round trips to make one pointer agree with
another, which is the trap this file's own runbook names: publishing to the tag you want beats
moving a tag, and a moved tag with nothing new under it is the case to avoid rather than the case to
automate.

Unset is also the better failure (P8). A tag nobody moves becomes a tag resolving to something
several releases old, and `install <pkg>@next` erroring is worth more than it quietly handing over
`1.0.0-alpha.1`. So the existing one is removed rather than left behind.

Nothing is lost for what the tag is for. A preview opens its line by staging *under* `next`, which
publishes to the tag rather than moving it; a maintenance release with a preview ahead already left
it alone; and the one release that has no version to publish there — a promotion carrying `next`
forward onto the stable version superseding the preview — has a stable line by definition, so it
still moves. The rule that changed is one condition: no stable line, no `next`.

**Amended 2026-09-29, Leo: `next` exists only while a preview line is open.** Once 1.0.0 is out the
line is stable for good, and the rule above would move `next` onto every stable release: four
authentications, every release, for a pointer naming what `latest` names. So a prerelease over a
stable line sets `next`, where its publish has not already; a stable release removes a `next` at or
below it, which is the preview line it closes, and keeps one ahead of it, a preview beyond a
maintenance release. 1.0.0 sets nothing, and a stable release with no preview open costs no
authentication at all. A promotion costs one `npm dist-tag rm` per package, where it cost an `add`.

CI cannot do this half, for two reasons that hold independently. npm's OIDC exchange authenticates
`npm publish` and `npm stage publish` and nothing else, `dist-tag` included; and `otplease`, the
wrapper every 2FA'd write goes through, returns the original error unless both stdin and stdout are
a TTY, so a runner has no second-factor path at all. The only way round either is a long-lived
token with publish rights in a repository secret, which is the credential D46 exists to remove —
and npm has been removing it anyway, having revoked classic tokens and capped granular write tokens
at ninety days. So the retag belongs to `pnpm release:finish`, beside the approval it has to follow:
a tag cannot point at a version the registry does not have yet, so this was never work that could
happen before approving. The GitHub release is created there too, for the same reason — it should
appear when the packages become installable, not when a stage nobody has approved goes up.

It runs through the npm CLI rather than pnpm's. `npm dist-tag` calls the same `otplease` as `npm
publish`, whose first branch opens a browser when the registry offers one — so it completes against
a security key, where `pnpm dist-tag` takes a typed code and nothing else. That distinction is now
permanent rather than an inconvenience: npm stopped accepting new TOTP enrolments in September 2025
and is retiring the ones it grandfathered, so a design resting on a typed code is a design with an
end date.

**D62. `main` is the line `latest` points at, or the line that will next point at it; every other
live line has a branch named for it (2026-09-20, Leo, amended the same day).** Routine work and
maintenance releases happen on `main`. The next major lives on one long-lived branch until it
ships, and then *becomes* `main`; if the old line still needs support, `1.x` is cut from its last
tag at that point. Merge `main` into a line branch and never the reverse, so the branch carries
every maintenance fix as it lands and the handover is a fast-forward.

*Or the line that will next point at it*, because `main` holds the preview through a preview
window: while it carries `1.3.0-beta.1` the tag on it is `next`, and `latest` is several commits
behind. The stricter wording is false for exactly as long as a preview takes, which is not a
window to have the invariant off in.

Every live line that is not `main` has a branch named for it, `<major>.x` or — where the line is
narrower than a major — `<major>.<minor>.x`. The narrow form is what that same preview window
needs: `main` at `1.3.0-beta.1` has no increment that produces `1.2.4`, so a hotfix to the released
`1.2.3` is a `1.2.x` branch cut from its tag.

**One preview line at a time**, until line tags exist. Two of them both want `next`, only the
higher one can have it, and the lower becomes a line whose releases are installable by exact
version and nothing else. The pipeline does refuse rather than mis-tag — the second line's next
release is below both tags, which is the refusal `stageTag` already carries — but it refuses at
the end of a green run, and the constraint is cheaper kept than discovered.

The rule is a convention for people, not an input to anything. No script reads a branch: a version
is computed from the checkout, a dist-tag from that version and the registry (D61), and a tag names
a commit. That is what lets two release lines run at once for no machinery — each branch's
`package.json` holds its own line's version, so the same command with the same argument computes
`1.2.4` on `main` and `2.0.0-alpha.2` on `2.x`, and nobody has to say which line they are on.

`main` tracks the released line rather than being the development trunk, which is the less common
half of this and costs a long-lived branch that drifts. It buys the thing that matters more here:
what a person gets by cloning is what they get by installing, and the routine case needs no branch
at all. The drift is paid down by the merge direction above rather than at the end.

The changelog is the one file this reliably conflicts in, since both lines append under
`## Unreleased`. Resolved at merge, keeping both sides in version order (D60). An entry-file layout
would remove the conflict and is the known answer if it ever stops being a minute's work.

**Amended by D143:** 2.0 is built on `main`, with no `2.x` branch and no maintained 1.x line, since
nobody is on 1.x. The rule stands for the next major.

**D71. The first-party plugins ship inside `@rigline/core`, discovered in place, versioned with the
engine (2026-09-21).** `dist/bundled/` carries `pre.js`, `post.js` and session-id, time-marks,
worktree and probe — each as its `rigline.json` and the entry that manifest names, never
rewritten to a flatter path, because a transform in the one step whose job is to move bytes
faithfully costs the property the step is for.

Core rather than the wrapper, because core is what injects and what discovers, and the phase 5 companion
extension consumes core and will need the same assets (D31). The copy is a workspace step,
`scripts/bundle-assets.mjs`, and not part of core's own build: plugins build through `rigline
build`, so a build-order edge from core to the plugins would be a cycle.

**Discovered in place, never copied into `~/.rigline/plugins`.** Copying would make them look
user-owned, break `remove`, and mean an engine update did not refresh them. In place means a
re-inject *is* their update, and it is why `rigline.json` carries no version and `list` reports
`CORE_VERSION` for a bundled plugin rather than reading one.

The roots are, in precedence and load order (D56): this checkout's `plugins/` when the engine is
running from it, then `~/.rigline/plugins`, then `dist/bundled/plugins`. **The user's directory
outranks the bundled set**, so a fork installed over a bundled name wins — the escape hatch that
repairs a broken first-party plugin without waiting for a release, in the spirit of D44. `add`
therefore allows a name only the bundled set holds, where it still refuses one taken in a root it
does not own, and `remove` refuses a bundled name and sends you to `disable`.

**Overriding a bundled plugin is a fact about the winner, not a line in a log.** Discovery is told
which root is the bundled one and records `overridesBundled` on the plugin that won, emitting
nothing: in this checkout all four are found twice, so a shadowing line per collision would put four
lines under every installed version of every install, describing the design working. `list` and
`add` carry it instead, which is where somebody is asking. A line in the install report was the
obvious alternative and cannot be right — `install` discovers once per extension directory, so there
is no "once" available to it.

**The checkout root is found by a marker, not by counting directories.** Walk up from core's own
module URL to the nearest `package.json`, take `<that dir>/../..`, and use it only when its `name` is
`rigline-workspace`. The same walk resolves `dist/bundled`, which is what makes it work under
vitest's alias to `packages/core/src`, in `packages/core/dist` when built, and in
`node_modules/@rigline/core` when published — three resolutions where a fixed offset from
`import.meta.url` is a different answer each time. What it replaces resolved to
`<npm-global-prefix>/plugins` from a published install: a directory that does not exist and was
therefore skipped, which is a right answer arrived at by accident and the shape of the accident this
milestone exists to end.

**`bundledDir()` refuses a stale bundle, and the chain is two links.** `dist/bundled` must be newer
than `packages/host/dist` and each `plugins/*/dist`, *and* each of those newer than its own `src`,
because a stale `host/dist` copied faithfully into a newer `bundled` passes the first link alone —
and what you then have is a green run reporting a property of code that is not loaded, which is
worse than a red one. Both links live in the resolver and `preparePayload` has none of its own, so
the harness inherits the whole rule by copying from `dist/bundled` rather than keeping a second
source of truth. The guard runs only where the workspace marker holds: a published install has no
`src` to compare against and its bundle was built by the release that produced it.

`bundle-assets.mjs` stamps each copy with `utimesSync`, which is not cosmetic. `cpSync` carries the
source's modification time across on Windows, where `CopyFileW` preserves timestamps whatever Node's
`preserveTimestamps` says, so every copy read as exactly as old as its source and the guard fired on
a bundle made seconds earlier.

**D72. probe's home is settled; the other three are bundled for now (2026-09-21).** Probe is not only
a badge: it registers two composing `rename_tab` rewriters that cancel each other, so it is a live
self-test in the user's editor and the test of whether the contributed-check shape is right (D63 to
D68). Moving it into `post.js` would let the plugin-facing API rot unwatched. The other three are
bundled because a default install must work, and may move out when there is a reason.

Any of them may be switched off, which is what `rigline disable NAME` and `rigline enable NAME` are
for — engine commands, since they change what gets baked, and both re-inject, because the registry is
baked at install time (D14) and nothing changes until the payload is rewritten. `disable` refuses a
name no root has, rather than writing a rule about a typo into `config.json` while the plugin the
person meant goes on loading.

Narrowed by D119: *Diagnostics*, which the probe drew, is the host's, and the probe is its
experiments.

**D75. The payload records the engine version that wrote it (2026-09-21).** `install` bakes
`export const engine` into `registry.js`, so a stale injection stops looking identical to a current
one — nothing else on disk distinguishes a payload three releases old from the one this engine would
write, and after an upgrade that is exactly the question.

`registry.js` and not a JSON file beside it. The webview cannot fetch (D-level physics: no
`connect-src`), so anything the probe reads has to be a module the post hook already imports, and
`registry.js` is baked by the same `install` that knows the version. One fact, one file. The Node
readers pay for that with a bounded regex over a line this repository writes itself, which is
cheaper than two writes of one version that can disagree; `doctor` reports it against
`CORE_VERSION`, `check` names a version whose payload an older engine left behind, and the kernel
puts it on diagnostics so a plugin reads it the way it reads every other host-provided value and
never imports the host (D18, D63). A payload with no stamp is *unstamped*, never unreadable: it is a
fact about the payload's age, and filing it as a registry problem would suppress the plugin list of
an install that has one.

**D76. The companion extension is sideloaded by `rigline`, not published to a marketplace
(2026-09-21).** The risk phase 5 was recorded as carrying — Marketplace policy on an extension that
patches another extension — turns out not to exist. Microsoft's trust model is publisher-based, not
capability-based; the extension host has VS Code's own permissions and nothing distinguishes writing
to a sibling extension's directory from any other write. The precedent is live and explicit:
`subframe7536.custom-ui-style` advertises "patch files in other VSCode extensions" to a hundred
thousand installs, and the older loaders patch VS Code itself.

The binding constraint is Anthropic's, not Microsoft's (D77), and that reframes what a marketplace
listing costs. It buys discoverability and self-update. It does not buy the feature: a sideloaded
VSIX re-injects exactly as well, because the benefit is the watcher running unattended and the
watcher does not care how it was installed. So the listing is the one irreversible move available
and the one with no unique payoff — publishing can always happen later, a takedown cannot be undone,
and Open VSX is the lower-profile registry if a registry is wanted. `rigline` installs the VSIX and
`rigline update` moves it, which is the loop the wrapper already owns for the engine (D69).

**The companion buys one thing, and it is the thing P8 is about.** An extension update installs a
fresh directory and deletes the old one, so the injection silently reverts: everything green,
features quietly absent, weekly. The watcher already exists in core and `rigline watch` is already a
verb; the companion is a host VS Code starts for you, not new capability. Inside the extension host
it gets one signal the CLI cannot have — `extensions.onDidChange`, which shortens the latency to the
directory scan the CLI already does (`update/watch.ts`) rather than replacing it. The poll stays as
the floor regardless, because that event's own bug history is a record of it not firing, and a hook
that silently does not fire is the failure mode this project has a principle against.

**Amended 2026-09-22 — `extensionUri` is not the second signal this entry originally claimed.**
`getExtension("anthropic.claude-code").extensionUri` looked like an authoritative answer to which
directory, better than a scan; it is not, because it answers where *this host* loaded the extension
from, which is fixed until the host restarts. A window watching it cannot see an update land while
its own host is the one frozen on the old directory — read live on 2.1.269, ninety seconds and three
poll cycles produced no reaction at all. Scanning the extensions directory is what actually restores
reacting while the old extension is still live; `extensionUri` keeps the narrower job of telling the
reload decision what *this window* loaded (D82).

**Amended 2026-09-22 — the offer is for a window that restarted first.** With the directory scan,
the patch lands on disk while the old extension is still live, and the next reload comes up patched
in silence, which 8b read live on a real replacement. The reload offer covers the other case: a host
that came up over a directory not yet patched, usually because VS Code's own restart prompt was
accepted before the companion finished (D85). It is decided from the bytes rather than the exit code
(D82). `workbench.action.webview.reloadWebviewAction` is a real registered command the companion can
offer for a payload-only change; a host patch asks for a window reload instead. Offer, never take:
reloading webviews ends the in-flight turn of every Claude session in the window, which is not a
thing to do to somebody unasked.

**D77. Rigline states its compliance position publicly and invites Anthropic to correct it
(2026-09-21).** The Claude Code extension is `© Anthropic PBC. All rights reserved.`, and three
clauses touch us. "The Claude Code binary must not be modified" is scoped to preinstalling or
hosting Claude Code in a product you ship, which Rigline does not do — and the binary is untouched
regardless; what we modify is the extension's bundles. Building a competing product is not what this
is, by every reading.

The exposed part is neither of those: it is **the harvest, not the injection**. Reading a minified
bundle to derive identifiers is the closest thing here to "otherwise reduce our Services to
human-readable form" (Consumer Terms §3, Commercial D.4). We think it is interoperability, and the
clause's own carve-out for restrictions "prohibited by applicable law" plus Australia's Copyright Act
s47D point that way. We are not confident enough to leave it unsaid, which is the point of the
position: [anthropic-compliance.md](anthropic-compliance.md) names the awkward clause itself rather
than waiting for it to be found, and is linked from the top of the README rather than buried.

The standing offer is real and binding on us: if Anthropic asks Rigline to stop, it stops, with a
final release that restores every install to Anthropic's own bytes. That costs nothing to promise —
`rigline restore` is already the recovery path and is exercised on every uninstall — and it is the
difference between a project that has thought about this and one that is hoping not to be noticed.

**Silence is the expected answer, and it blocks nothing.** Leo owns the approach to Anthropic and
expects no reply; a project this size is unlikely to reach anybody's desk. So no phase waits on one,
and no session should treat the absence of a response as an open question to chase. Nor is it
approval: if somebody later writes that Anthropic were fine with this, the honest sentence is that
they were asked and did not answer. What a reply would change is recorded where it lands — D78's
trigger if they object, D76's channel decision if they would rather it were listed.

**The page covers what touches the extension (amended 2026-09-27, Leo):** what Rigline puts into
Claude Code's extension, and the engine that puts it there. The `rigline` command, the companion and
the downloads from npm never touch the extension, so they are outside it, and the page says so. Its
network claim is about what runs in the panel.

**The line a plugin may not cross is the machine's edge (amended 2026-09-29, Leo).** The page said
Rigline does not change what the extension sends or receives, and that it writes `extension.js` only
when a plugin asks; the bundled `worktree` plugin rewrites a title the panel sends the extension, its
host patch widens a listing the extension makes for the panel, and a default install always asks.
What is true, and now what both the page and plugin-policy.md say: a plugin may change what passes
between the panel and the extension on the machine, never what the extension sends off it. The page
also leads with what Rigline is for, adding to the extension's interface, before how it does it.

**D78. Install-time-only signature verification is a premise, not a guarantee (2026-09-21).** VS
Code verifies an extension's signature when it installs it and not afterwards, which is the fact the
entire project rests on — CLI and companion alike. It is not a commitment Microsoft has made, it is
current behaviour under active pressure: a steady stream of verification bugs, and published
research on tampering with "verified" extensions post-install. If load-time integrity checking
arrives, Rigline ends, and nothing in the architecture defends against that.

Recorded because it is invisible from the code and would otherwise be rediscovered as a bug. The
trigger to watch is any VS Code release note about extension integrity at activation; the response
is to stop, not to evade one. Defeating an integrity check is a different act from patching a file
nothing checks, and it is not an act this project is willing to commit — the checksum-fixing
extensions are precedent we decline rather than precedent we follow.

**D79. Plugin obligations are stated, not enforced, and the licence stays MIT (2026-09-21).** The
compliance position (D77) makes claims about Rigline while Rigline ships a plugin system, which is
the first question a reader has and the doc did not answer. The answer is two things kept apart, and
blurring them is the failure mode.

**What the architecture makes impossible is a guarantee we can stand behind.** No plugin can make a
network request, because the CSP is `default-src 'none'` with no `connect-src` and obfuscation
cannot reach an egress that is absent. None reads a file or touches the extension host. None
executes in Node: a host patch is a declared equal-length byte substitution, not code. None runs at
install time. Bus writes are outbound, patch-shaped and confined to declared fields. That holds for
a hostile plugin exactly as for an honest one, which is why it is worth more than anything we could
promise about author behaviour — and it is containment rather than safety, since a plugin still
renders what it likes and the CSP does not stop a convincing lie.

**What the boundary does not cover is asked, and we say plainly that nobody is checking.** Claiming
to police deception, clipboard exfiltration or a link carrying content out would be whack-a-mole
against people who can obfuscate, and entering that game means owning every round lost (Leo,
2026-09-21). So [plugin-policy.md](plugin-policy.md) is a statement of obligations with an explicit
section on what we do not police: no source review, no detection claim, and response rather than
prevention — declarations that make a mismatch findable, control over what we bundle and recommend,
and withdrawal when told. A compliance document that claimed no plugin could ever misbehave would be
disproved in an afternoon, and the credibility is the entire point of publishing one.

**The licence stays MIT.** A field-of-use restriction would stop Rigline being open source under
OSD §6, bar it from distribution channels, and deter nobody willing to write a malicious plugin
while burdening every honest author. Copyright is also the wrong instrument: it governs copying, and
a plugin that imports types and calls `ctx` is a weak candidate for a derivative work. The levers
that work without a licence change are the boundary, the manifest, what we choose to bundle and
recommend, and permission to use the name — the last being what gets withdrawn first.

Surfaced where an author actually is: the scaffold's README where it learns what a plugin declares,
the `create-rigline-plugin` next-steps output, [authoring.md](authoring.md) in the section that
already covered trust, `rigline add` for whoever installs a plugin that is not ours, and a plugins
section in the compliance document itself. None of it conditional on publishing: a plugin somebody
wrote for themselves modifies Anthropic's extension exactly as much as a published one, and a policy
filed under "before you publish" is one a personal-plugin author never reads.

**Amended 2026-09-24 — bus writes are confined for what `ctx` gives, not for a hostile plugin.**
The list above said a hostile plugin's bus writes were confined to declared fields, and they are
not. A plugin shares the panel's page, so it can reach the app's own code. `acquireVsCodeApi` stayed
callable after the app's one call, and even with that closed, a structural walk of React's fiber
tree reaches the app's own connection and sends through it; a plugin can also type into the composer
and press send. What that reaches is what the panel reaches — send a prompt, open a file or a link —
and nothing Claude Code's host would not do for the panel itself. The rest of the list holds for a
hostile plugin: no request of its own, no file, nothing run in Node, nothing at install time.

The kernel now seals `acquireVsCodeApi` before plugins load, as VS Code seals its own after one
call, and only once the app has made that call, so a bundle that acquired lazily is never beaten to
it. That keeps an honest plugin on `ctx`, where its writes are declared. It is not a wall, and the
documents no longer describe the bus as one.

Said in proportion, without alarm (Leo, 2026-09-24): a dependency in any Node project runs with the
user's files, network and processes on every machine with Node, where a Rigline plugin reaches only
people who installed Rigline and chose it, with the panel's reach and nothing more.

**Amended 2026-10-16, Leo — there are three categories here, not two, and the middle one is where
most design effort belongs.** "Two things kept apart" left no name for a **guardrail**: something
that makes the right thing easy and the wrong thing inconvenient *and self-evidently unsupported*.
It is not a guarantee, because a determined author gets past it; it is not a bare obligation,
because it does not rely on anybody having read a document.

The test is whether an author doing the wrong thing would know. Reaching into `registry.js` to fish
out a value nothing documents is a thing nobody does by accident, and whoever does it has no
standing to complain when it stops working. Posting on a channel whose name is public, or derivable,
is something an author might do without ever realising it was not for them — so a name that must be
gone looking for is a guardrail, and a name anybody can compute is not one at all.

Which fixes how such a thing is priced. A guardrail is worth real design effort and worth nothing
spent on making it absolute: the moment the cost is machinery chasing impossibility — a byte
substitution to hide a constant, a build-time rule that nothing enforces — it has stopped being a
guardrail and become a guarantee that will not hold. Relaxing one *to a publicly derivable form*
because it could not be made absolute is the opposite mistake, and was made here once with the
broadcast channel's name before this amendment put it back.

So [plugin-policy.md](plugin-policy.md) marks which of the three each thing is, because an author
who knows a guardrail is a guardrail knows that going round it is unsupported rather than clever.

**D80. The companion extension is a second retrieval layer, not a scheduler (2026-09-21).**
Confirmed by Leo: it plays the role `rigline` plays, in a different shell. It installs and updates
`@rigline/core` under `<RIGLINE_HOME>/engine` over npm and runs that engine for every piece of work
— a peer of the `rigline` package rather than a client of it, and never a copy of the engine.

Embedding core in the VSIX was the shorter path and is wrong for D69's reason one layer up. A VSIX
carrying its own copy puts a second engine on the machine; `rigline update` can move only one of
them; the injection on disk then depends on which ran last. That is D75's condition — a stale payload
indistinguishable from a current one — manufactured weekly with two candidates and no way to tell
which wrote what. One engine owns bytes, and everything else acquires it.

**This repairs D76's weakest point.** Sideloading's known cost is that VS Code does not auto-update a
hand-installed VSIX. Under D80 that stops mattering: the shell is stable and the engine moves
underneath it, so a user gets new engine behaviour, new anchor tables and updated plugins without the
VSIX moving at all. It also makes the VSIX a complete Rigline for somebody who never opens a
terminal, which is a better story than requiring the CLI first.

**The companion is optional and the CLI stays complete without it** (Leo, 2026-09-21). Two paths,
not a path and a prerequisite: `rigline install` after each update is the whole of Rigline and gains
nothing from the companion existing, and `rigline vscode-setup` is for somebody who would rather not
remember. Declining it must cost a user nothing — no feature only the companion can reach, no
message implying they are half-configured, and `--remove` puts them back without touching the
injection.

Worth recording rather than leaving to phrasing, because the pressure runs one way. A companion that
is always installed is the easier thing to develop against, and each convenience put only there is
invisible until somebody who declined it asks why a document describes a Rigline they do not have. A
locked-down machine cannot install an extension at all, and that user is not a lesser case.

Two costs, whose mechanics are in [companion.md](companion.md). **There is no npm beside the
extension host**: `process
.execPath` is VS Code's Electron binary, so `findNpmCli` finds nothing. D73's rule survives —
npm must belong to the Node that runs it — and only the starting point moves: resolve `node` first,
then take the npm beside *that*. `ELECTRON_RUN_AS_NODE` supplies an interpreter, not an npm, and does
not help. **And two retrieval layers write one directory**, so acquisition needs a lock. Amended by
D105 (2026-09-25): injection takes a lock of its own, because the stability sample cannot tell
another engine's writes from VS Code's.

The earlier draft had the companion refuse when no engine was present, reasoning that an extension
quietly fetching from npm is what a reviewer would object to. Withdrawn: it is the same act `rigline`
performs on first run, for a user who installed a VSIX called Rigline, and refusing would mean the
companion could not do the one job it exists for. It says what it fetches and reports the result
rather than declining to fetch — which is P8 rather than an exception to it.

**This amends D69, which said `rigline` appears in no project's dependencies.** `packages/vscode`
declares it, and the guard test now allows that one package by name and exactly — a second entry
fails there rather than passing quietly. The amendment is narrow because D69's argument is narrow: a
project that can declare dependencies should declare `@rigline/core`, since taking the shell when
you can have the substance is the payload mistake one layer down. The companion is the case where
the substance is what must be avoided. It never runs the wrapper's bin; it bundles one module for
acquisition, so nothing reaches a registry at build time and the slow pnpm failure D69 warns about
cannot happen.

**Reuse cost the wrapper a parameter, which is the whole of what sharing meant here.** `engine.ts`
had `process.execPath` baked into four call sites — locating npm, running it, and running the engine
twice — all correct for a Node process and all wrong inside Electron. `EngineOptions.nodePath`
defaults to `process.execPath` and changes nothing for the CLI. Finding what to pass it is the
companion's own module, because the wrapper never needs to search: it is already running the answer.

**Amended 2026-09-24 — the companion saves the panel's layout, and that saves a paste, no more.**
Saving from the panel needs something in Node listening, and the companion is the only such process
(D93). Without it, Save copies the `rigline layout` commands that make the same change, and editing
and the live preview are the same either way, so nothing is reachable only through the companion.

**Superseded by D143:** the companion is required, and `install` puts it in. The retrieval layer and
the lock stand.

**Amended by D145:** one version failing to install on two runs wants a person.

**D81. Nothing reacts to an extension directory that is still being written (2026-09-21).**
`settleWebviewBackup` makes the live bytes the pristine backup in two of its branches: when there is
no backup yet, and when live and backup share no relation. Both are right about a real new version
and catastrophic about a half-written one — the fragment becomes what `index.js.orig` holds, so
`restore` restores a broken bundle and the harvest reads a prefix. It is silent in both directions:
the backup looks like a backup, and the run reports success.

**The first branch is the one that matters, and the first draft of this entry named the second.** An
update installs a *new directory*, which by definition has no backup, so racing it takes the
no-backup path every time. The replaced-in-place branch only applies to a reinstall over an existing
directory, which is the rarer event.

The CLI's watcher was accidentally safe: polling every thirty seconds, it lands long after an
install. `extensions.onDidChange` is not, because it fires while VS Code may still be writing, so
adding the fast path (D80) created the exposure and has to pay for it. The companion therefore
samples sizes and modification times of `extension.js`, `webview/index.js` and `package.json`, waits
two seconds, samples again, and reacts only when the two agree — ten attempts, then it leaves the
move for the next poll rather than reacting to a directory in motion.

**A move that did not settle stays outstanding**, which is the half that is easy to get wrong.
Recording the new path before reacting would make the next poll see no change and skip the update in
silence, which is the failure the whole milestone is against; so the watcher commits the path it has
seen only once the move has actually been dealt with.

**VS Code renames an extension into place (amended 2026-09-26).** `extractUserExtension` in its
`extensionManagementService.ts` extracts into `.<uuid>` beside the installed extensions and renames
that to the final name, read on VS Code's `main`. Rigline reads only `anthropic.claude-code-*`
directories, so it never sees VS Code's own write in progress. The defences stay, as a few seconds a
week against a writer nobody has seen: another tool editing Claude Code's bundles in place, or an
engine under another `RIGLINE_HOME` (D105).

**The same exposure exists in the CLI's watcher and in `install` itself**, where a person can run
either mid-update. `install` now refuses a directory that is not finished — every file present and
non-empty, and a `package.json` that parses with a version — before it reads or writes anything.
[partial-bundles.md](partial-bundles.md) is the slice, and carries what is still owed.

**A content check was evidenced and then rejected**, which is worth recording so it is not
re-proposed. Requiring each bundle to end on a closing brace works today — all four corpus versions,
both bundles each, end `}` and a newline — and would catch a truncation that the structural checks
miss. It was dropped because a build that appended a `//# sourceMappingURL=` line, the commonest
tail in JavaScript, would make it refuse *every* install on the day of a version bump. Trading a
rare silent bug for a certain loud outage is the wrong direction, and absent beats wrong (P8). A
test asserts the check tolerates exactly that tail, so the reasoning is enforced rather than
remembered.

**D84. The companion's plugin surface stays read-only; enable and disable remain CLI-only
(2026-09-22).** `config.json` is the one place plugin state lives, and the CLI already writes it and
re-injects (D55, D56). A VS Code settings page or tree view that let somebody toggle a plugin from
the extension would have to mirror that state, which creates a second place it can be read from —
and one that goes stale the moment the CLI, `rigline dev`, or another window's companion changes the
file out from under it. That is a synchronisation problem with no owner, for a feature `rigline
disable NAME` already delivers from a terminal.

**8c adds visibility instead of editing: one Command Palette entry**, `rigline.showPlugins`, that
reveals the output channel and spawns the engine's own `list`, reusing the line-by-line pipe D82's
fix already built rather than a second formatter — the same report a terminal gets. It resolves
whatever engine is already on disk with `ensureEngine` alone, never `updateEngine`: a viewing command
has no business checking npm for a newer engine, and `ensureEngine` is a pure local read when one is
already present (`readEngineState` returns `ready` and nothing calls `resolveEngine`).

**D85. `Health` gains `ready`: quiet is not the same as invisible (2026-09-23).** Live read: Leo
waited for the status item to say a newly landed Claude Code version had been patched, saw nothing,
and accepted VS Code's own "Restart Extensions" prompt before the companion had actually finished —
which produced the window-reload offer, working as designed, since 8b already names "the user
reloaded before we finished" as one of the two triggers for it. What was missing is not that offer;
it is any way to tell in advance that waiting a little longer would have avoided needing it. A
`moved` reaction's success reverted the status item to the same `ok` icon and text a window with
nothing new to do ever shows, so "already patched" and "still working on it" were indistinguishable
unless you caught the `working` spinner mid-flight.

The fix stays inside the existing principle rather than relaxing it: no notification, `attention`
keeps the only interrupt. A `moved` reaction now lands on `ready` instead of `ok`, and stays there
until a restart runs the whole flow fresh. No command on click, unlike `stale` — there is no
outstanding offer behind `ready` to re-show, only information.

**The status item answers the user's questions and reports nothing else**: is Rigline running in
this window, is an update ready, does something need me. A directory going away changes none of
those answers, and it is not work either — every directory still installed was patched when it
arrived or when the window started. So the watcher records a removal and reacts to nothing, and
`moved` always carries an arrival. Reacting to one used to re-run the flow and land back on `ok`,
putting back over `ready` the very look this decision removes. An uninstall followed by a reinstall
needs no removal reaction: the reinstall is an arrival.

### Toolchain and verification

**D34. Toolchain: pnpm 12, TypeScript 7, Rolldown for browser bundles, Vitest, Biome with
semicolons required.** Vite is rejected: its value is a dev server and HMR, neither available in a
webview we do not own.

**D35. Inline source maps in the injected payload; none at all in the published packages.** The
webview CSP makes a sibling `.map` fetch a gamble, so `pre.js` and `post.js` carry theirs inline.

The published packages are the opposite case and were shipping maps by accident. tsc writes
`sources: ["../src/foo.ts"]` and, without `inlineSources`, no `sourcesContent` — so a map in a
tarball that contains no `src/` points at nothing. It cannot map a stack trace and cannot jump an
editor anywhere, while accounting for 37% of `@rigline/core`'s unpacked bytes. `files` excludes
`dist/**/*.map` in all four; the build still writes them, because they work in the working tree,
which is where anybody debugging this code actually is.

The alternative — `inlineSources`, making them work by embedding every `.ts` in the tarball — is a
real option for later and a different decision: it trades the whole source, shipped twice over, for
mapped stack traces in a consumer's terminal. It is also what the *injected* payload already does:
`pre.js` and `post.js` carry their sources inline, which is three quarters of their bytes and the
only reason a webview with no `connect-src` can be debugged at all.

**`@rigline/core`'s `dist/bundled` breaches both halves, and the same argument excuses both**
(amended 2026-09-21). It is about 800 kB, three quarters of it inline source map, and the bundles
keep their comments. That is said here once so that nobody reads the two rules above, sees the
tarball, and "fixes" it: these are not published *declarations* or published tsc output but the
payload itself (D71), which is injected into a webview where a sibling `.map` fetch is a gamble and
there is no console to read a stack trace in. Stripping either would leave the one surface that
cannot be debugged any other way undebuggable, to save bytes on a package that is installed once.
The rule above is about `dist/**`; this is the carve-out for `dist/bundled/**`.

**The published JavaScript carries no comments, and the published declarations do.** This codebase
annotates heavily and those notes are written for somebody changing the code, which happens in the
repository, not in a consumer's `node_modules`. `@rigline/plugin-api`'s declarations are the
exception that proves what the rule is for: its comments are not notes about the implementation but
the documentation a plugin author reads on hover, and it is the one package whose whole job is to
be read from another repository's editor. TypeScript has a single `removeComments` governing both
emits, so plugin-api emits its declarations from a second config that turns it back off.

**D36. Verification is split four ways.** Node tests for pure functions and file transforms,
against throwaway copies and the corpus, never the live extension; the probe plugin for the real
webview, one check per capability, `n/a` where a check cannot apply on a surface; and a Playwright
tier that boots the real bundle from the corpus with a faked `acquireVsCodeApi` and a replayed bus,
which is `packages/harness`.

**The fourth is the tarballs, installed** (2026-09-21, amended the same day). `pnpm pack` — never
`npm pack`, which leaves `workspace:*` in the manifest — then the tarballs into a temporary prefix
with `--ignore-scripts` and `--offline`, and `install` run out of that prefix against a fixture
extension directory. Since the wrapper and the engine separated it is **two** prefixes, because that
is what a user has: `@rigline/core` and `@rigline/plugin-api` into a temporary `RIGLINE_HOME/engine`,
through the same argv construction the wrapper would have used, and `rigline` on its own beside it.
The registry resolve is the one step that cannot happen here and is tier 1's. It is a tier rather than a test because it asks a question none of the other three can:
every one of them drives this workspace, where a relative path from `packages/cli/dist` happens to
reach `packages/host/dist` and `plugins/`. Installed from npm those paths reach nothing, and
`rigline install` threw `payload is missing pre.js` for two releases while every tier was green. It
lives in `packages/cli/test/packed.test.ts` and runs under `pnpm test`, so
[verification.md](verification.md)'s "everything but the probe runs under one `pnpm test`" stays
true: a check that has to be remembered is a check that answers a question nobody asked on the day it
mattered, which is the whole diagnosis of what it exists to catch. It costs about a second.

It asserts what the command *did* — payload written, four plugins baked, "injected" printed — and
not its exit code. A synthetic bundle carries none of the curated anchors, so every plugin's
declaration check fails against it and `install` exits 1 to say a person is needed, which is D27
working rather than a failure: a refused plugin is still copied, still baked, and never blocks the
injection. Since D153 that exits 0, and the test holds it to that.

**D37. Byte-faithful I/O for every bundle read and write; LF in the repository, the platform's own
convention in the working tree** (amended 2026-09-19, Leo). Text-mode I/O on Windows rewrites every
line ending and turns a 133-byte patch into a 2.2 KB one, so every bundle read and write goes
through Buffers. That is a rule about *our code*, and it was originally paired with `eol=lf`, a
rule about everybody's checkout — which bought nothing and cost every tool that writes a file here
having to be taught about line endings. `* text=auto` normalises on commit instead, so history
never depends on who checked a file out and no tool has to care. The exception is a file whose
bytes we generate and then compare against what is on disk: `generated.ts` and the committed JSON
schema are pinned `eol=lf`, and codegen normalises its own output, because otherwise `codegen
--check` would pass or fail by platform.

**D38. The backup file, not the marker comment, is the authority on whether a bundle is patched.**
Keying on the marker breaks the moment the marker string changes: the installer stops recognising
its own work and stacks a second loader on the first. **Amended by D111:** where there is no
backup, or one that carries the loader, the original is the bundle less Rigline's own two lines.

**D39. Never point a test at the live extension directory.** A failing assertion mid-test leaves a
real install half-patched, and the panel renders blank when the static import is broken.

**D53. The host records rates and peaks, not only totals; one bounded ring survives the window; and
nothing Rigline writes out ever carries message content.**

A cumulative counter cannot be read. `sweeps: 44120` is an hour of ordinary work and four seconds of
pathology written the same way, which is why the host had nothing to say about itself during a
lockup that took a window down. So every hot path — commit notices, transcript sweeps and rebuilds,
mount re-placements, outbound messages, tap clones — carries a per-second rate, its peak, and the
moment it peaked. The probe already polls at 1 Hz, so that is the bucket and the cost is a counter
reset per second.

**A rate needs a timestamp, or it is a cumulative counter wearing a better label** (amended
2026-09-21, from the first live read of a published install). Counting one event is the only thing
that closes a window, so a meter that *stops* firing never closes another one and keeps its last
value for the life of the panel. The first probe report off a fresh install said `tapClone 18/s` on
a session list that had been idle since boot — a boot burst read as sustained load, which is this
decision's own failure mode reintroduced by the mechanism meant to fix it, and worse than a total
because it looks actionable.

No timer can expire it without a timer per meter on a path that already clones payloads, so the
window's closing time is recorded — one assignment beside the one already there — and the *reader*
decides: a window that closed more than two seconds ago describes a meter that has gone quiet, and
quiet is zero. Two rather than one because a window closes when the next event arrives, so a steady
one-per-second closes slightly late and a one-second threshold would flap on exactly the traffic
that is fine. The peak is untouched, because what a meter got to is a fact about the session rather
than about this second.

**Persistence is `localStorage`, because it is the only route out of the webview and it does
survive.** The CSP is `default-src 'none'` with no `connect-src`, so nothing in there can write a
file or fetch; D20 forbids a plugin originating a bus message, so the extension host cannot be asked
to log on its behalf; and webview console output reaches no log file. What remains is storage, and
the webview origin is stable — VS Code keeps persisted origin stores keyed by viewType and extension
id (`mainThreadWebviewPanel.origins`, `webviewViews.origins`), so a ring written under it survives a
webview reload, a window reload and a force-close alike. It is bounded, written on a coarse timer
rather than per frame, read back at boot, and every access is wrapped: storage that is full,
disabled or cleared must cost a diagnostic, never a panel.

**`rigline doctor` reports Rigline's own install state, and nothing else** (amended 2026-09-18,
Leo). Per installed version: patched or vanilla by backup, the payload directories present, which
plugins are discovered and enabled, and which this version's tables refuse and by which identifier.
That plus the report *Diagnostics* copies (D119) is what a bug report needs, and both come from files
we wrote.

VS Code's own logs are deliberately out of scope, having been in it and cut. Parsing them took more
code than the harvest that is the reason this project exists, against five formats nobody documents,
to explain one lockup whose cause was our own superseded payload directories and was found without
it. It also meant reading files full of prompts, tool commands and file paths into a report people
are told to paste into an issue, so the redaction machinery that made that safe was itself a
liability with a way to be forgotten. Declining to read them removes both. If a panel misbehaves in
a way the install state cannot explain, ask for the log lines rather than shipping a parser for
them.

**D59. The tests run on every push and every pull request, over a Node matrix, and the matrix's
lowest rung is the floor the published packages declare.** Before this, the release workflow was the
only thing that ran them: tolerable while the repository was private, and not once it was public and
asking for contributions, because a pull request then arrives with nothing checking it and the first
run of anybody's change is a release. `.github/workflows/ci.yml` runs `lint`, `typecheck`, `build`
and `test` on each rung, `build` before `test` because the harness drives the built payload (D36).
Lint and typecheck repeat on every rung rather than earning a job of their own; they cost seconds,
and the conditional that would run them once costs a reader more than it saves.

**The floor rung is an exact version because it is a claim, not a sample.** `rigline`,
`@rigline/core`, `@rigline/plugin-api` and `create-rigline-plugin` declare `engines.node` as
`>=22.12.0`, and 22.12.0 is the version CI runs — so the number in the manifest is a number
something ran, which is the whole reason the matrix earns its place. The other rungs float to the
latest of their major, because what they assert is *this major is supported*, not *this patch was
tested*. Moving the floor means moving the rung first; the number then goes in the same six places,
the four published manifests, the workspace root, and the template the scaffolder ships.

**A fourth row is Windows, at the floor rung again** (2026-09-20, Leo). Three Linux rungs plus
`windows-latest` on 22.12.0, rather than a second axis. This machine develops on Windows at Node
26 and runs the whole suite there many times a day, so the pairing nothing covers is Windows on an
older Node; a full OS axis would mostly buy CI coverage of what a maintainer already does by hand.
Pinning the Windows row to the same 22.12.0 the Linux floor uses leaves exactly one variable
between those two jobs, so a red one here means Windows rather than Node.

**A fifth row is macOS, on the same terms** (2026-09-26, Leo): `macos-latest` on 22.12.0, one row
and not a matrix. Nothing had run there, and the 1.0 bar asks for one row and one live run on a Mac.

What that row is most likely to catch is line endings. `* text=auto` gives a Windows checkout
CRLF, and the two files whose bytes we generate and then compare against disk — `generated.ts` and
the committed JSON schema — are pinned `eol=lf` for precisely that reason (D37). Until now that
pin was a comment asserting something; it is now a thing a run proves or disproves.

The floor is the toolchain's, not the code's. These packages import `crypto`, `fs`, `os`, `path`,
`url`, `util` and `zlib` and nothing else, and would run on Node far older than this; 22.12.0 is
where vitest starts, so it is the oldest Node this repository can run its own tests on, and a floor
below the oldest one we can test is a number nobody has stood on. Node 20 is not a rung: it went
end-of-life in April 2026, and rolldown asks for 20.19 in any case.

**A CI run is weaker than a local one, by construction.** The corpus lives outside the repository
(D36), so every tier-2 file and every corpus-backed tier-1 test skips there with a reason. CI
proves the pure functions, the transforms and the synthetic fixtures on every row of the matrix;
it cannot prove that a harvest regex still reads real minified output. That is what a maintainer's
local run is for, and why [releasing.md](releasing.md) says to do one before a release.

**Actions are pinned to a major, except where the major points backwards.** The exception was
`pnpm/action-setup`, pinned to `v6.1.0` while its `v6` tag resolved to the last release before pnpm
v12 support; upstream moved the tag on 2026-11-03 and the pin is `v6` (amended 2026-11-23, Leo). The
`v4` this repository started on runs on the node20 runner GitHub has deprecated — a warning now and
a failure on somebody else's schedule. Both halves of that are worth the habit: read what a floating
major actually points at before trusting it to be the newest thing under that number, and treat a
runtime deprecation warning in a green run as work already scheduled for you.

The pnpm a job runs is the `packageManager` pin, whichever release the action bootstraps with. Where
the two differ, setup switches with `pnpm self-update`, which logs a legacy-layout warning on
Windows. [action-setup#291](https://github.com/pnpm/action-setup/issues/291) reports a switch from
pnpm 11 to 12 leaving a shim there that PowerShell cannot run; that is not reproduced here, and CI's
steps run under bash.

**And a bot watches those pins, because a person did not** (2026-09-20). `.github/dependabot.yml`
opens one grouped pull request a week when an action has moved, and CI checks it like any other.
The `v4` above was six months behind upstream the day it was written here, and what found it was
somebody reading a warning inside a green run. It is `github-actions` only: pointing it at `npm`
would have Dependabot rewriting `pnpm-lock.yaml`, and how that sits with `minimumReleaseAge`,
`blockExoticSubdeps` and `allowBuilds` (D46 to D48) is worth establishing before a bot touches
that file rather than after. Its own three-day cooldown on a version update is stricter than
D48's day, so that much of the posture survives the question either way.

Two things it does not reach, both worth knowing rather than discovering. The scaffolder's
template carries its own workflows under `packages/create-plugin/template/.github/workflows/`, and
the `github-actions` ecosystem reads only `.github/workflows` at the repository root — so moving
those to a new major stays a person's job, which is the same staleness in the one place nothing
watches. And the file is half a switch: version updates are also enabled from the repository's
settings, which is not something the tree can carry.

**D82. A reload is offered only after a `start`, and only for bytes that moved (2026-09-22).** The
companion patches on disk; whether that leaves the window in front of the user stale is a different
question, and answering it wrong in the generous direction costs a weekly notification offering to
end somebody's in-flight turn for nothing.

The discriminator is already in `WatchReason`. A `start` means this extension host has just come up
over whatever directory was there, so the directory being patched is the one this window loaded and
the patch lands behind it. A `moved` means the directory changed *while* this host was running,
which is possible only because the host is running the other one — the old directory, still patched,
still fine. So `moved` is never an offer, and the ordinary weekly update is silent by construction
rather than by a threshold somebody tuned.

**What moved is read from the bytes, not from the engine.** `VersionReport` carries `action` and
`hostChanged` exactly, and getting them across would mean a new flag on `install` that an engine one
release behind does not have — on a shell that acquires whatever `@rigline/core@latest` resolves to
(D80). Statting `webview/index.js` and `extension.js` either side of the run costs nothing, works
against every engine there has been, and reuses the sampling D81 already does.

Two gates on top. The offer needs `isActive`, sampled after the install rather than before, so
somebody who opened the panel mid-run gets a dismissible prompt instead of no prompt (P8). That gate
is weaker than it sounds: Claude Code declares `onStartupFinished`, so it is active in every window
from startup and `isActive` cannot mean "a webview exists" — it catches the extension being absent
or switched off, and nothing finer is available, because VS Code exposes no way to ask about another
extension's webviews. The residue is a dismissible prompt in a window with no turn to lose. And a
changed `extension.js` asks for a window reload instead, because a webview reload cannot pick one
up — one offer, chosen by what moved, rather than two buttons the user has to choose between.

**Asked once, then it lives in the status bar.** Dismissing leaves the item reading "reload to
apply"; clicking it opens the same notification rather than reloading, so the cost is stated in one
place and the reload has one path. That is D55 and D56 applied to the reload itself — somebody
mid-turn when the offer arrives should not need to learn a command to get back to it.

A payload that moved under a working loader is deliberately not an offer. The decorations are there
and they work; the next reload picks up the newer ones. Spending the prompt on that is how it stops
being read.

**D83. `install` stays synchronous, and its stability sample blocks with `Atomics.wait`
(2026-09-22).** D81's structural refusal cannot see the case that matters most — every file present
and one still growing — and stability can: stat, wait, stat, refuse when anything moved. A direct
measurement, so unlike a content rule it cannot refuse a legitimate bundle whatever a future bundler
emits.

Waiting needs either an `install` that can await — rippling through `update`, `check`, `reinject`,
the CLI's switch, `watch.ts`, `dev` and the harness — or a synchronous block. The objection to
blocking a thread is about a process with something else to do; the engine is spawned per command,
does one job and exits, and the companion only ever sees it as a child taking a quarter of a second
longer. There is no event loop here to starve, so the conversion buys nothing and costs a wide
mechanical change across the one path this project has learned not to trust when it goes green.

**One sample gap, then refuse.** Every other answer `wholenessProblem` gives is a refusal, so a
settle loop here would be the single branch that blocks for twenty seconds and then succeeds. The
retry belongs to the caller — a person's next command, or the watcher's next poll — and both already
exist.

A quarter of a second, against the companion's two, because the questions differ: the companion is
sampling a directory it has been told changed, where the write may not have started; this is
sampling one it is about to write into, where the only question is whether a write is in flight now.
It is paid by every install, so `install` takes `wholeness` and the flow passes it down — the seam
that keeps the test suite from paying it forty times over.

**The sample can miss a write in flight on Windows (amended 2026-09-26).** Under Node 26, `statSync`
by path has gone on reporting a file's previous size and mtime while another process rewrote it,
where `fstatSync` on an open handle showed it truncated. It is kept as it is, because the writers it
could miss are accounted for: VS Code renames into place (D81) and engines take a lock (D105).
Sampling through a handle, or sampling the bytes themselves, is deferred in plan.md with its trigger.

**D87. The panel serves one React to plugins, and `install` points a plugin's imports at it
(2026-09-23).** `react`, `react/jsx-runtime`, `react-dom` and `@rigline/plugin-api/ui` are built
beside the two hooks and served from `webview/rigline/runtime/` (`RUNTIME_MODULES`), because
Rigline's own shell will render plugin
components in its tree, and a component whose hooks come from one React cannot be rendered by
another. A plugin's build leaves those imports bare, and `install` rewrites them in the entry as it
copies the plugin, to paths relative to that entry. Rewriting at install rather than resolving at
build keeps the payload's layout out of every plugin's output, so the layout can move without anybody
rebuilding, and keeps P6's contract one ES module that any bundler with an `external` list can
produce. A bare import outside the set is named in the plugin's verdict and fails at load, attributed.

The rewrite parses with es-module-lexer rather than a pattern, because a specifier-shaped string in a
comment or a string literal is exactly what a pattern would also rewrite. It is `@rigline/core`'s
first third-party runtime dependency, which D47's amendment allows, and it is pinned to an exact
version: a transitive dependency resolves on the user's machine at install time, outside the
release-age gate (D48), so a range would ship whatever was newest that day rather than what was
tested. Tier 4 packs it from the workspace's installed copy, which keeps that run offline.

React's major is part of the plugin contract: moving it is an `api` bump.

The React half of the plugin API is a subpath, `@rigline/plugin-api/ui`, not a package of its own:
every published package costs each release its own approvals, and the subpath is the pattern `ctx`
already follows — types from `plugin-api` at build time, the implementation from the panel at run
time. The root stays React-free, so core still runs it in Node, and React is an optional peer
dependency the engine's install never fetches.

**D88. Rigline owns one React root, the shell, and renders every plugin component inside it
(2026-09-23).** A plugin contributes components and never creates a root. What decides it is where
this is going: a shared menu whose entries come from several plugins, and a layout editor that wraps
plugin components in its own selection and drag state. Both need context to reach from Rigline's
tree into plugin components — choosing an entry closes the menu, focus moves across entries from
different plugins — and context never crosses roots, while a portal carries it. So the shell renders
plugin components, portalling them wherever they belong.

What that costs is isolation by construction, and an error boundary per contribution buys it back:
a render or effect error reaches the kernel through the owning plugin's error path and disables that
plugin by name, as every other failure does. Event-handler errors escape boundaries, as a DOM
listener's always have.

Rejected: a root per plugin, which isolates structurally but leaves every menu behaviour to be
rebuilt over events; a React per plugin behind a custom element, which answers independently shipped
fragments on different framework versions, where we version the contract instead (D87); and the
app's own React, which is unreachable without patching the webview bundle's body, moves when
Anthropic moves it, and puts a plugin's throw inside the app's tree (D2).

State that has to outlive a component — shared between contributions, which have no common React
parent, or caught from boot, which an effect subscribes too late for — goes in a store made in
`setup`. Everything else is ordinary React state.

**D89. The RIG menu is ordered by plugin, drawn on the app's design tokens, and drills down
(2026-09-23).** Contributions are grouped by plugin in registry order, with a divider between
plugins, and a plugin's own come in the order it called `ctx.menu`. Registry order is the answer the
codebase already gives to "in what order" (D23, D66). If users are to reorder the menu, that is a
list of plugin names, which exist already, so the API carries no ids for it. Rejected: the menu as a
zone of elements, which is the element model — an author who wants a movable entry declares an
element; and weights declared by plugins, which asks plugins that know nothing of each other to rank
themselves against each other.

`@rigline/plugin-api/ui` writes its own CSS against the app's `--app-*` custom properties, each
falling back to the `--vscode-*` variable the app aliases it to. The app's menu classes are a thin
layer over those tokens, which are defined on `html`, never minified or module-hashed, and present
in every reference bundle. Borrowing the classes was rejected: the app has four `menuItem` classes
in four modules, none has a keyboard-focus or checked state, so our CSS would sit on top of them in
a specificity fight, and the served module has no manifest to declare anchors in. A token that
disappears degrades to the theme variable it aliased, which is what theme variables alone would
have given everywhere.

The kit makes the app's look the easy path and prevents no other (2026-09-25, Leo). A plugin
chooses its own colours, including ones that fail some theme: no check could tell those from the ones
that suit it, and a plugin can draw any colour in its own element anyway. What is worth building is
making the theme's own colours easy to choose. `Pill` takes no colour yet; the RIG pill is green
because the span around it sets the pill's tokens, which is Rigline's own arrangement and not an API.

A submenu replaces the menu's contents under a back row rather than flying out beside it. The panel
is often a narrow sidebar with no room beside the menu, the diagnostics are wider than a flyout
could be, and drill-down needs none of a flyout's hover-intent machinery.

`MenuItem` guards the `onSelect` it is handed, so a throw there disables the plugin as a render
throw does, where a handler on a plugin's own element still escapes (D88).

**D90. Elements are declared beside `uses` and placed by their author; `rigRow` is the composer
box's last row, behind a submit guard (2026-09-24).** An element is a component a plugin contributes
and its author places until the user says otherwise. `elements` is top-level, beside `patches`,
because it declares contributions rather than dependencies. Each element gives a title, the
placements it may take, and a default that is one of them or `null` — so off is a choice, not an
omission. A placement's anchor is a dependency the element can go without: one this extension or
engine cannot provide is reported with the optional gaps and refuses nothing (D41), so it is not
repeated under `uses`.

An anchor slot is a node the host builds once per element and re-places at its anchor, so a portal's
target never changes and the component keeps its state when the app replaces the anchor. A zone is a
row the host places only while an element is in it.

**A slot exists only where the anchor table marks one (amended 2026-09-27, Leo).** Every singleton
was a slot, `modelPill` included, so a manifest could put an element where D54 says a decoration
makes the composer unclickable. An anchor's `slots` now lists the positions an element may take
there, and only `footerSpacer`'s `before` and `after` are marked. Any other slot is a gap like the
rest, reported and never mounted, so nothing is refused; marking one later is additive, and
`DeclaredPlacement`'s type follows the marks.

`rigRow` is kept last in the composer box (`composerBox`), under the controls and the model pill's
own row, with the footer's border above it. It was chosen by eye in a real panel over a row below
the box, which needs none of what follows. The harness read behind it:

- The fit ladder watches only the footer, so a sibling row does not move it.
- The session view observes the composer's height and re-pins the transcript, so a zone whose height
  keeps changing re-renders the panel.
- The box's background is absolutely positioned over the whole box, so the row takes
  `position: relative`.
- React appends the model pill's row after whatever is last, so the zone is moved back once each
  time stage 2 is entered.

The box is a fieldset in the composer's form, and so is the footer. A button with no type submits
the prompt, and Enter in a text field sends it; `document.createElement("button")` and React's
`<button>` both default to submit. Worse, the first such button in the footer becomes the form's
default button, so Enter in any field of the form clicks it — another element's field included,
which the harness showed. So every element renders inside a form of its own, whose controls never
belong to the composer's, and the host cancels every submission of those forms. A plain DOM mount has
no such form, so the host also cancels a submission of the app's form whose submitter, or whose
focused field, is inside a node it placed. Both in capture on `document`, before either React root
sees it; a plugin's own form submits as usual. Rejected: telling authors to type their buttons, which
needs every author to comply, where this needs nobody to.

**Amended by D122:** `rigRow` is as many rows as a person makes, and an element offering it may go
in any of them.

**D91. A person's settings are YAML, and what `add` recorded is not among them (2026-09-24,
Leo).** `~/.rigline/config.yaml` holds what a person decides: plugins switched off, and the layout
and per-plugin settings as they arrive. `~/.rigline/sources.json` holds where each plugin came from
(D49). Both were one `config.json`. The layout is the first setting people will want to write by
hand, and YAML is the easiest format to hand-edit: no quotes, no commas, and comments. A source record
— pinned version, integrity, when — is a lockfile entry that nobody edits and that `update` rewrites,
so it stays JSON in a file of its own. That is the split package.json and its lockfile make, for the
same reason. Both files remain the engine's alone (D74).

Commands edit `config.yaml` in place through `yaml`'s document API and never render it afresh, so a
person's comments, blank lines and key order survive `disable`, `enable` and `rigline layout`. The
one normalisation is spacing inside a flow collection, which `yaml` sets once for all of them: `[a,
b]`. A command that changes nothing writes nothing. `yaml` reads YAML 1.2, where `off` and `no` are
words, not booleans. It is the engine's second runtime dependency, pinned exactly as es-module-lexer
is (D87). Rejected: JSONC, which keeps comments but also keeps the braces, quotes and commas that make
hand edits fiddly.

A command that reads the settings first splits a `config.json` it finds alone: `sources` into
`sources.json`, everything else into `config.yaml`, then removes it. A `config.json` beside the new
files was written by an older engine; it is not read, and the command names it. `anchors.json` stays
JSON: it is a repair pasted from a release note, not a file anyone maintains.

**Amended by D110:** a key the engine does not read is named, and within a major a key never takes
a new kind of value.

**D92. The layout is a list per place, recording departures from the authors' defaults (2026-09-24,
Leo).** `config.yaml`'s `layout` maps a place to the elements a person has put there, in order, each
written as `plugin/element`. A place is a zone (`rigRow`), a slot spelled as every report prints it
(`before footerSpacer`), or `off`. An element in no list is where its author put it. A plugin
installed later therefore arrives at its defaults, and an author who moves a default takes along
everyone who has not moved that element. A place shows its listed elements first, then any others
that default there, in registry and manifest order. Order holds in a slot as in a zone: a listed
element's mount rank is its index less 2^20, ahead of every registry rank.

The layout is keyed by place because that is how a person reads the panel and how an editor will
show it, and because a list says it has an order. Rejected:

- One line per element, `plugin/element: place`. It is the most compact form, but its order would
  ride on key order, which a reader is taught a map lacks and which sorting the file silently changes.
- `place` beside `order`, which names an element twice when it is both moved and reordered.
- Nesting by plugin, which cannot interleave two plugins in one zone.
- A complete arrangement per zone, under which every plugin installed later appears nowhere until
  placed.

An element has one place, which settles whether it could have several. Two places would be two
copies of a component whose state diverges, and an author who wants that declares two elements. The
first list naming an element decides, and a later one is reported. An entry that does not resolve
is reported by `install` and `check`, leaves the element at its default, and stays in the file: a
place that is not one, a plugin not installed, an element not declared, or a place its element does
not offer. Its plugin may come back, and deleting a person's choice over an absence is not the
engine's call. A disabled plugin's entries are neither reported nor removed.

`install` bakes the layout into `registry.js` as written, unresolved entries included, and the
kernel resolves each element against it with `placeElement`, the function `install` reports from.
The baked layout is where a panel starts, not what it is fixed to. A layout editor will hold a
working copy, and saving writes that copy over the file's layout, warning when it overwrites a
change made since the panel loaded; merging edits from several sources is deferred. That is why the
bake keeps unresolved entries: a copy holding only what resolved would delete the rest on save.

`rigline layout place ELEMENT default` undoes a move, so undoing is the same command as moving, with
`default` as the place; `reset` empties the whole layout. `default` is a word for the command only:
in the file an element is at its default by being in no list. A command that empties a place takes
the place out, and `layout` with it when it was the last.

**Amended by D122:** rows are places, `rigRow 2` and on; and a panel edit drops the entries it cannot
resolve from the places it touches.

**D93. A layout saved in the panel reaches Node as a link to the companion, checked by one token per
Rigline home (2026-09-24, Leo).** The webview has no channel to Node, so the three candidates the
plan carried and three more were read live in an isolated VS Code driven over CDP. A person's click
on a `vscode://` link in any extension's webview is routed by VS Code itself to the named extension's
`registerUriHandler`, with nothing of Anthropic's on the path. So the panel's Save is a link to the
companion, which runs `rigline layout save` with the link's payload; the engine writes it through the
in-place edit `rigline layout order` uses and re-injects.

Rejected, each read live:

- The editor as a VS Code view in the companion. The panel can pick a change up by re-importing a
  module under a fresh query, but this puts the editor where D84 declined a settings UI, makes the
  whole editor companion-only, and gives up the in-panel working copy D92 was shaped for.
- A host patch forwarding one message type to a companion command. It works, two-way and without a
  prompt, but it inserts code, which the patch system refuses by construction (D25) and D79 tells
  readers a patch never is. Its patch-free relative, Claude Code's own `open_url` request carrying the
  same link, prompts identically and puts the payload in Claude Code's log, which records every
  inbound message verbatim.
- `localStorage`, which VS Code keys by view type: editor tabs share one and the sidebar has its own,
  so a layout saved in a tab would not show in the sidebar. The CLI cannot see it either.
- A worker posting to a listener on localhost: the browser refuses a worker script from
  `*.vscode-cdn.net`, which is not the webview's origin. And `command:` links, which Claude Code does
  not enable.

Two findings bind the implementation. A click on a `vscode:` link that does not reach VS Code's
listener on `window` — a scripted click, or one whose propagation a handler stopped — follows the
href and turns the panel into `chrome-error://`, which *Reload Webviews* does not recover; so a
capture-phase guard cancels the default action of every such click, which VS Code's listener
ignores. And a link naming an extension that is not installed makes VS Code install that id from the
Marketplace, where `rigline.rigline` is unclaimed; so `install` bakes whether an installed companion
lists `onUri`, and the panel shows the link only then.

**The id is held on the Marketplace (amended 2026-09-27).** The `rigline` publisher exists and lists
nothing, so such a link now finds nothing rather than a squatter's extension. The gate stays: a
link that installs nothing is still not a Save.

**The token keeps web pages out without fixing what the handler may do.** Once a person ticks "Do
not ask me again", a `vscode://rigline.rigline/…` link on any web page reaches the handler with no
prompt. Limiting the handler forever to what a page may do was the alternative, and declined: nobody
knows yet what the handler will be wanted for (Leo). `~/.rigline/token` holds 128 random bits,
made by the first `install` that finds none by linking a file written aside into place, which fails
when the file exists, so tools racing to make it all end with the first one's. Nothing rewrites it:
a file that does not hold a token is reported and left for a person to delete. `install` bakes it
into `registry.js`; the companion hands the payload over unread, and the engine compares the token
with the file, so every tool that saves checks against the one file. Two tokens take deleting the
file or the home, or two tools disagreeing about `RIGLINE_HOME`, which splits the config and plugins
too; a panel open across either is refused with a reason that says to reload it. A plugin can read
the token, as it can read anything the panel holds, and nothing needs it not to: it guards against
pages, not the panel. It never enters diagnostics, the copied report or `doctor`.

**The payload is the one format the save defines**: base64url JSON of `{ v, token, from, to }`,
encoded and decoded by the same functions in `plugin-api`, with `v` so a newer engine can read or
refuse by name a link from a panel an older one baked. `from` is the layout the panel's copy started
from, which tells the engine whether it is writing over a change made since (D92). The engine
refuses a payload over a size cap or of the wrong shape before reading it.

Without the companion, Save copies the `rigline layout` commands for the places the copy changed: an
`order` for each place that still lists something, and `place NAME default` for an element that left
a place now empty. Not `reset` and every place, which was the first design: no command can write
back an entry that does not resolve, so a reset would delete one the file had kept (D92). D80 holds
on that reading.

The panel learns that a save landed the only way it learns anything, by reading a file again: the
re-inject rewrites `registry.js`, and the panel re-imports it under a fresh query until its baked
layout equals the copy. A receipt file was proposed and dropped, since `registry.js` already carries
the answer (Leo). Opening the menu and Reload do the same read, so a panel picks up a layout saved
from another panel or a terminal without a webview reload. The outcome's detail, a save over a
change or a refusal and why, is the companion's notification, since only the engine knows it.

**Amended by D143:** Save is a link with no gate on an installed companion, and the Copy commands
fallback is gone. The token stays.

**D94. On a machine developing Rigline, the companion runs the engine a setting names (2026-09-25,
Leo).** Two engines claim the bytes there. `pnpm rigline` runs the checkout's; the companion runs the
one acquired into `<RIGLINE_HOME>/engine`, and re-injects with it on every extension-host start.
Nothing can tell the two apart, since the checkout carries the released version and `updateEngine`
compares for equality. And everything the companion does for the panel runs through the acquired
engine, so engine work reached through the companion, Save's `layout save` first, cannot be tried
until it is released. Removing the companion answers the first half and makes the second impossible.

`rigline.enginePath`, a companion setting, names an engine entry. Set, the companion calls neither
`updateEngine` nor `ensureEngine` and spawns that entry for every run, Show Plugins and Save. It
amends D73 and D80 for a machine that sets it. Acquisition does not change, and the wrapper is not
told: it is never run in a checkout (D69).

It is machine-scoped, so Settings Sync leaves it behind. A path that is not there fails, naming the
setting, rather than falling back to the acquired engine, which would be the silent swap this
removes. While it is set every status carries *(dev)* and names the entry in its tooltip: a stale
build is refused by `bundledDir()` already, but a checkout left behind a release would otherwise look
exactly like a current install. `vscode-setup` run from a checkout prints the line to set, and does
not write VS Code's settings itself.

Rejected:

- A record under `RIGLINE_HOME` that acquisition honours, so the wrapper obeys it too. It puts a
  precedence rule into code whose premise is that there is none, has the wrapper read a file under
  the home (D70), and changes every future VSIX's acquisition, for a need only a developer has.
- Installing the checkout as the acquired engine, packed or linked. A pack is stale at the next
  build, and either is replaced whenever the tag differs, by an older release too: between
  `pnpm release` bumping the checkout and `release:finish`. A link puts the checkout under npm's
  reify and under the `rm -rf` D73 gives as the recovery.

**Amended by D143:** `install` run from a checkout installs the checkout's companion and prints the
line, which was `vscode-setup`'s part.

**D95. Editing in place is a mode over the working copy, and it adds only the pointer (2026-09-25,
Leo).** The Layout submenu (D93) edits at one remove: an element by its title, a place by its name.
Editing in place puts a handle over each element on the panel. It is a mode, turned on from the
Layout submenu, because handles on every element all the time would be clutter, the open menu covers
the composer the elements sit in, and a mode gives empty places and a bar a moment to show. It
edits D93's working copy and nothing else, so the submenu and the handles are two views of one copy,
and leaving the mode keeps unsaved changes as closing the menu does.

A handle opens its element's moves, the items the element's row in the Layout submenu opens, as a
pop-over at the handle. That is the keyboard's whole route: the handles are one tab stop with the
arrows moving between them, and every edit is a move from a menu that already works from the
keyboard. Dragging is the pointer's route, added on top, and it changes the copy only on the drop:
moving an element out of the footer changes the footer's width, which can change its fit stage and
move every target under the pointer.

Nothing joins the app's DOM that a layout would not place anyway. The handles, the bar and the tray
of elements with nothing on screen are on the shell's `body` layer, positioned each frame from what
they cover; an element's box is measured as a range over its `form`, which is `display: contents`.
A zone some element offers is held in place for the whole mode, empty or not, so it has a box to
drop on and starting a drag never grows the composer. That is a row in the fieldset, which the fit
ladder cannot see (D90). A slot gets no placeholder: it sits in the app's own containers, and a node
in the footer is what D54 forbids, so its target is drawn on the layer.

A drop writes the whole order of the place it lands in, as Move before and Move after do, so elements
there at their default become listed. Writing less would have a drop and a move record the same
arrangement differently.

Rejected:

- Handles on hover, outside a mode. There is no moment to show an empty zone or a bar, and pointing
  at an element to use it would light up its handle.
- A keyboard drag — pick up, arrows, drop — as the ARIA pattern has it. A second scheme to design and
  test, for what the moves already do.
- Re-placing live while dragging, which moves the fit stage and the targets under the pointer.

**Amended by D122:** the zone held is every row and the next one, and rows have handles of their
own. **Amended by D128:** an element drawing nothing shows its title at its place, and the tray
holds the elements with no place on this panel.

**D96. The panel names a place by its title; the file and the CLI by its spelling (2026-09-25,
Leo).** The panel showed the file's spelling for every place — `before footerSpacer`, `rigRow` — in
its headings and its moves, and an anchor's name is not something a person placing a pill should
have to read. The panel calls them Footer, Rigline row and Off. `config.yaml` and `rigline layout`
keep the spelling, since a person editing the file reads the file's vocabulary, and a move carries
the spelling as its tooltip, which ties the two names together.

A zone's title is in `ZONES`. A slot's is in a table keyed by the place's spelling, because what a
slot is called depends on its position as well as its anchor: before the footer's spacer is the
footer, after it is beside the send button. A slot nobody has titled shows its spelling.

Rejected: a title on the anchor, which cannot say which side of it a place is.

**D97. Rigline's own controls are elements, owned by `rigline` (2026-09-25, Leo).** Edit in place
and Reload saved layout were reachable only through the RIG menu, and Edit is the one that most
needs finding. They are now two elements, `rigline/edit` and `rigline/reload`, placed by the same
layout as a plugin's: moved, ordered and switched off in the panel, in `config.yaml` or with
`rigline layout`. Each is a small pill, an R and an icon, with the action's name as its tooltip, and
both default to the Rigline row, so a fresh install shows them.

They are declared in `plugin-api` as `RIGLINE_ELEMENTS`, since the engine has to know them to check
a layout and to list them, and every list a layout resolves against — the panel's, `install`'s,
`rigline layout`'s — ends with them, so by registry order they sit after every plugin's. `rigline`
is a reserved plugin name: two owners of `rigline/edit` could not both be placed. The shell binds
them once `shell.js` has loaded, since `post.js` has no React, through the same service a plugin's
elements go through.

In the mode, Edit has a handle like every element, so Done or Escape leaves; exempting it would make
it the one element that cannot be moved in place. Reload is the menu's one action under two names,
and discards unsaved edits on one click as the menu item does.

Rejected:

- A first-party plugin carrying them. No plugin can reach the layout editor, and a `ctx` capability
  to drive it would widen the plugin API for Rigline's own use.
- Off by default. The RIG menu reaches both, but a control nobody knows about is not found there
  (Leo).

Left out: the RIG pill as an element. The same machinery would place it, but a person could then
switch off the one control that always reaches the menu.

**D98. A report is written for whoever ran the command, and ends with what they must do
(2026-09-25, Leo).** `install`, `check`, `watch` and every command that re-injects print one report.
By default it holds what the person who ran the command acts on, and `--verbose` adds what a
maintainer or plugin author reads: extension paths, harvest counts, capability notes, raw class
pairs, each host patch, the baseline, and what was written. The report ends with a fixed tail:
what to reload, then *Needs you*, last, because it is the part a person must not miss.

The reload line is decided from what the run wrote: *Reload Window* when `extension.js` changed,
*Reload Webviews* when only the payload did, and *Nothing to reload: this run changed nothing in
Claude Code* otherwise, a fact about the run rather than a claim about a window the CLI cannot see
(D82). `check` has no reload line.

The body is a line per state rather than a block per version. Versions in the same state share a
line, and a version with anchor overrides or a rolled-back patch gets its own. Refusals and gaps are
named per version under *Needs you*, which is where D43's per-version outcome now lives. `loading:`
is said once when every version loads the same set and per version when they differ, and it
retires "N plugins checked, every declaration holds": its job was that silence never means fine,
and `loading:` does that. Config notes (a layout entry that does not resolve, a disabled name not
found, a shadowed plugin) are said once, and exit 0: D92 keeps an unresolved entry on purpose, and
exiting 1 over a deliberate state would leave the companion reading *needs you* for good.

Drift is one line. `install` writes the full listing, with D45's successors, to
`~/.rigline/drift.txt` and names it: `--verbose` could not bring the listing back later, because
the baseline moves with every install and the old extension directory is gone. `check` moves
nothing, so its line points at `check --verbose`. The line carries no count, since one class sits in
several views.

**An install that finds nothing leaves the file alone (amended 2026-09-30).** It removed it, so the
file never described a run that was over. But two windows' companions install seconds apart after
one update, which D105 makes the ordinary case, and the second found nothing and removed the list the
first one's report had just named. The file's first line names the two versions it compares, so a
kept one says which update it describes.

A host patch is a verdict, as the kernel treats it: a required patch that did not apply refuses its
plugin, and an optional one is a gap. So an optional patch whose anchor Claude Code moves has every
companion reading *needs you* until an engine release repairs it, as a missing optional dependency
already does. An unreadable token file joins *Needs you*, since a person has to delete it.
**Amended by D153:** refusals and gaps that wait on a release have their own section before *Needs
you*, and nobody's companion reads *needs you* over them unless asked to.

`rigline update` injects once, at the end, after every plugin has moved and the moves are printed.
It is the engine's own `update` since D106, which places each plugin in-process and needs no signal;
before, the wrapper ran each plugin's `add` with `RIGLINE_DEFER_INJECT=1`.

Rejected:

- The drift listing under `--verbose` alone, which the next install makes unrecoverable.
- Layout problems under *Needs you* (above).
- Judging an updated plugin from `list --json` after an `add` whose re-inject exited 1. It works,
  but it leaves a report per plugin and the summary after the last tail.

**D99. The companion updates itself from the engine it runs (2026-09-25, Leo).** An installed
companion stayed whatever `vscode-setup` last put there, and so did the acquisition code frozen into
it: the engine carries the current VSIX, and nothing installed it. D76's "`rigline update` moves it"
was never built. Now, after every `start` or `moved` run, the companion asks the engine it just ran
whether it is the companion that engine carries, and when it is not, installs the carried VSIX
through `workbench.extensions.installExtension`. For a VSIX that command installs into the calling
window's profile, so each companion updates itself where it lives, in whichever editor that is, and
nothing is added to a profile or editor somebody left it out of (D80).

**The engine recognises a companion by fingerprint.** `bundle-assets` writes
`dist/bundled/rigline.vsix.json` beside the VSIX, holding its version and fingerprint: sha256 of
`extension.cjs` without its source-map line, and the manifest with keys sorted and without `version`
or VS Code's `__metadata`. The source map embeds sources with the checkout's line endings, which is
the only difference between a Windows build and a Linux one. `companion-status PATH`, a verb kept out
of the usage like `layout save`, fingerprints the companion at `PATH` alone, since every profile
shares the extensions directory and a newer directory beside it can be another profile's, and
answers JSON carrying `v`, so a companion can tell an answer it does not understand. The rule
lives in the engine, so changing it is an engine release. The version keeps tracking releases,
because the wrapper's major gate reads it.

**It installs only when that changes something.** Not at the same version, where VS Code deletes the
running companion's directory and extracts in place, silently; a mismatch there means the rule is out
of step with VS Code, and is logged. Not when the profile's `globalState` records that fingerprint as
installed already, which is what stops a reinstall at every run until extensions restart, and what
covers a second window. It never restarts anything, since that ends every Claude session in the
window (D82); VS Code shows its own restart badge and banner. A failed install is tried again at the
next run, and logged with the remedy that works in any profile, *Extensions: Install from VSIX…* with
the carried path. It says
*needs you* once per carried fingerprint and only over a green status, because some refusals, such
as an `extensions.allowed` policy, are not the person's to fix. It is skipped while
`rigline.enginePath` is set: D94 says a dev engine is never updated, and a checkout build carries the
release's version, so every build would be a same-version reinstall. `vscode-setup` stays the
developer's path.

**A major version is a manual step.** The wrapper refuses an engine of another major, so a 1.x
companion never sees a 2.x VSIX. The companion says *needs you*, naming `rigline vscode-setup`,
instead of carrying on green with the old engine.

`vscode-setup` passes `--do-not-sync`, since Settings Sync would carry the id to machines where VS
Code asks the Marketplace for it and the name is unclaimed (D93), and an update keeps the machine
scope it finds.

This amends D76: the companion moves itself, and `rigline update` never did. It amends D80 without
retiring it: a change to acquisition now reaches installed companions at the next engine release,
but a companion whose acquisition fails never reaches `companion-status`, so acquisition and this
step stay the code that must never break.

Accepted: an engine rollback downgrades the companion, since the command forces the version it is
given, and a rollback to before this leaves a companion that cannot update itself. A companion that
predates this is updated once by hand. An install through *Install from VSIX…* syncs, since the
palette cannot pass `--do-not-sync`.

Rejected:

- `rigline update` installing the VSIX. It goes through each editor's `code` CLI into the default
  profile, and nothing records where the companion lives, so it would add companions where they
  were left out and miss the profile they are in. And it never reaches somebody who uses only the
  companion, whose engine is current before they would type it.
- A notice in `install` and `check`. It matters only for companions that predate this, and it
  nags anybody who disabled theirs.
- A companion version that moves only when its bytes do. The major gate reads that version, so a
  1.x-labelled companion would refuse every 2.x engine, and it needed a committed record, a release
  step, and a workflow check that fires only after the tag is pushed.
- A level number raised by hand, which somebody has to remember.
- Comparing every companion directory rather than `PATH`'s: once one profile updated, every other
  profile's would read as current.

**Amended by D143:** self-update is the step between a person's runs, and every injecting verb
installs the carried companion wherever a profile has another, so the rejection of `rigline update`
installing the VSIX no longer holds.

**Amended by D144:** the fingerprint carries the version's major, and self-update no longer
installs: the companion's look makes every profile current, the running one included.

**D100. The companion goes into every profile that has Claude Code, and is added wherever it is
missing (2026-09-25, Leo).** Each profile carries its own extensions, so a companion installed into
one is absent from a window bound to another. That window has no Save and no status, and a Claude
Code update in that profile stays vanilla until some companion window happens to run. Nobody can see
why: they switched repo, and Rigline stopped working.

**Profiles are read from VS Code's own files.** Nothing lists them. The CLI has no verb for it, the
extension API has no profile API, and the CLI's own `--profile` looks the name up in
`userDataProfiles` in `<userData>/User/globalStorage/storage.json`. A profile's extensions are in
`User/profiles/<location>/extensions.json`, and the default profile's are in
`<extensionsDir>/extensions.json`. A profile with `useDefaultFlags.extensions` uses the default's.
Rigline reads these files and writes only through the editor's CLI. The line companion.md drew,
against patching VS Code's state, still holds. What it declined, inferring profiles from
`storage.json`, is now done. A file or key that cannot be read falls back to the default profile,
and the report says so. A misread name does no harm: for extension commands the CLI refuses an
unknown profile rather than creating one.

**`vscode-setup` installs into every profile that has Claude Code or the companion, and every look
adds the companion wherever it is missing.** The rule reads only VS Code's current state. A profile
with Claude Code and no companion gets one, unless `config.yaml` says otherwise, so there is no
record and nothing to migrate. An editor gets additions only while the companion is in at least one
of its profiles. That answers whether this person wanted the companion at all, and it means
additions never cross editors.

There are two looks. The companion's comes after self-update on every `start` and `moved` run, for
its own editor. `rigline update`'s covers every editor on `PATH`, and an engine too old for the verb
says nothing.

The companion knows its editor exactly:

- The user-data directory comes from `globalStorageUri`, which is always the default profile's, so
  it names the directory and not the profile.
- The extensions directory is the parent of its own path.
- The CLI is `process.execPath` running `<appRoot>/out/cli.js` with `ELECTRON_RUN_AS_NODE`, which is
  what the `code` shim runs.

The terminal finds the directories from a table per editor. A portable install or a custom
`--user-data-dir` falls outside that table.

**The companion is managed through Rigline.** An uninstall from the Extensions view is undone at the
next look. Disable sticks, because VS Code keeps the disabled list outside `extensions.json`. In
`config.yaml`:

- `companion.skipProfiles` names profiles to leave alone.
- `companion.everyProfile: false` restores the old behaviour: the default profile or the one
  `--profile` names, and no additions.

`vscode-setup --remove --profile NAME` adds the name to the list, and `--profile NAME` takes it off,
as `disable` and `enable` do. `--remove` alone takes the companion out of every profile, which also
stops additions (D80).

**A VSIX install re-extracts the shared directory every time,** into any profile, with or without
`--force`. So adding the companion to one profile rewrites the directory another profile's running
companion was loaded from. With identical bytes that is harmless, read live: the install succeeds on
Windows and the running window does nothing. An addition therefore refuses when the directory at the
carried version holds a different build, which is D99's case. It also leaves out `--force`, which
permits only a downgrade. When a window of the target profile is open, the companion starts in it
at once, without a restart.

**Additions are skipped while `rigline.enginePath` is set.** A companion added by a checkout engine
would start without the setting and re-inject with the released engine (D94). The setting stays per
profile. A development setup kept apart from a release one needs a second VS Code instance with its
own `--extensions-dir`, because every profile shares Claude Code's directories and `install` injects
every version.

`doctor` does not report profiles. Their names are the person's, and D53 keeps the report to files
Rigline wrote.

This amends D99. "Nothing is added to a profile or editor somebody left it out of" now means left
out through Rigline. D99 rejected `rigline update` installing the VSIX, and that rejection no longer
holds for adding a companion, now that the profiles can be read. Moving an existing companion stays
self-update's job.

Rejected:

- Adding the companion only when Claude Code arrives in a profile, which would leave an uninstall
  by hand alone. It needs a record of the last look, a migration case, and bookkeeping for failed
  installs, all for a case Disable already covers.
- Asking the CLI for membership with `--list-extensions --profile`. It is public, but it starts
  Electron once per profile at every companion start, and it reads the same file.
- An `enginePath` shared across profiles. No setting scope an extension can declare is both shared
  across profiles and kept out of Settings Sync.

**Amended by D143:** no `skipProfiles` or `everyProfile`, no refusal to add over a different build,
and no gate on the companion being in the editor already: a person's verb and the companion's look
both add it wherever a profile has Claude Code.

**Amended by D144:** the companion's look replaces a companion that is not the carried build as well
as adding one, never at the carried version, under `companion.lock`.

**D101. Every harvest pattern reads a string in any of the three quotes (2026-09-25, Leo).** Which
quote a string is written in is the minifier's choice, not the extension's. Claude Code's bundler
writes `"`. Rolldown's writes plain strings as template literals, even with compression off. Put
through Rolldown's minifier, 2.1.280 fails every layer at once, with no class module, no outbound
request and no renderer descriptor. With each pattern's `"` widened to `["'`]`, the same bundle
harvests identically in every view but one.

So a pattern that matches a quote matches all three, without a backreference. What sits between the
quotes is limited to identifier and class-name characters, so a mismatched pair finds nothing a
matched pair would not, and the capture groups keep their numbers. The brace walkers already skip
strings in all three.

The exception is `classes.reused`, because a compressor legitimately changes it. It folds
`c?F(A,{className:x}):F(B,{className:x})` into `F(c?A:B,{className:x})`: one slot, which is then
counted once instead of twice. A site count is syntactic (D7), and a different compressor writes
different syntax.

`minifier.test.ts` holds every view to the original under Rolldown. In CI it runs the synthetic
fixture through Rolldown's printer. Where the corpus is present, it also runs every corpus version
through the full minifier.

Rejected: normalising the bundle's strings before harvesting. Doing that safely needs a tokeniser
that understands template interpolation and regex literals, and all it would buy is what a character
class already does.

**D102. A React literal gone from the bundle refuses the transcript's plugins, not the install
(2026-09-25, Leo).** This amends D11. Before, a missing literal failed the harvest, which stopped
`install` at that version and left Claude Code there with no Rigline at all. That fits a layer whose
regex has drifted, where every table built from it would be wrong. It does not fit a React change,
where the extension has moved and only one capability rests on what moved. The host reads nothing
from `tables.react`, the mount service falls back to a document observer when no renderer injects,
and Rigline's own UI runs on its own React (D88).

So the rule D27 applies to every other identifier applies here too. `harvestReact` returns what is
missing as `react.missing`, one `{ needs, breaks }` each. The transcript's switch contract turns each
into a gap, so a plugin requiring `transcript` is refused by name, at install and at load, and one
declaring it under `uses.optional` goes without (D41). D11's purpose is kept: the transcript is never
silently empty, because the refusal says what is gone.

`decorateTranscript` on a declaration the tables cannot serve now registers nothing, rather than
throwing. Only an optional declaration reaches it, and throwing disabled a plugin that D41 says should
go without. It did the same, with a message blaming the renderer, when `transcriptRow` did not
resolve. The throw stays for the one case the tables cannot foresee, which is no renderer injecting.

The corpus tests assert that `missing` is empty on every version, so a literal that stops holding
still fails loudly here, where it can be fixed, rather than in a user's install.

Rejected: keeping the block, and shipping a fix in each release in which React moves something.
Until that release ships, every plugin on that version is lost for the sake of one.

**D103. A row's fiber is read off the element by the `__reactFiber$` prefix, on every React major
(2026-09-25, Leo).** The host used to take `findFiberByHostInstance` from the internals react-dom
injects into the devtools hook, and the React layer asserted that literal. React 19 no longer passes
it: react-dom 19.3.0's internals are `bundleType`, `version`, `rendererPackageName`,
`currentDispatcherRef` and `reconcilerVersion`. So on the day Claude Code ships React 19, `fiberFor`
would return null for every row.

On React 18 the two lookups are the same read. In every corpus version, `findFiberByHostInstance`
is React's `getClosestInstanceFromNode`, and its first statement returns
`element["__reactFiber$" + suffix]` when that is set. The two differ only for an element React did
not create. There the function walks up the DOM and returns the nearest owned ancestor's fiber,
while the key read returns null, which is what `fiberFor` has always promised. So `fiberFor` finds
the element's own key starting with `__reactFiber$` and returns its value, and the React layer
asserts that prefix instead. The prefix is once per bundle in every corpus version and in react-dom
19.3.0. An element carries only the keys of the renderer that created it, so the prefix also finds
the right renderer while Rigline's own React 19 shares the page.

The layer's view becomes `renderer`, react-dom's version. The asserted names never differ between
two scans by the same Rigline, so a diff of them only ever reported Rigline's own edits as the
extension's. This change would have been the first to do so. The version is the React fact that does
change between extension versions, and it makes the drift report name the day React moves. The
switch itself reports the React layer as moved, once, on each machine's first install after
upgrading.

Rejected:

- Keeping `findFiberByHostInstance` and falling back to the key. On 18 they are the same read, and
  the path that must work after the move would run nowhere until the move.
- Asserting `findFiberByHostInstance` only below React 19, which is a version matrix inside the
  harvest.
- Binding the key to the app's renderer through the suffix on its root's `__reactContainer$`. The
  prefix already finds the owning renderer, and binding asserts another internal.
- An element-to-fiber map built by walking each commit. Commits fire once per streamed token.

**The fiber on the element can be the stale one (amended 2026-09-26).** React keeps two fibers per
element and writes `__reactFiber$` only when it creates the element. So a row reused for another
message (D22) can hand back the stale half, whose `.return` parents still carry the
old message. A harness case read it: an assistant record superseding the one at index 1 left the
row showing the new message and the host reporting the old uuid, and so the old time (P5). It lasts
until the row renders again, and by the bundle's code the 600-row cap evicts from the front, so up
to 2.1.284, which keys rows by index, a long session reuses every row on each new message. The element's `__reactProps$` does not tell the halves apart: the
div's own props had not changed, so React never rewrote them. So `rowIdentity` reads `alternate`
too, and where the halves disagree takes the one whose root its `FiberRoot` calls current, React's
own test, or neither when that does not settle it. The React layer asserts `alternate` and
`stateNode`, because without `alternate` the host would fall back to the stale read in silence.

**D104. A refusal belongs to one version (2026-09-25, Leo).** `install` refuses a version in two
ways: the directory is still being written (D81), or Rigline cannot read its bundle, which is a
`HarvestError`. Both were throws, and nothing between them and the command caught them. `update`
takes versions oldest first, so a new version Rigline could not read left the older ones injected,
but ended the run in a stack trace: no report, no reload advice, no baseline, and nothing naming the
version. An older version that could not be read stopped every newer one. `check` reported nothing
at all. And `install` wrote the payload before it harvested, so a version an earlier run had injected
got a new `pre.js` beside its old tables.

This narrows D27. It is D4 applied to failure: each version is patched with its own tables, so one
version's bundle says nothing about another's.

- `install` harvests before anything is written, straight after settling the backup. A refused
  version is left as it was. The settle is the only write before the harvest, and it leaves the
  bundle as it was or vanilla, never half-injected. A version injected by an earlier run keeps that
  injection whole, with its old payload and tables still agreeing with each other.
- `update` and `check` catch those two refusals per version, and nothing else. The unfinished one is
  `UnfinishedExtensionError`, a `UserError`, so "payload is missing", which is Rigline's own build
  failing, still stops the run. Any other exception is a bug and keeps its stack.
- A refused version is reported under *Needs you* with its reason, so the exit code is 1. The
  companion then shows *needs you* and still makes its reload decision for the rest. (Amended by
  D153: one Rigline cannot read waits on a release, still at exit 1 where it was left without
  Rigline.)
- The baseline and `generated.ts` move only to the newest installed version, and stay put while it
  is refused. Moving them to the newest *readable* version would send an author's committed file
  backwards.
- The CLI's watcher treats a listing as dealt with only after a run that left nothing unfinished,
  as the companion already does (D81). An unreadable version is not retried, because nothing changes
  until Rigline does.

Rejected:

- Splitting `settleWebviewBackup` into a decision and a write, so a refused version is byte-for-byte
  untouched. That is machinery for a rare case inside a rare case.
- Catching every `UserError` per version. That would turn Rigline's own broken build into the same
  line printed once per version.

**A damaged directory and a filesystem error are that version's refusal too** (amended 2026-09-29).
A version with a file missing, empty or unreadable ended `check` and `status` in a stack trace, and
a write the filesystem refused ended `install` and skipped every later version. Since VS Code renames
a version into place whole (D81), a missing file means damage or a delete that did not finish, never
an update in progress, and "try again" never came true. Both are refused per version now: `damaged`
says what the directory is and what mends it, and `filesystem` carries Node's own message. The
watcher retries `filesystem` as it retries `unfinished`, and not `damaged`. `restore` passes over a
directory holding nothing of Rigline's instead of failing it. Any other exception keeps its stack.

**D105. One engine injects at a time (2026-09-25, Leo).** This amends D80, which left injection
outside any lock because rebuild-from-backup is idempotent. The bytes still are, but D83's stability
sample came after that reasoning, and it cannot tell who is writing. Read live on 2.1.282: two
windows' companions each ran the engine after the update, one engine's host-patch write landed
inside the other's quarter-second sample, and that engine refused the version as still being
written. So with two windows open, every Claude Code update gave every window but one a false
*needs you*, and those windows lost D85's *ready to restart*.

Worse is possible. Read on Windows while building this: `statSync` by path went on reporting a
file's previous size and mtime while another process was part-way through rewriting it, so the
sample can pass during the other engine's write. The first injection of a version rewrites
`webview/index.js`, and an engine that reads it half-written after the other has made the backup
takes D81's branch for a live bundle unrelated to its backup: the fragment becomes `index.js.orig`.
The lock rules that out between engines. The lag itself is deferred in plan.md (D83).

So the engine holds `<RIGLINE_HOME>/inject.lock` across every run that injects, checks or restores.

- **Where.** `update` and `check` take it around the whole loop over versions, since the sample has
  to happen inside it, and read the extension listing inside it, since a wait is time for the
  listing to change. That covers `install`, every verb that re-injects, and `watch`. `dev`'s install
  loop and `restore` take it in the command layer.
- **`check` too.** It writes nothing, but a bundle read mid-write is reported as unreadable (D104),
  and a second's wait is cheaper than a wrong answer.
- **Not the home lock.** That one is held across an npm install, and sharing it would make an
  injection wait on a download.
- **The home lock's rules**, copied into core because the wrapper does not depend on core, and
  synchronous because `install` is (D83): `wx`, the holder's pid, start time and command written
  into the file, and a lock taken only when its process is gone and it is old.
- **Old is fifteen seconds**, sized to a run and not to an npm install. On the corpus one version
  injects from vanilla in 1.7 s and refreshes in 0.6 s, and all six from vanilla take 10.5 s. A
  waiter gives up after thirty, so an engine killed mid-run is always taken over inside the wait.
  Giving up refuses the whole run, naming the holder. The wait is printed on stderr as it starts,
  which the companion pipes into its output channel.
- **A lock whose file cannot be read is judged by the file's age.** The commonest unreadable lock is
  a holder between its create and its write, and this lock is contended at one instant by design:
  on release, every waiter's next poll races for it. The home lock took an unreadable lock at once,
  and now has the same rule, so the two copies stay one set of rules.
- **A lock held ten minutes is taken whatever its pid says (amended 2026-09-29, W36).** Windows
  reuses pids quickly, so a crashed holder's pid can come back as some other process and pin the
  lock for good. Ten minutes is past any real hold of either lock, and the price of a reused pid
  falls to the runs inside those ten minutes, each refused after its wait, naming the holder.

The second engine then runs after the first, its sample sees nothing moving, and every version reads
*already current*. It exits 0, and its window reaches *ready to restart*, because the companion's
stamps either side of the run differ by the first engine's writes.

Engines with different `RIGLINE_HOME`s do not see each other's lock. Every default path shares one
home, so this is recorded and not solved.

Rejected:

- The companion retrying a run refused as still being written. It treats the symptom, it needs an
  exit code that says "transient", which is the engine protocol still undesigned, and a
  `rigline install` typed in a terminal, or the CLI's watcher, would still race a companion.
- Leaving Rigline's own files out of the sample. Rigline writes `extension.js` and
  `webview/index.js`, the two whose half-written state D81 exists to catch.
- Electing one companion to react. That is a lock by another name, at a layer that covers only
  companions.

**Amended by D144:** a second lock, `companion.lock`, async and never held across an injection, for
every writer of a companion.

**D106. The wrapper installs the engine and hands everything else to it (2026-09-26, Leo).** D70 put
the remote half of `add` and all of `update` in the wrapper on D49's premise that "the wrapper is
routinely newer than the engine". The companion reversed that. It moves the engine at every window
start, so the engine is the one that stays current, while nothing updates the wrapper: `npm i -g
rigline` puts one on disk and it stays, so a wrapper can be as old as the major. A wrapper can fall
behind only in the verbs it does itself, where it was the engine's client — parsing `list --json`,
handing `add` a source record, setting `RIGLINE_DEFER_INJECT` — and those were also where a new
feature, such as a git source, would have needed a new wrapper. So it keeps none but installing the
engine.

- **`update`** moves the engine, prints what it did, and runs the engine's own `update` with every
  other argument as typed. `--tag` is the wrapper's, and `--now` is read by both. The engine moves
  each plugin from npm, adds the companion where it is missing (D100), and runs one install whether
  or not anything moved: the wrapper may just have moved it, and an install that changes nothing
  writes nothing. The exit code is the engine's, or 1 when the engine could not move.
- **`add`** is forwarded whole. The engine resolves, applies the age gate, fetches, checks the
  integrity hash, reads the archive through the reader that refuses (D57), stages it and adds it.
- **The contract** between a wrapper and an engine is the package name, the `rigline-engine` bin in
  its manifest, and argv. None of it needs to change within a major, so the 1.0.0 wrapper is the
  shape for the whole of 1.x ([architecture.md](architecture.md)).
- **The notice.** All four packages release together at one version (D60) and the engine on disk is
  kept current, so an installed engine newer than the wrapper means a wrapper at the engine's version
  exists. The wrapper already reads that manifest, so the check is a comparison: one line on stderr
  before the engine starts, so the report's tail stays last (D98), and in `--version`. It is printed
  and never run, and nothing asks the registry, since D69 keeps `--version` offline and D73 declines
  background checks.
- **An engine from before this** runs `update` as a refusal. A wrapper moves the engine first, so it
  meets one only when that failed or `--tag` named an older line, and then it says so and exits 1.
  The test is a version: older than the wrapper, and at or below `1.0.0-alpha.12`. The first half is
  there because a build between releases carries the last release's version.
- **Removed:** `add --source` and `RIGLINE_DEFER_INJECT`, which existed only for a wrapper that
  fetches, so an alpha wrapper's `update` and its `add` from npm fail on `--source`.
  `companion-profiles` stays, for the companion, and `list --json` stays as a person's.

Costs. The registry resolve and the age gate exist twice, the engine's for plugins in
`packages/core/src/plugins/npm.ts` and the wrapper's for the engine in `packages/cli/src/registry.ts`,
held together by a test that feeds both the same packuments. The engine reaches the network on `add`
and `update`, both of which a person asked for. A change to plugin fetching ships on the engine's
cadence, which the companion applies at the next window start once the release is a day old, so
fixes arrive sooner and so do regressions — the trade the engine already makes for injection, which
is the riskier code. Not a cost: the split was never a privilege boundary. Both run as the same user,
and what protects a machine from a hostile tarball is the reader's refusals, which moved intact.

This amends D69, whose wrapper owned `update` and the remote half of `add`; D70, whose container is
now the engine's to vet too; D49's amendment, whose premise this reverses; D74, where `list --json`
is no longer load-bearing; and D98, whose `RIGLINE_DEFER_INJECT` is gone.

Rejected:

- A minimum wrapper version in the engine's manifest, which `update` would read before downloading.
  Sound, and unneeded once the wrapper is nobody's client; it is the answer only if the wrapper grows
  work of its own again. The companion must never apply one: it would compare its own version, which
  moves only by self-update from the engine it would be refusing (D99).
- The companion updating the wrapper. The global prefix is the person's, and every reason D73 put the
  engine under `RIGLINE_HOME` returns: rights to write there, which package manager installed it,
  and a volta or pnpm shim shadowing a second copy on `PATH`. It would also be the one write the
  companion makes outside Rigline's home and its own directory.

**D110. What a later 1.x hands this engine is named or refused, and `--json` is a contract
(2026-09-27, Leo).** 1.0.0 is the oldest engine and wrapper that will ever meet a `config.yaml` or an
invocation written for a later 1.x, and the oldest whose output a script reads. Whatever it accepts
in silence now, it accepts for the major.

- **`config.yaml`.** A new setting is always a new key, and an existing key never takes a new kind of
  value, since a value this engine cannot read stops the run. A key it does not read is named under
  *Needs you* wherever an install or a check reports: a typo looks exactly like a setting from a
  later Rigline, and either wants a person. The file is read once, before any version is touched,
  and handed to each version's install, so a malformed one stops the run with nothing written. It
  used to throw after the first version's payload had landed. A layout place it cannot read is named
  the same way (amended 2026-09-29): it is a typo or a place a later Rigline added, and the elements
  under it would otherwise go quietly back to their defaults.
- **Every verb parses strictly.** `status` and `restore` took any arguments, so a later
  `restore --ext DIR` would have restored every version on 1.0 and exited 0. A later 1.x accepts
  every invocation an earlier one did, so neither could have become strict after 1.0. An argument a
  verb refuses is a line and exit 1, not a stack trace.
- **`list --json`** is `{ "v": 1, "plugins": [...] }`, projected from the listing rather than being
  it, so the listing can change and the contract cannot. `origin` is a role, `bundled`, `home` or
  `checkout`, with the path in `dir`. `source` is what a person needs of the record: its kind, and
  for npm the name, version and tag; `integrity` and `addedAt` stay in `sources.json`. `can` and a
  patch's `why` are wording. `origin` and `source.kind` may gain values. [stability.md](stability.md)
  lists the fields.
- **`--json` is JSON alone on stdout.** Everything else Rigline says goes to stderr, the wrapper's
  first-run line included, which made the first `list --json` on a machine not JSON.

The cost is that a later setting which restricts Rigline cannot count on an older engine honouring
it: the older engine names it and carries on. This amends D74, whose `list --json` was the listing
itself, and D91.

Rejected: ignoring an unknown key in silence, which is also what a typo gets.

**D111. `restore` holds until a person puts Rigline back, and needs no backup to take the loader
out (2026-09-27, Leo).** `restore` is the recovery from a blank panel and the whole of D77's
standing offer, and it failed to recover three ways.

- **The companion put Rigline back.** `restore` ends by asking for a reload, and the reload starts
  the companion, whose `install` re-injected whatever had blanked the panel. Since D100 the
  companion is in every profile with Claude Code, so the recovery lasted one reload. Now `restore`
  leaves `<RIGLINE_HOME>/restored`, and the companion runs `install --companion`, which injects
  nothing while the mark is there, says why, and exits 1: to the companion that means only that a
  person is wanted (D82). `layout save`, which only the companion runs, saves and does not inject.
  Every injection a person runs takes the mark away and says so: `install`, each command that
  re-injects, `watch` and `dev`, but not `install --ext` (D118). The mark is written and read under
  the injection lock, so a
  companion install that waited on a `restore` finds it. `--companion` is part of what the
  companion relies on, for the major.
- **No backup blanked a working panel.** An injection is exactly `PRE + original + POST`, so the
  original is the live bytes less Rigline's two lines. `install` with no backup took the live bytes
  as pristine even when they carried the loader, and injected over them. `restore` with no backup
  deleted `webview/rigline` while the bundle still imported it. Now both take Rigline's lines out
  wherever a backup is missing or carries them, and `restore` removes the payload only when the
  bundle it leaves no longer imports it. With no backup and nothing of Rigline's in the bundle,
  `restore` calls the version restored, which it is for every version Rigline never injected.
- **One directory stopped the rest.** A directory that is not an extension, such as one VS Code did
  not finish deleting, is now reported as not restored, and the rest are restored, as `install`
  does (D104).

This amends D38. Rejected:

- `restore` uninstalling the companion, which is heavier, and makes putting Rigline back two
  commands.
- Restoring only where no profile has the companion. Profiles share Claude Code's directories, and a
  companion in any profile injects every version, so it comes to restoring nothing while a companion
  is installed anywhere, and a blank panel waits on removing it.
- `restore` naming the profiles that hold the companion. It reads VS Code's profile tables on the one
  path that must depend on nothing but Node and the extension's directories.

**Extended by D143:** while the mark is there the engine offers a companion nothing, and `uninstall`
is what removes the companion.

**D112. What stability.md claims is what the code keeps (2026-09-27, Leo).** Read against the code,
the promise claimed more than the code kept in places and less in others. It now says:

- **Degrading is not refusing.** Something declared as required and gone refuses its plugin.
  Something declared optional (D41), or a place for an element (D90), costs only itself, and so does
  an anchor under `uses.optional` or in `placements` that an older engine does not know. A field
  read is never declared (D10), so one that goes reads as `undefined`.
- **Types grow by members and union values**, not only by optional fields, so a plugin handles a
  value it does not know. Implementing Rigline's interfaces yourself is not covered.
- **React's stable API** is what the served major keeps; its `unstable_*` exports and internals are
  not. This amends D87.
- **Kept, and now listed:** the layout's own words, `sources.json` read forward (D49),
  `$RIGLINE_HOME`, the companion's command and settings, the two `.orig` backups the README gives as
  the manual undo, and `rigline --version`. **Named as not kept:** `@rigline/core`'s JavaScript
  exports.
- **Between the pieces**, four more hold for the major: the Save link's address, `registry.js`'s
  `layout` export, `.lock`'s contents and staleness rule, and `over a change` in `layout save`'s
  first line ([architecture.md](architecture.md)).

Two changes came with it. `install --payload` is removed: nothing passed it, and hidden it would have
been a flag that is neither a person's nor one piece's to another. And the companion's VS Code floor
is the `@types/vscode` version it is compiled against, derived in `build-manifest.mjs`: `^1.75.0`
claimed editors where acquisition, which needs a global `fetch`, cannot run before 1.82.

Rejected: hiding `install --payload`, which keeps a flag nobody uses.

**D113. What an install leaves in a version VS Code deleted is Rigline's, and `install` removes it
(2026-09-28, Leo).** VS Code deleted a superseded version while an install was part-way into it.
`install` harvests the bundles, makes `webview/rigline/` with a recursive `mkdir`, writes the
payload, and only then reads `extension.js`. A delete landing between the harvest and the `mkdir`
gets the version's directory made again, the payload written into it, and the version refused
(D104) for the `extension.js` that is gone. What is left is named as a Claude Code version and holds
nothing of Anthropic's. VS Code no longer lists it, so it never deletes it again, and every install
after it, the companion's at every window start included, named it under *Needs you* as a directory
still being written.

A directory named as a version whose only entry is `webview`, whose only entry is `rigline`, is such
a leftover. Every listing passes over it, and `install` and `restore` remove it under the injection
lock, `install` saying so under `--verbose` and `restore` in its report. Anything more in the
directory keeps D81's handling. Removing it heals the state whatever made it: this race, a crash, or
a delete that failed on a file a window held open.

Rejected: making each `mkdir` below the version directory non-recursive, so the race cannot recreate
it. That narrows the window without closing it, since a delete can still land between two writes,
and the removal makes it unnecessary.

**A version gone by the time it fails is not a refused version (amended 2026-12-15).** The removal
healed the disk, and the run that lost the race still reported the version under *Needs you*, so its
window's status item asked for a person until it reloaded. VS Code deletes superseded versions as it
starts, which is when every window's companion installs, so on a machine with several windows most
updates did it. Read in one machine's companion logs, 2026-12-09 to 2026-12-15, it wore three of
D104's refusals: *still being written*, *damaged* and *the filesystem refused*.

VS Code renames the directory to `<name>.<hash>.vsctmp` whole and then deletes that
(`deleteExtensionFromLocation`, read in 1.150.0's `sharedProcessMain.js`). So a deleted version's
directory is either not there or a leftover, and `install` and `check` ask that of any version that
fails before asking what the failure was, and drop it from the report. The order matters: a delete
landing part-way through reading the bundles throws an error that is no refusal, which would end the
run before the newer version's turn. A directory named with `--ext` is reported whatever became of
it. `install` removes leftovers after its loop, so one it has just made goes too.

`.vsctmp` ends a name that still starts as a version's does, so core's listing and the companion's
both pass over it. The companion had been counting one as an installed version, and by its code one
appearing while it watched was an arrival: an install, and *ready to restart*, about a version on its
way out.

Rejected: skipping a version VS Code has marked in `.obsolete`. The mark comes at the update and the
delete at a later start, and until then an open window is still running that version (D4).

**D114. What Rigline writes into an extension is whole or not there, and an unfinished write from
before is recognised (2026-09-29).** A write cut short — the engine killed, the machine off — left a
truncated bundle or backup, and the settle then made it worse. A truncated injection shares no
relation with the backup, so it became the new backup. A truncated first backup is contained in the
live bundle, so it was taken for the pristine half of a foreign patch and written over Claude Code's
bundle. `restore` then reported success over either.

Every write into an extension directory now goes to a temporary file beside its target and is
renamed over it, retried briefly on Windows, where a scanner can hold a new file for a moment. So
does every file a later run reads back: `config.yaml`, `sources.json`, `baseline.json`, `drift.txt`
and the `generated.ts` an install rewrites. A `baseline.json` that still cannot be read is taken as
absent and noted, since it is bookkeeping stability.md does not keep and the next install replaces
it; a `generated.ts` is somebody's committed file, and one that cannot be read still stops the run.
The
settle, and `restore` for the second, recognise the two shapes an earlier engine's write can have
left:

- **Live bytes that are a strict prefix of the injection, or of the backup**, are an injection or a
  rollback cut short, and are put back from the backup.
- **A backup that is a strict prefix of the loader-free live bytes** is a first backup cut short, and
  is rewritten from them. It is checked before the rollback of a foreign patch, which would otherwise
  take it.

Accepted: the second rule takes a foreign patch that only appends to the bundle as part of its
pristine bytes, so `restore` would keep that patch. None has been seen, and the alternative is a
truncated backup written over the extension.

**D115. What exit 1 promises (2026-09-29, Leo).** stability.md promised exit 1 whenever something
needs you. The reports — `list`, `status`, `doctor`, `diff` and a bare `layout` — always exit 0,
`check` exited 0 over a version that was not injected, and `update` exited 0 having failed to add
the companion. So there are two kinds, and stability.md names them. The commands that change or
check the install exit 1 when something needs you. The reports exit 0 whenever they produced their
report: a script reads a report's output, and failing to report is the only failure a report has.

`check` counts a version not injected as needing you, unless a `restore` is holding Rigline out
(D111), which it says instead, with 0: a person who ran `restore` meant it. `update` counts a failed
companion addition. Both land before 1.0, since moving an exit status to 1 is a tightening no 1.x
can make afterwards.

**Amended by D143:** in 2.0, `install` and every injecting verb exit 1 where a profile's companion
could not be made current.

**Amended by D153:** what waits on a release no longer needs you, so it exits 0.

**D116. A move of the engine is held to the Node that would run it (2026-09-29, Leo).** A minor
release may drop a Node version (stability.md), and nothing read an engine's `engines.node` before
moving to it. So a 1.0 wrapper or companion would move to an engine its Node cannot run, and a
companion, which updates itself by asking the engine (D99), would then be stranded for good. Only
1.0's acquisition code can prevent it: nothing updates the wrapper, and a stranded companion never
runs newer acquisition code. `updateEngine` reads `engines.node` from the packument it already
fetches, and withholds a move the running Node falls below, as the release-age gate withholds one
(D48), naming the floor and the Node. The wrapper's Node is its own process; the companion's is the
one it found and asked what it is.

Three things differ from the age gate. It is checked first, since waiting does not mend it. It needs
you: `update` exits 1 over it (D115), and the companion says *needs you* rather than carrying on
green, as it does over a major it cannot follow (D99). And as with the age gate, a first run is not
held: there is nothing to stay on, and an engine installed below its floor refuses at start with the
same sentence, which the install would only have said sooner. Only a `>=MAJOR.MINOR.PATCH` range is
read, as the engine's own start check reads one; any other is let through rather than guessed at.

**D117. What a person breaks by hand in Rigline's own files is unsupported (2026-09-29, Leo).**
W14 asked `restore` to reverse a host patch whose `extension.js.orig` had gone, working from the
manifests baked into the payload. Rigline cannot lose that backup: it is written before the patch
lands, atomically, and nothing of Rigline's deletes one. Only a person or another tool can, and what
can be done by hand is unbounded, so handling it covers only the cases somebody thought of. This one
would also have been wrong: with no backup, a reversal cannot tell a lost backup from a Claude Code
build that ships the replaced bytes itself, and would write the old bytes into that build.

So Rigline recovers from its own failures, such as a write cut short (D114) or a version VS Code
deleted under an install (D113), and meets whatever a person writes into the files it tells them to
edit — `config.yaml`, `anchors.json`, a plugin's `rigline.json` — with a sentence. The rest is
Rigline's: the backups, the payload, `baseline.json`, `sources.json`. What a person deletes or edits
there is neither detected nor repaired, and reinstalling Claude Code, then running `install`, is the
way back.

**D118. A directory named with `--ext` is all an install touches (2026-09-29, Leo).** `install --ext
DIR` injected DIR alone, then kept the bookkeeping of a full install: it recorded DIR's harvest as
the baseline, with `drift.txt`, rewrote a `generated.ts` in the working directory from it, and took
`restore`'s mark away with "this puts it back". DIR is usually a copy, since that is what a test or
a rehearsal against somebody else's bundle points at. So the next install reported drift against a
version nobody had installed, a checkout's committed `generated.ts` moved to the copy's version, and
at the next window start the companion put Rigline back into an extension a person had restored.

With `--ext`, `install` still reads the baseline and reports what moved, and writes none of the
three. The mark stays, and the report says Rigline is still out. This narrows D111: an injection
that names its directory is not the one that puts Rigline back.

**D119. Diagnostics is the host's; the probe is its experiments (2026-09-30, Leo).** The pill's
failing count is the host's and always on screen (D64), and the only thing that showed the lines
behind it was the probe's menu entry, a plugin D72 lets a person switch off. With the probe off,
refused, failing its import or shadowed by a fork, the pill counted what nothing could show, and
Copy report, half of every bug report (D53), went with it. Refusing `disable probe` would have
closed none of those, and switching the probe off is the one way to shed what it costs a panel: a
copy of every `request` for its tap, a transcript sweep on every commit for its decorator, two
rewriters on every `rename_tab`.

The probe was two things. The viewer read `globalThis.__rigline` directly, as nothing else may, and
used nothing a manifest could declare; the experiments are what D72 keeps it a plugin for. So the
viewer is the shell's: *Diagnostics* is Rigline's own menu entry, before Layout, drawn from the one
run a second that sets the pill's count, so the two cannot disagree and an open menu adds no second
run. Copy report reads the bridge's diagnostics as host code. The probe keeps its tap, its rewriters
and its decorator, reads nothing off the bridge, and stays switchable.

Its *rewrite bookkeeping* check went with the viewer. It was a reading of host state rather than an
experiment, which is D63's own test, and the rewrite records are in the report now, for every plugin.

**D120. The host may ask the extension for what the panel already asks for (2026-10-06, Leo).** D21
put general emit out of scope so that no plugin could invent a type, a field value or an envelope.
That is a property of plugins, and it survives the host sending a request of its own, so long as:

- the request only reads: nothing that writes, launches a process or reaches the model, and never
  `io_message`;
- its type is one the app sends, harvested, so a version that renames it refuses the service rather
  than misfiring;
- it is on a list in host code, which no manifest can add to;
- a plugin gets only what the host derives from the answer, through a service, never the answer;
- it is not tapped, and is recorded in diagnostics, as a resend is.

The app meets the reply with a console warning that no handler matched, and drops it, as it does a
resend's (D21). The compliance page changes with the first request the host actually sends, since
it says what Rigline does and today the host sends none (D77).

A prompt is never such a request. Rigline sending `/peers` would be a user turn, kept in the
transcript and in the model's context from then on, carrying every other session's title into
every conversation, and `/list-agents` never states the session's own address anyway.

The case that raised this was declined. `get_status`, behind the panel's `/status`, carries the
socket the messaging address's ref is hashed from, but the name only once a session is renamed:
otherwise its "Session name" is the AI title, and people rarely rename. The CLI's stable-address
flag will make the whole address derivable in the panel with no request at all. So session-id still
reads the address from a `ListAgents` or `SendMessage` result, and the address at launch waits for
that flag ([plan.md](plan.md), *Deferred*).

The first request the host sends is `get_context_usage` (D121).

**Amended under P9 (2026-10-14):** reading was a proxy for the line, not the line, so the first
condition narrows to what it was protecting. The host may also send a request that *writes*, where a
person causes it — a click, or a standing instruction they wrote in their own config — and the panel
offers them that same choice through a control of its own. Such a write is a second button for their
decision, not Rigline taking one, so applying a default they recorded when a session starts is theirs
and not ours. The other four conditions hold unchanged, and three more apply to a write.

**The engine exposes a verb, never a composer.** A plugin names no message type, no settings key and
no payload: it calls `setModel` or `setEffort`, and host code owns entirely what each one writes. The
distinction is load-bearing rather than stylistic, because `apply_settings` carries an arbitrary
`settings` object that Claude Code's own handler accepts any key of — permission modes and sandbox
and memory settings among them. A capability shaped as "the host composes what you ask for" would
hand a third-party plugin that whole surface under the cover of the host having built the message. A
verb's field set is closed and enumerated in host code, so a verb may write more than one key where
the combination is the vetted unit; widening one, or adding a verb, is a decision.

**The value is validated against what the panel is itself offering**, not against a table of ours, so
a plugin can only reach a choice the person already has.

**A plugin-originated write requires a person's instruction, of which there are two kinds.** One
made in the moment, proved by the write happening inside the dispatch of a **trusted** event; or a
standing one, proved by the value being in that person's own config. Constraining Rigline's own
initiative is not enough when the caller is the plugin: without this, a write from a timer or from a
tap on unrelated traffic satisfies every other condition here, and "a person caused it" is an
obligation on an author rather than something the architecture holds. Neither of those supplies an
instruction of either kind, which is exactly why they are excluded.

The verb takes the event the caller is handling, and the host checks `isTrusted`. That excludes an
event the plugin made or dispatched itself, and a write from a timer, a bus tap or `setup` has no
event to pass at all. What it is for is keeping D77's claim true — that Rigline changes what the
panel offers on the person's action — rather than defending against a plugin that is already running
in the page.

`eventPhase` was checked beside it and is not: requiring the dispatch to still be running forbids
applying a choice after an `await`, which is an ordinary thing to want — confirm something, then
apply — and buys little, since a plugin stashing a trusted event is nothing anybody does by
accident and a plugin minded to misbehave has shorter routes. The threat model is a plugin a person
chose to install, whose obligations are stated and not enforced (D79); a guard that costs real
behaviour to raise that bar slightly is the wrong trade.

Taking the event beats a flag the host keeps. A flag set in a capture-phase listener and cleared in
a microtask looks right and is not: microtasks drain between event listeners, so it would be false
again by the time the plugin's own handler ran. A flag cleared on the bubble at `window` fixes that
and then sticks forever the first time anything calls `stopPropagation`.

`isTrusted` carries this because it cannot be forged, which was measured rather than assumed: Blink
defines it on the event *instance* as a non-configurable accessor, so `defineProperty` throws and
the value still reads false. A plain `event.isTrusted === true` is therefore enough, and reaching
through a prototype getter — the defence written before the measurement — protects against nothing,
since `Event.prototype` has no such descriptor at all.

**`navigator.userActivation` is not the mechanism, and this is the negative result: it reads active
with no gesture at all.** It exists in the webview, but `isActive` is already true during `setup`
and inside a `setTimeout` scheduled there, before anything in the page has been clicked, so it
cannot tell a person's write from a plugin's. Measured in the harness against the real bundle, where
it is asserted in both directions so a later reader does not re-propose it; `isTrusted` is asserted
beside it, untrusted for a scripted `click()` and trusted for a person's.

**Nor is the rule "activation", generally, and reaching for one where it does not fit is how this
went wrong once.** A plugin applying a default when a session starts has nobody present, so no
gesture can be in evidence — and that is not an exception to carve out, nor a reason to move the
work to the host so the rule appears satisfied. The standing instruction is the person's, and that
is the whole of what P9 asks. What would break it is the value arriving from somebody else, so the
thing to constrain is the paths by which a setting can be written (D137), never which code executes
the write. A later session must not re-derive an actor from this rule.

Still never `io_message`, which is a prompt, and so a turn in the person's transcript.

**Amended again (2026-10-17, Leo): the model write is the panel's own control, and so is the read.**
The first build composed `set_model` and `apply_settings` itself and read the live model and effort
off `update_state`. On its first live use both were wrong. The panel's picker is per-session state
its own controls set before they send, so a request sent around them left the picker showing the old
choice while the CLI ran the new one. And `update_state` carries the user setting, which seeds a
session only at launch, beside the host's cache of `settings.json`, which stops tracking effort once
the CLI saves it. So the verb now calls the panel's own setters on the session object the composer
footer is handed, and "live" is that session's signals: what Claude Code's picker draws. The panel
composes and sends exactly what its picker would, and the picker moves with the choice. The verb's
closed fields, the validation against the panel's list and the `isTrusted` check all stand; what
moved is the step after them. The session's members are unmangled names a harvest layer asserts
(P1, D11), and a version lacking one refuses the two model capabilities by name. Composing these
requests again is the mistake this records.

**D121. How full the context is, as a host service, and the host's first ask (2026-10-06, Leo).**
The panel's own indicator shows only past half full, and only once a turn has finished in that
panel, since its window size arrives with a `result`. A plugin showing it at all times needs both
counts from a cold start, and every step of deriving them fails silently, which is P5's case for the
host: which records count, how one API message's records combine, which `modelUsage` entry is the
main model's, and arithmetic copied from the CLI. So `uses.context` grants `ctx.onContextUsage`,
handing `{ used, limit, autoCompact, stale }`, and `context-meter` draws it.

- **Used** is one API message's `input + cache_creation + cache_read + output`, from the main
  conversation's records only: `message_start` and `message_delta` where the extension streams
  (not in a remote window), and assistant records everywhere. More of one message only raises the
  count; a new message replaces it. `<synthetic>` records carry zeroes and are skipped.
- **Limit** is Claude Code's own answer where it has given one: `autoCompactThreshold`, or the whole
  window when auto-compact is off. Otherwise it is the panel's arithmetic, `contextWindow -
  min(maxOutputTokens, 20000) - 13000`, over the `result`'s `modelUsage` entry for the model
  `system/init` named. The two agree except that the answer applies
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW`; neither applies `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, and neither
  does `/context`.
- **The ask** is `get_context_usage`, under D120: it reads, and counting tokens is not inference.
  It goes when a channel starts, after a compaction, and when the main model changes, one at a
  time, and never on a timer: the bus form is always `detail: "full"`, which counts each category
  with Anthropic's token-counting endpoint, as `/context` does: 25 to 36 calls for a session's
  first ask and a few for a later one, read live. It is not asked more often because between those
  events the live readings already say what it would. A live reading that arrives while it is in
  flight beats the answer's count. Its reply reaches no tap, by request id, in `pre.ts`, and it goes
  out after the message whose tap asked, since one sent from inside the tap overtook its
  `launch_claude`.
- **Stale** runs from a compaction to the next reading. The panel zeroes its count there, which an
  always-on meter cannot: the context after a compaction is the summary and the system prompt, so
  the meter shows nothing rather than either number.

Seeding the count from the loaded history was not built: the ask answers a cold start with a count
as well as a limit, and whether the history the panel loads keeps each record's `usage` has not
been read.

**Amends D77: the machine's edge, for the host.** The ask stops at Claude Code, and Rigline calls no
endpoint; but Claude Code may answer it by calling Anthropic's token-counting endpoint, with the
person's own credentials, as it does when they open `/context`. That is the one thing a request of
Rigline's can lead to leaving the machine, and
[anthropic-compliance.md](anthropic-compliance.md) says so. A plugin still may not cross that line:
only the host asks, from a list no manifest reaches.

**Amended (2026-12-04, Leo): the auto-compact window, and an ask after every turn.** From 2.1.336
Claude Code resolves a window per session: `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, else a size
`/autocompact` saved for the model, else *auto*, which lowers most 1M models to about 400k. Its
answer is measured within that window: `rawMaxTokens` and `maxTokens` are the window, no longer the
model's, and `autoCompactThreshold` is that window less the same reserve and buffer. `modelUsage`
still states the model's window, so the formula cannot see a lowered one. Auto's lower window
applies only once a request enrols the session, so the launch ask, the only one before a compaction,
answered for a 1M window: a default Opus 5.5 session compacted near 367k with the meter at 38%.
Read in the CLI and the panel, run headless, and seen in VS Code, where the pill moved from 1M to
400k after a session's first reply; the reads, and how far each was verified, are
[research/auto-compact-window.md](research/auto-compact-window.md).

- **A summary ask counts nothing.** `detail: "summary"` "answers from the last response's usage and
  local estimates without the per-category token-count calls", in the CLI's own schema. Where the
  panel sends `detail`, which the fields layer harvests, the service asks for a summary, and so also
  asks at the first token reading after a start, a compaction or a model change, and at every
  `result`. Elsewhere each ask still counts tokens, and the cadence above stands.
- **The panel's own asks are heard.** 2.1.336's gauge divides by `min(formula, threshold)` and reads
  the threshold with summary asks of its own. The service taps that request and its reply by their
  own types, since tapping the envelopes would clone every request and reply on the bus, so a reply
  belongs to the oldest unanswered ask and its channel. It takes the limit and window from it, never
  the count: whether a live reading overtook the panel's ask cannot be told.
- **A model change keeps the answer**, capping the new model's formula until the re-ask lands, as
  the panel's gauge does, rather than falling back to the model's whole window.
- **`window`** joins the usage a plugin is handed, and `context-meter` shows it as a pill.

**Amended (2026-12-22, Leo): no window until it is settled.** A session on auto showed 1M until its
first reply and 400k from then on, and the 1M was never what it would compact at. Claude Code's
answer does not foretell the lower window, but it says where its number came from: `model-default`
until the session is enrolled, `settings` for a size a person saved. So an answer of 1M from
`model-default`, to an ask made before the model's first reply on the channel, gives a count and
neither `limit` nor `window`, and the formula does not stand in, being over the same 1M. After that
reply the same answer is what is in force, since enrolment can be skipped. The lower size could be
read at launch from the CLI's cached flags, and is not: the flag is internal, and a session it names
may still not be lowered.

A model picked mid-session gets the same treatment, and does not wait for a turn. `system/init`
names the new model only when one starts, but the CLI answers for it as soon as it has applied the
pick, so the service also asks at `set_model_response`. The answer names its model, and one that
differs from the last is a change however it was made, so *before the model's first reply* counts
from there; an `init` for a model already answered for asks nothing. Messages begun are what is
counted, since the rest of the old model's message is not the new one's reply. A pick made while the
old model's request is in flight can still read 1M until the turn's end, whose ask corrects it.

Not shown, by choice: where the window came from (`autocompactSource`), and that source `auto`
skips threshold compaction and compacts only when the API refuses an over-long prompt (read in the
CLI, not live), so there the meter reaches 100% before anything compacts.

Rigline does not set the window. The one path that reaches a running session is `/autocompact` sent
as a user message, which is how the panel's own card answers, and D120 forbids it; `apply_flag_settings`
takes the key, but a running session's answer does not move.

**D122. Rigline's row is as many rows as a person wants, each a place of its own (2026-10-07,
Leo).** One row under the composer's controls fills up as plugins arrive. In edit mode a person
starts a row by dropping an element on a new one below the last, and orders rows by a handle at
each row's end.

A row is identified by its position, and each is a place in the layout: `rigRow`, `rigRow 2`,
`rigRow 3`. One-based, with `rigRow` the only spelling of the first, so a file written for one row
reads as it did; `rigRow 0` and `rigRow 1` are not places. The number follows a space, as in `before
footerSpacer`, so the CLI takes it unquoted and `order` still ends the place at the first slash.

Manifests do not change. An element that offers `rigRow` may go in any row, and a default of
`rigRow` is the first. A manifest cannot name a later row: the numbers are a person's arrangement,
and authors who never met would be coordinating on them. Rigline ships no arrangement of rows
either. Sending unlisted elements to the emptiest row stays possible later, since it moves only what
is in no list.

A row exists while something is in it. Every panel edit renumbers the rows from one, a row's list
moving whole, so the title a person sees and the file's spelling agree; a gap written by hand shows
as one row fewer. A row move writes each row that changed position in full from what the panel
shows, so the first row's elements at their default become listed, as a drop lists the place it
lands in (D95). Each row's zone is mounted `last` in `composerBox` with its number as its order, so
the mount service keeps them in sequence, and at fit stage 2 puts all of them back below the model
pill's row; read in the harness with three rows, nothing given up (D54).

In edit mode the kernel holds every row, and the next one, titled *New row*, as the target that makes
a row. An element's moves and its drag targets are one list: the rows there are, then the next,
which the panel calls a new row and `rigline layout` spells `rigRow 2`. With two rows or more, each
has a handle in end padding the row keeps while editing; its moves are *Move row up* and *Move row
down*, and a drag reorders with a marker between rows.

Rejected: a list of rows under `rigRow`, each a list of elements. It reads most like the panel, but
it counts rows where a key names one: a row of defaults ahead of a moved element has to be written
`- []`, and leaving that out puts the element in the first row. It also gives `rigRow` a shape no
other place has, while the CLI and the tooltip still need a row's name as a string.

**Amends D92:** a panel edit rewrites each place it touches from what the panel shows, so an entry
the panel cannot resolve, a disabled plugin's included, is dropped from that place, and a
renumbering drops a row that shows nothing. Entries in places the edit leaves alone stay, and the
bake still keeps them all. Keeping the rest was more machinery than a disabled plugin's position is
worth (Leo). **Amends D95:** the mode holds the rows and the next one, not every zone an element
offers.

**Amended by D127:** a row is both its sides, the row's own name its left and `rigRow right`,
`rigRow 2 right` and on its right.

**Amended by D142:** Rigline ships one arrangement of rows, of its bundled elements, as a fresh
install's layout. A manifest still cannot name a row.

**D123. Copying with a click is in the kit, and a flash is a prop of what it covers (2026-10-07,
Leo).** Copying a value and saying so is the commonest thing a pill or a menu item does besides
showing something, and both halves have a trap. The async Clipboard API needs a permission a
webview may not hold, and is refused as a rejected promise. Text swapped for "copied" resizes
whatever holds it, which moves the footer around a pill and narrows the menu around an item.
So `@rigline/plugin-api/ui` has `copyText`, over a hidden textarea, putting focus back; `useFlash`,
a flash that clears itself; and `flash` on `Pill` and `MenuItem`, stacked in one grid cell over the
pill's content or the item's label, which stays in place, hidden. The box is the wider of the two,
so a flash that fits moves nothing, and one that does not grows its pill rather than spilling over
its neighbours or clipping.

A prop rather than a component of its own, because the component knows its alignment and owns its
stylesheet, where a wrapper would need telling both and is right only inside containers whose
layout it assumes. The cost is that each component that flashes needs the prop, and an element a
plugin draws itself gets none, as it gets no other part of the kit (D89). A third component wanting
it is the signal to export the primitive as well.

Rejected: a package private to the bundled plugins. There is no channel for one, since they import
the same four served modules as anybody's (D71, D87), and they are the examples authors copy.

**D124. Each of Rigline's own pills does the other's action on a modified click, and Reload starts
off (2026-10-07, Leo).** Edit and Reload side by side were the default; one pill is now enough, and
which one is a person's choice. A click with Ctrl or Cmd held does the other pill's action: Edit's
reloads the saved layout, or reverts unsaved changes, and Reload's toggles editing in place. Either
pill alone reaches both, and its tooltip's second line names the modified click. Cmd as well as
Ctrl, because on a Mac a Ctrl-click is a right click and fires no `click`; the tooltip names the
platform's key.

**Amends D97:** Reload starts off, and Edit stays in `rigRow`. D97's case against off by default
stands for Edit, the one that needs finding, and Reload's action is a modifier away from it.

Rejected: one pill, with a setting for what its plain click does. Placing the pill you prefer already
is that setting.

**D125. The edit bar reloads and resets, and "Saved." is a moment (2026-10-07, Leo).** The bar's
Revert changes is always there, called Reload while nothing is unsaved, so a layout saved in another
window is one click away without leaving the mode; entering the mode reads the file, as opening the
menu does, and the bar says when a newer one is saved. Reset to defaults sets the working copy to
nothing listed, unsaved, so Revert changes is its undo and it needs no confirmation. Copy commands
for that copy is `rigline layout reset`, which, like Save, also takes out entries the panel cannot
resolve.

A confirmed save shows "Saved." for a second and a half and then goes back to idle; edit mode
closes at the end of that, not at the confirmation, unless the copy moved meanwhile. It had stayed
until the next change, so it greeted a person returning to the mode. It is not removed outright
because the Layout submenu's Save has no other sign that it landed: the menu stays open and nothing
closes.

**Amended by D142:** Reset to defaults sets the working copy to the layout Rigline ships, and
`rigline layout reset` writes it.

**D126. The panel learns of a newer saved layout when the person comes back to it, not on a clock
(2026-10-07, Leo).** Rigline's Edit and Reload pills turn their R the theme's warning colour while a
newer layout is saved, and their tooltip says so, so a layout saved in another window shows before
anybody opens a menu.

The read is `import()` of `registry.js` under a fresh query, the only one the webview's CSP allows:
it has no `connect-src`, so `fetch` is refused. A module is never evicted, so every read keeps a
copy for the panel's life. Measured in Chromium on a 4.4 KB `registry.js`: 0.75 ms and 7.4 KB of heap
a read, so a check a minute is about 10 MB a day, in a window that stays open for days. A save in
another window happens while the person is there, so this panel's moment is their coming back: the
window's `focus`, the document turning visible, the pointer entering it. Those check at most once
every 30 seconds, and not at all once a newer layout is known, which only Reload or a save clears.

`check` also skips while a save is in flight, when the file can hold this panel's copy ahead of its
baseline and would read as newer.

Rejected: a timer, which was the request (Leo). It catches one more case, both windows on screen and
the pointer never entering this one, at a cost that grows with the time a window is open. A slow
timer as a backstop is the move if that case turns out to matter. A smaller module for the read only
slows the leak, and costs the engine a second file to write.

**Amended 2026-10-17 by D141:** that case is caught by the other panels being told, not by a timer,
and a read that finds a newer layout shows it where nothing is unsaved. The R turns yellow for a
newer layout behind unsaved changes.

**D127. A row has a left side and a right side, each a place of its own (2026-10-07, Leo).** A row
of short elements gave a person no way to put something at its right edge and leave the space
between empty. The left side is the row's own spelling, `rigRow` or `rigRow 2`; the right side adds
a word after the number, `rigRow right` or `rigRow 2 right`. `rigRow left` is not a place, as
`rigRow 1` is not: the left side is the row itself. Each side is a list like any other place (D92),
so a file written before reads as it did, the CLI takes the word unquoted, and an element at its
author's default is on the left of the first row.

Manifests do not change: an element offering `rigRow` may go on either side of any row. A
right-side default is deferred, because an older engine treats a placement it does not know as
unavailable, and the element would show nowhere there.

The left side grows and wraps first. The right side is as wide as what is in it, and drops to a line
of its own, still at the edge, only when the widest element on the left and the whole right side no
longer fit. So an element that grows, as context-meter's bar does, fills the left side up to the
right. Two sides, not three: centring between sides of different widths needs a grid. `right`
rather than `end`, since VS Code never mirrors its UI.

A row is both its sides. It is there while either has something in it; a renumbering drops it only
when neither shows anything, and renames both its lists; a row move writes both. An element's moves
are its own row's other side, the other rows on its own side, then a new row on that side, so
another row's other side is two moves away; a drag reaches either side of every row, the new one
included, and each side's target is its share of the row. In edit mode the right side keeps a
minimum width, labelled *Right* while empty, so an empty one has a box to drop on.

Rejected:

- A spacer element pushing what follows it to the right. A place shows its listed elements and then
  those at their default (D92), so every plugin installed later would land after the spacer, on the
  right; and an element has one place, so each row would need a spacer of its own.
- A separator entry in a row's list, for the same reason, and because it puts something that is not
  `plugin/element` into the list.
- `left:` and `right:` nested under a row, the shape D122 rejected: a place unlike every other, while
  the CLI and the tooltip still need a side's name as a string.

**Amends D122:** a row is both its sides.

**D128. In edit mode an element shows at its place whether or not it draws anything (2026-10-07,
Leo).** An element that draws nothing, as worktree's pills do outside a worktree, went to the edit
bar's tray as "not showing", away from the place the layout gives it. Outside the mode nothing is
right; in the mode a person is arranging places, and an element's place is what they need to see.
So while editing, each element's `form` carries a stand-in after its own content: its title, in a
muted pill with no background, shown only while it is the form's only element child. It comes and
goes with the element's content, the handle covers it, and it drags and orders like any other.

It is a real node, because a handle's box is measured as a range over the form, which a
pseudo-element is not in. It sits in the element's own form, so in a footer slot it is inside a
node the layout already put there (D54). The tray keeps what is off, what this panel has not got,
and an element drawing something with no box.

Rejected: telling plugins about the mode, so each could draw a placeholder of its own. It widens the
plugin API for the mode's own guarantee, which would then hold only for plugins that opted in.

**Amends D95:** the tray holds the elements with no place on this panel, not every element with
nothing on screen.

**D129. What the session has cost, and how much of the plan is used, as two host services
(2026-10-12, Leo).** There are two places a cost can come from.

- **Claude Code's own figures**, which already reach the panel.
- **The transcripts, repriced against a price table.** This is what the terminal's status-line
  helpers do, because they live outside the process with one JSON object per repaint.

The webview can reach no transcript and no price list, and the figures it does see are better than
any helper's. The CLI prices separately:

- 5-minute and 1-hour cache writes
- web search
- the US-only premium
- fast mode
- an organisation's managed rates
- models newer than its own table, from prices the server pushes

So Rigline ships no price table and asks for nothing. It reads.

- **`uses.cost` grants `ctx.onSessionCost`**, handing `{ usd, models, metered }`.
  - `usd` is `total_cost_usd` from the latest top-level `result` on the panel's channel, chosen by
    the context service's rule, which is now `kernel/channel.ts`. Every `result` restates the
    running total, so the latest wins and nothing is summed.
  - `/clear` lowers it. A resume continues from the total the transcript saved.
  - A new channel starts from null, since the history a reopened panel loads carries no cost.
  - `models` is `modelUsage`: each entry's cost, tokens and `costBasis`.
  - `metered` is the panel's own auth method. It is false on a claude.ai plan, where `usd` is list
    price rather than what is paid. It is true for `api-key`, `console` and `3p`, the extension's
    own gate for showing session totals.
- **`uses.limits` grants `ctx.onUsageLimits`**, handing `{ fiveHour, sevenDay }`, each
  `{ used, resetsAt }` or null.
  - The source is `panel_usage_update`, merged as the panel merges it. It is the extension's digest
    of the CLI's `rate_limit_event` and of its own `get_usage` reads, and the extension pushes it
    to every panel.
  - At its reset a window reads as used 0 with no reset time, as the panel's bars read it. A timer
    of the host's republishes it then.
  - A change of signed-in account clears them, as it clears the panel's. The windows belong to the
    account, so every panel sees the same.
- **Two capabilities, not one.** Cost is per channel, and every account has one. Limits belong to
  the account, and only a claude.ai plan has them. A plugin may want only one, and the install
  summary says which it reads.
- **`cost` declares only `io_message`, an exception to P2.** The auth messages behind `metered` go
  unlisted. Without them `metered` is null, which a plugin already handles, and refusing the plugin
  over them would cost the figure for want of its label.
- **Left out:**
  - `seven_day_overage_included`. The extension fills it from the usage endpoint's one model-scoped
    window, and the panel labels it "Fable limit", so any name for it would be a guess.
  - Spend across sessions. It needs a store that outlives a panel, and would only ever count
    sessions opened in one.
  - A figure that moves during a turn, which needs a price table.

`usage-meter` draws both. The cost carries a tilde on a plan. Each window is coloured by where it is
heading at its present pace, so red means running out before the reset.

Rejected: `get_usage` as a D120 ask, which would have given the per-model weekly windows and a cost
before the first turn. It is the CLI's `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`,
and answering it calls Anthropic's usage endpoint with the person's credentials.

**D130. Rigline's own panel text is written for someone who reads it every day (2026-10-12, Leo).**
This covers a first-party pill, its tooltip and a menu item. Each states what is there: a figure, a
name, a state, a time. Three kinds of line besides:

- **Belongs, kept short:** how to do something, or what a control does. "Click to copy" is the
  model.
- **Goes in the README and the docs**, which a person reads once: a caveat that shifts how a value
  reads only a little. Where a figure comes from, when it moves, and why it is missing are such
  caveats.
- **Belongs, as tersely as it can be said:** a distinction that would change how a value is read
  in a significant way. `~` before a cost on a plan, where the figure is not what is paid, is one.
  "(main model's price)" after a model Claude Code had no price for is another. The README says
  what each means.

The test for a caveat: would the person reading it act on the value any differently for knowing
it? If not, it goes in the docs.

This binds the bundled plugins and the host's own UI, not a third-party plugin, which writes for
its own readers. A check's line in *Diagnostics* is exempt: it is read when something looks wrong,
which is when a reason earns its place.

**D131. A layout preset is a layout, not a rig (2026-10-14, Leo).** A preset file carries the
`layout` a person would otherwise have written by hand, and nothing else that changes a machine:
not `disabled`, not a plugin to install. `rigline layout apply` writes that layout, names what
moved, and names any plugin the layout mentions that is not installed. It installs nothing.

The one dangerous thing about a file people download and share is one that installs code, and this
keeps that out of the format rather than guarding it. It also makes `apply` a single `writeLayout`
— the call D93 already built for the panel's Save — so the panel can offer a preset without any new
power, and D92's kept entry means a preset can name a plugin you have not got: add it later and its
elements land where the preset put them.

A preset therefore cannot decline a plugin. Hiding an element is `off`, which is a place, and that
is what a preset says instead.

`preset.plugins` is the file's claim about where a plugin comes from, and is repeated in that voice:
never as `rigline add <name>`, because a package name chosen by whoever wrote the file, printed as a
command by Rigline, reads as Rigline recommending that install. No version either — a pin shared a
year later is the wrong version to fetch, and `add` follows a tag.

Shipped presets live beside the plugins whose elements they name, in the engine's `dist/bundled`, so
a renamed element moves them in the same release; a test applies each one against the bundled
manifests. They are also the only advert the layout engine has: nobody discovers rows, sides and
anchors by reading `config.yaml`.

Not taken, and not for taste: applying a preset inside the panel is lossy for a row that holds only
an absent plugin's elements, because `edit()` is `compactRows`, which numbers rows from the ones
that show something (D122). The entry survives in the file and in the bake, and a panel edit drops
it. Widening `compactRows` is not the fix — the panel would hold a row it must show and cannot, and
`also`'s next-row target is computed from the shown rows, so a person's new row would merge with the
reserved one. The concept the panel lacks is **a place reserved for something not installed**;
naming it properly waits for somebody to lose a row, which needs a third-party plugin with users.

**D132. The preset reader refuses where `readConfig` carries forward (2026-10-14).** `config.yaml` is
a person's own file that a later Rigline may have written, so an unknown key is named and kept
(D110) and an absent `layout` is no layout. A preset is a stranger's file with no later engine to
defer to, and every one of those kindnesses becomes a way for it to do something other than what it
says. So `apply` refuses, by name, and writes nothing, for:

- **no `layout`**, which a misspelt key gives — read leniently, that applies an empty layout, which
  is a silent `reset` with only `layout undo` to get back;
- **an unknown key**, at the top level or inside `preset`, which is a typo or a newer Rigline's and
  either way is not what this engine will do;
- **a place this engine cannot read.** This is the one that matters for the companion: an entry that
  does not resolve is a note at exit 0 (D98), but an unreadable *place* reaches *Needs you* and
  exits 1, so carrying one in from a downloaded file would park the status item there for good.

An entry naming a plugin that is not installed is not refused. That is the state D92 built, and it
is how a preset names what it wants before you have it.

**D133. The preset list is baked, and one read feeds it (2026-10-14).** `install` bakes the presets
into `registry.js` beside the layout, and the panel's edit bar lists them: picking one shows that
layout in the working copy, which Save keeps and Revert drops. So trying a preset in the panel costs
nothing, where from a terminal it is write, look, write back.

`listPresets` is the only walk of the two preset directories. It dedupes by name with a person's own
winning, keeps each preset whole, and records why a file it cannot read cannot be read; the bake,
`rigline layout presets` and the panel are three consumers of that one result. Written the other way
— the bake walking the directories itself — it needed a second skip rule, a decision to justify it,
a bound with its own report line, and an `apply(name)` ambiguous for anybody who exported a preset
called `minimal`, since only the dedupe makes a name unique.

**An unreadable preset is carried as a row saying so**, not reported and not refused, because it is
inert: it changes nothing until somebody applies it, and `apply` still refuses it by name with the
reason. So it is in neither `configNotes` nor the exit code, and `check`, which bakes nothing, does
not read presets at all. The reasoning this replaced — that a background pass carries on where a
typed verb refuses — was wrong about this repo: a plugin whose manifest does not hold reaches
`unloaded` and a collapsed harvest reaches `refusalLine`, and both land in `attention` and exit 1.
`readSources` is the only exit-0 one and its reason is that the wrapper is routinely newer, which is
the deference D132 refuses for a preset. The grain is *carry on, and exit 1 when a person must act*,
with exit 0 for a state that is deliberate (D98).

A note would also have gone nowhere. On the companion's path every report line goes to `editor.log`,
and at exit 0 the status item is green with *Injected by engine X*; the output channel opens only
when somebody runs a command to open it. The panel's own list is where a person is looking at
presets, so that is where the row and its reason go, and the bound's overflow with them.

Read once in `updateHeld` and threaded down on `InstallOptions`, as `config` and `anchors` are:
`update` calls `install` per version, so a read inside it would re-walk the directories on every
window the companion opens.

**The re-read carries the presets with the layout.** It is the editor's only one, shared by Reload,
`check` and a save's confirmation (D93, D126), so a list fixed at boot would leave Reload refreshing
the layout and not the list — after an export in a terminal that the yellow R has just sent somebody
to the panel for. `check` and `confirm` still compare layouts alone: a list that moved is not a
layout that moved.

Bounds are 32 of a person's own beyond the shipped ones, which are always in, and 256 KB of baked
JSON. The first draft said 64 KB, which is smaller than one legal preset — `MAX_PRESET_BYTES` is
64 KB per file — so a single file `apply` accepts could have pushed out every other preset somebody
owns. What a bound leaves out is counted, not listed: a thousand rows saying "left out" would defeat
the bound they came from.

`preset.plugins` is not baked. The npm claim is only actionable in a terminal, which already prints
it, and the panel derives which plugins a layout names. The panel row is therefore a dead end with
no next step, which is what D131 wants it to be.

**A row says the consequence, not the fact.** Where a preset names elements this panel has not got,
the row says a save here forgets where the preset puts them. The fact alone reads as informational
while its effect on this surface is destructive: `edit` compacts a row of only-absent elements out
of the copy (D122) and Save writes that copy over the file — the opposite of what a terminal `apply`
does, where the entry waits for the plugin (D92). It is worded about *this panel* rather than about
what is installed, because the bake takes the enabled set and so cannot tell an absent plugin from a
switched-off one; baking a second list to tell them apart would be machinery for a distinction the
panel cannot act on.

The Save fallback copies `rigline layout apply <name>` while the copy is still a preset's.
`layoutCommands` cannot write back an entry that does not resolve, so for exactly the presets this
warns about the commands would not reproduce what is on screen.

**In the edit bar, not the RIG menu.** The menu has no baseline on screen and no Revert, so an apply
there would change the panel with no visible way back; the bar's dirty/Save/Revert shape is
try-then-keep already. The list keeps its own open state rather than the overlay's `opened` slot,
which exists to close a pop-over whose anchor has moved to or from off — this button cannot move.

Still a person's gesture, and no plugin may invoke an apply. Any plugin can read the Save link's
token (D93), so a `ctx.applyPreset()` convenience would be a plugin-originated write with no
activation behind it, which D120's amendment refuses for any write. A preset name is closed and
enumerable, so a verb could be made to hold; nothing asks for one.

Unbuilt, and its limit stated instead: a place reserved for something not installed. The file and the
bake have the concept and the panel's layout model does not. Widening `compactRows` is not the fix —
the panel would hold a row it must show and cannot, and `also`'s next-row target is computed from the
shown rows, so a person's new row would merge with the reserved one. Triggered by somebody losing a
row, which needs a third-party plugin with users.

**D134. One answer and one silence is one answer (2026-10-15).** D103 reads both halves of React's
fiber pair and, where they disagree, takes the one whose root its `FiberRoot` calls current — and
neither when that does not settle it, because inventing an identity for a row is exactly what P5
refuses. The rule was written for a row *reused for another message*, where both halves name a
message and only one of them is on screen. It was applied to a case that is not that one: a pair
where one half names a message and the other names nothing a bounded walk finds. Nothing is in
dispute there. The id returned is one a fiber actually carries, and the alternative is not a
cautious answer but no row at all.

Measured live, in a 182-row transcript on 2.1.300: 68 rows had exactly one half naming a message,
**0** had two halves naming different ones, and the root tie-break failed to settle every one of
the 68 — so a third of the transcript was unidentified, permanently, and one row of it flipped
between settled and unsettled on every React commit. That flip changed the entry list, so
`entriesDiffer` fired, so the whole decorator was torn down and rebuilt: 24,212 rebuilds against
26,878 sweeps, where the comparison exists to make rebuilds rare. One mark appeared and disappeared
once a second at rest, and as fast as the tokens arrived while a thinking block streamed.

So the tie-break keeps its job and loses the case it was never about: where the roots cannot settle
it, the half that names a message wins, and only two *different* messages with nothing to choose
between them still identify nothing. Where the roots *do* settle, the current half's silence is
believed — if the tree on screen says this element is not a row we show, it is not one.

Two notes worth keeping. The tie-break has never been observed to settle in a live panel, and
`bothDiffer` measured zero, so D103's guard is carried unexercised: it is cheap, the ambiguity is
real in principle, and the harness pins it (`kernel.test.ts` drives a row React hands to a second
message against the real bundle). And **the shortfall was silent**, which is the part that cost
months rather than minutes: `entries` against `timed` said the join was healthy, the plugin's own
check said 98.6% of rows asked were marked, and neither could see the 68 rows that were never
candidates. `diagnostics.transcript.rows` is now counted beside `entries` and printed in the check's
detail, with no verdict on the gap — some row kinds are legitimately not entries, so a threshold
would be a number nobody could defend, while the number on screen is a person's to read (P8).

**D135. Where Claude Code stamps a row, its time is the one that stays (2026-10-15, Leo).** The
webview has stamped its own messages since 2.1.285, on by default — the extension host returns
`c4("showMessageTimestamps") ?? true` — as `<time>` inside a `[data-message-stamp]` div, at
`top: 6px; right: 0` on an assistant row and as a line of its own on a prompt row. It stamps a user
message with text, an image or a document, and an assistant message with a non-empty text block,
once nothing in it is partial: never a tool call, never a thinking block. So two features drew the
same clock on the same rows, in different places and different formats.

**Defer, do not hide.** The app's stamp is the better label on the rows it covers: the same instant
(`createdAt` is the CLI record's own `timestamp`, not the row's `Date.now()` that D24 is about), the
person's `timeFormat` and `timeZone` honoured, and the full date on hover. And
[anthropic-compliance.md](anthropic-compliance.md) claims Rigline degrades no feature of the
extension, which is D77's position with Anthropic as its audience: filling in what the app does not
say keeps that sentence true, and switching off something it ships to put ours in its place is a
claim we would have to go back on. So time-marks fills the rows the app leaves bare, in the app's
own position, with the app's own `Intl` options — and a column read down the transcript is one
feature whichever side drew each row.

**One rule, keyed on the stamp itself, not on the setting.** `:has(> [data-message-stamp])` matches
what the app actually rendered, so switching `claudeCode.showMessageTimestamps` off brings every one
of our times back with no code involved, and so does a version that stops stamping. The plugin never
learns the setting exists. `visibility: hidden` rather than `display: none` on our clock time: the
span keeps its box, so a divider's rule stops exactly where the app's stamp begins — to the pixel,
since both render the same string in the same font — and no magic width has to be maintained for
it. Hidden that way it is out of find-in-page, out of a selection and out of the accessibility tree,
which is what the toggle's remove-rather-than-hide rule is actually protecting.

**The band is the app's convention, at the app's value.** A row showing a time of ours takes
`--message-padding-top: 24px`, which is what the app raises for its own stamp. It costs 16px of
height on a tool-call or thinking row and is the only shape that cannot collide: the free seam the
time used to hang in is gone, because a row carrying the Copy and Bookmark actions has
`padding-bottom: 0` and those buttons sit at the same x as the old label. Narrowing the content
remains forbidden (D22's lesson, asserted by name in the plugin's tests); vertical room is not.

Two things kept because they would otherwise be re-proposed. **Marking only the jumps was tried and
says almost nothing** — a working session is mostly tool calls seconds apart, so no pause threshold
fires inside a busy stretch, and a busy stretch is most of the transcript; every timed entry gets a
time and a jump additionally gets a lead, on the same node. And **no anchor can cover
`data-message-stamp`**: `resolve.test.ts` holds every curated anchor to resolving in every corpus
version and the stamp's CSS module does not exist before 2.1.285, so the attribute is named in CSS
and a contributed check reports the day it changes, rather than two times quietly appearing.

**`timeFormat` and `timeZone` are the app's own settings, and this follows them** (Leo, 2026-10-15:
"I want to keep our timestamps consistent with the built-in ones"). They are read from
`state.claudeSettings.effective`, carried on `init_response` — whose `state` the webview feeds its
`config` signal from, and which the replay buffer hands a late-loading plugin — and again on the
`update_state` request the extension pushes on a change. `get_claude_state_response.config` is a
different config, the CLI's models and the rest, and carries none of it. Both types are declared
under `uses.optional.messages`, so a version that renames either leaves the marks in the default
instead of refusing a plugin over a cosmetic setting (D41). A change re-registers the decorator,
which is the redraw the midnight poll already uses.

What is mirrored is `cA0`/`lA0`: `auto` and anything unrecognised keep h12, which is the app's own
`auto` rather than the locale's preference; `12-hour` and `24-hour` are the two cycles; and
`24-hour-utc` is h23 in UTC with a `Z` appended to the last minute-or-second part through
`formatToParts`, as the app appends it, rather than onto the formatted string, which would put it in
the wrong place in any locale that writes anything after the minute. A zone is used only if `Intl`
accepts it, decided by trying it: `Intl` throws on an unknown zone and this feeds a formatter called
from `build()`, where a throw disables the plugin.

**One limit, stated rather than fixed.** `timeFormat` also accepts a strftime-style pattern, which
the app renders with a full `%`-directive formatter; a pattern falls back to `auto` here rather than
carrying a second copy of somebody else's date formatter against a setting with no UI. Somebody with
a pattern sees it on the app's rows and h12 on ours, and the trigger for revisiting is somebody
turning up with one. An edit to `~/.claude/settings.json` mid-session also does not necessarily push
`update_state`, since the extension pushes on its own configuration changes, so a change there lands
at the next panel reload.

This replaces an earlier paragraph here that recorded the opposite, on a reading of the settings as
Rigline's own rather than the app's — in which they were a format nobody had asked for, instead of
the one the person is already looking at.

One accepted consequence, so it does not read as a bug: on a user prompt row the app's stamp is a
line in the content rather than a label in the padding, so a day or pause divider sits in the band
*above* it. The row then reads divider, then the app's time on its own line, then the prompt, which
is one line lower than the eye expects. Looked at live on 2.1.300 and kept (Leo, 2026-10-15).

**D136. ESLint with typescript-eslint and Prettier, and TypeScript back to 6 to allow it
(2026-10-15, Leo).** This replaces D34's `Biome` and amends its `TypeScript 7`.

The argument is not this repo's to restate: Biome is banned across Leo's repos, the case is in
`Lindar/docs/04-technical-approach.md`, and `c:/dev/knowledge/node-tooling.md` summarises it with
the sources. The short of it is that typescript-eslint runs its rules against the real type
checker where Biome reimplements the analysis, and that across dozens of Windows repos most of
Leo's formatter and lint friction has been in the Biome ones.

TypeScript 6 is what makes the linter possible at all: 7's native compiler removed the public API
typescript-eslint walks, so on 7 there is no type-aware linting. Nothing here paid for 7 — every
flag in `tsconfig.base.json` predates it — so the cost is compile speed and the gain is
`no-floating-promises` and its family. 7 returns when typescript-eslint supports it.

What the first lint run found is the argument for having one. Eleven files in `packages/host/test`
belonged to no tsconfig, so neither the typecheck nor any linter had ever read them; they have
their own now. `Grant`'s and `RiglineBridge`'s helpers were declared as methods while being passed
around unbound, and `RiglineBridge` is declared twice, so the two copies had drifted. And
`Store<ViewPlace[]>` was being assigned to `Store<readonly ViewPlace[]>`, which method shorthand's
bivariance had hidden — so the subscription members of `PluginContext` and `Store` are now declared
as properties, which is what passing them to `storeFrom` always needed.

`eol=lf` went out with Biome the same day it arrived, because Biome's lack of a preserve mode was
the only argument for it. Prettier's `endOfLine: "auto"` keeps whatever a file has, so nothing
imposes an ending and `.gitattributes` is back to `* text=auto` alone.
**D137. A setting belongs to whoever understands it; what makes acting on it safe is where it came
from (2026-10-15, Leo).** Ownership follows understanding, not consequence. A value only one plugin
can interpret is that plugin's setting even when acting on it changes something, because the engine
has no business knowing what a model is, and a setting that kept working after `rigline disable
model-favourites` would be absurd. So a favourite applied when a session starts is
`model-favourites`' own setting, applied by the plugin, which sees the channel start by tapping
`launch_claude` as any declared tap would.

Recorded here first, and wrong, was that such a value is "engine configuration". It derived the
actor from D120's activation rule and then used the actor to settle the ownership, when that rule
was a constraint chosen to make plugin writes safe rather than a fact about them — circular, and
the sort of circle that reads as a principle. It was also wrong about the parts: the engine is Node,
it bakes `registry.js` at install and is not running when a session launches, so nothing it owns
could act at that moment. It only ever transported the value.

The question it was reaching for is real, and it is **provenance**. A standing instruction in a
person's own config is that person's instruction, which is what P9 asks for, so acting on it
unattended needs no activation (D120, as amended). What would break that is the value arriving from
somebody else. So the constraint belongs on the paths by which a setting can be written, and the
ownership question is left alone.

**A setting that drives an unattended action may still be written from the panel.** The exposure a
deceived click leaves open (D93) is bounded here by the thing not being silent: a wrong launch
default shows in the pill the plugin draws, on every session, and that same element flags a
combination that is not one of the person's favourites. Visibility is the mitigation that works.
A terminal-only setting would instead put friction on the main path of a feature whose whole point
is removing it, and buy little: the money at stake is real, but a default nobody can see is the
hazard, not a default written from the wrong window.

**Amended 2026-10-17:** the worked case above, a launch default kept as `model-favourites`' setting
and applied by the plugin, describes nothing now built or planned: the gate (D139) asks the person
to choose rather than choosing for them. The rule stands, and now puts the default with Rigline,
since Rigline's gate is what understands it. The favourites list stays the plugin's.

**D138. Per-plugin settings are YAML sections, and a plugin saves its own (2026-10-15, Leo).** D91
left `config.yaml` holding "the layout and per-plugin settings as they arrive"; these are them. A
`settings` mapping keyed by plugin name, named in `SETTINGS` so the unknown-key report stops flagging
it, with D110 applied one level down: a key under a plugin's own block that this engine does not
understand is kept and carried forward, because the engine never knows a plugin's schema and a newer
plugin's key has to survive an older engine.

`ctx.settings` hands over a frozen deep clone and nothing else. The registry is written at `install`,
so a value changes on re-inject and reload and at no other time, and a subscription would promise
live updates that do not exist (P5). It needs no capability switch: reading one's own configuration
grants nothing that was not already granted, so it is unconditional and `rigline list` has nothing
to report.

`ctx.saveSettings(value, section?)` defaults the section to the caller's own name, and the host
checks it in one small function rather than by making the section impossible to name. Expressiveness
is the point: a permission to write another plugin's section, or an exemption for a first-party one,
is then a change inside that check and not a new mechanism (Leo). The payload carries a map of
sections, so batching several writes or a privileged writer needs no change to the format or the
companion. The check is the host's because only the host knows the caller — the engine receives a
Save with no authenticated sender, so it validates shape and that each section names an installed
plugin, and writes. What the check does not stop is a hand-constructed payload; what bounds that is
D93's click being a person's and visible, and a section being inert.

The engine guarantees the value is an object, within a size bound, and frozen. It guarantees nothing
about the shape inside, which it cannot know, so tolerating a value it did not write is the author's
obligation and belongs in plugin-policy.md's second half, as the two cases that arrive: a key never
heard of, and an expected key missing. That is owed to hand editing alone — `config.yaml` is a file
people edit, so a typo reaches a plugin without anybody sharing anything.

**VS Code's own settings were considered for this and declined (2026-10-15, Leo asked).** They would
give the companion `onDidChangeConfiguration` instead of a poll, a settings UI free from a
`package.json` schema, and Settings Sync across machines. Against that: D91's reasons stand, since
hand-editing is the point and JSONC was already rejected for its braces and commas; the engine runs
outside VS Code and would have to parse a profile-specific `settings.json`, which is the one file
the profile trap is about; and plugin configuration would become editor-specific, inverting an
architecture where the engine owns the config and the companion is a retrieval layer (D69, D80).

The deciding point is that it buys nothing on the side that matters. The webview cannot read VS Code
settings either — it has no channel to any extension host but Claude Code's — so the value would
still be baked into `registry.js` and read from there exactly as now. What would actually shorten
the loop is the companion watching `config.yaml` and re-baking, which is the same poll it already
runs for the extension directories and needs no change of store. Reopen this only for the settings
UI, which is the one thing a file watcher cannot supply.

**Amended 2026-10-16:** the save is a component, `SaveSettings` in `@rigline/plugin-api/ui`, not
`ctx.saveSettings`. Only a person's click on a real anchor saves (D93), so a function could only
have returned an href, which a plugin could put on a button and click from code for a save that
silently does nothing. The component renders the anchor itself, stamps the section from the host's
context so a plugin never names it, and renders its children inert, saying why, where the section
is too large to save. What it costs is that a save cannot be a side effect: the click that does the
thing must be the anchor.

**Amended 2026-10-17 by D140:** `ctx.settings` stays, as what `setup` reads, and `ctx.onSettings`
follows it. "A subscription would promise live updates that do not exist" held while nothing in the
panel saved; once the panel saves and reads its own save back, as the layout editor does, the update
exists, and every read of `registry.js` is an honest source for it.

**D139. Rigline may hold a send until a model is chosen, at the person's request (2026-10-17,
Leo).** Claude Code's model and effort are user settings, not per-session state: its picker writes
`~/.claude/settings.json`, so a change made for one session is every later session's, and nothing
makes anybody look. The gate makes them look. `config.yaml`'s `model.requireChoice` switches it on —
`always` asks in every session, `unlessDefault` only while what is live is not `model.default` — and
then a prompt waits until something has chosen in its session: a plugin's `applyChoice` succeeding,
Claude Code's own `set_model` or effort write seen leaving the panel, or the person sending anyway.
The panel's next channel is the next session.

**P4 does not forbid it, because P4 is about the bus.** "The app's message reaches the extension
host whatever a plugin does" stops anything holding or dropping traffic on the channel. The gate
touches no message: it stops the keystroke and the submit before the app has chosen to send, so
nothing is dropped, and it is Rigline's rather than a plugin's. Reading P4 as "Rigline never vetoes
a submit" was an over-reading.

What makes it safe is the conditions it runs under:

- **Opt-in, and nothing at all when off.** No listener is installed.
- **Never a plugin capability.** A plugin offers a way to choose; only Rigline holds a send.
- **Failing open by construction.** The override is on screen before anything is held, so a held
  send always has its way past beside it, and no timeout is needed. Without the composer anchor
  nothing is held, and Diagnostics fails the line. An Enter that a composer popup takes — the
  command menu, Claude Code's own model picker, the file list — is left to it, read from the
  editor's `aria-controls` and any `aria-haspopup` control whose popup is open. A popup showing
  neither has its Enter held, which is loud and recoverable, where erring the other way would let a
  send through unseen (P8).
- **Only the send.** Typing is never blocked, and the text is never lost because the app never saw
  the keystroke. Rigline does not send on its own: the override sends through the composer form's
  own submit on the person's click, so the app composes the message as for any send.

The default is Rigline's, beside the mode, because the gate is what reads it (D137, as amended), and
the engine checks only its shape: which models exist is the panel's to know. A plugin learns it, and
whether this session still needs a choice, through `ModelState` rather than hooks of its own, since
a store made in `setup` is the one way of reading that is right for every source.

**Amended 2026-10-17 (Leo):** only a new session asks. A resumed one carries the choice it started
with, and the panel says which it is: `launch_claude` names the session in `resume` for a restored
conversation and for a relaunch after the CLI exits, and names none for a new one. And the strip
shows as soon as a new session needs a choice and what is live is known, not after a held send,
since not knowing whether Enter will send is the problem the gate exists for; with nothing typed,
its button keeps what is live and sends nothing.

**Amended 2026-12-22 (Leo):** the default is live when the *model* is, not only the entry. Claude
Code's `default` and `opus` are two entries resolving to one version, so comparing entries asked
about a model already running. It holds only between entries that are simply that model — `default`,
a family's alias, the id itself — since Opus Plan Mode or a 1M entry can share the id and still be a
different choice. Settings, which store the entry, keep the two apart.

**D140. A settings screen of tabs, drafts the host holds, and one Save (2026-10-17, Leo).** The
screen is the way a person changes a setting; `config.yaml` and the CLI are a developer's, so a
setting reachable only there is one nobody changes. It has a tab for Rigline and one for each plugin
that adds one with `uses.settingsTab` and `ctx.settingsTab`, and the RIG menu always opens it.
`ctx.openSettings` opens it at the plugin's tab or Rigline's, undeclared, since navigation writes
nothing.

**Rigline knows its own settings' shape and no plugin's.** A plugin draws its tab from the kit in
`@rigline/plugin-api/ui` — a labelled row, a toggle, a choice, a text field, a list editor, the model
chooser — and Rigline's own tab is drawn from the same kit through the same path. Consistency comes
from the kit being good enough that nobody rolls their own. A plugin-declared schema was rejected: a
manifest surface whose only job is telling Rigline a shape it has no business knowing. A plugin with
settings and no tab gets none, since a raw-text fallback is the editor this exists to replace.

**The plugin owns what is saved; the host owns the draft and when it goes.** Tabs render one at a
time, so state in a tab's component would die at every switch. The host holds a draft per tab, what
it started from and what it is now, only while it differs from what is saved, and a tab is a
controlled view over it through `useSettingsDraft`. A clean tab shows the file as last read, so a
save from elsewhere reaches it unreconciled; a dirty one keeps its start, which tells the engine
the file moved under it (D92's rule, per tab).

**One Save, because one click follows one link.** It merges every dirty draft, each stamped with its
tab's owner, so `maySaveSection` passes unchanged and needs no first-party exemption. Rigline's own
settings travel in the payload's own `rigline` member, validated by the engine with `readConfig`'s
rules for each block; a reserved section name was rejected for putting top-level configuration and
plugin sections back into one map. The payload stays at version 1, since no settings save had been
released to send one without the member. `MAX_SETTINGS_PAYLOAD` is spent across every draft, and a
Save that will not fit says so rather than splitting.

The save state is the layout editor's, one module for both, ending in `unconfirmed` where no
companion answered. Every read of `registry.js` feeds what the tabs take as saved and
`ctx.onSettings` (D138, as amended), and a changed `model` reaches the models service and the gate, whose
interception goes in or comes out with the mode so D139's *nothing at all when off* holds live.
`SaveSettings` stays for a control in the panel, where the click that does the thing is the one
that saves it, and confirms through the same read. The screen is a framed panel over the app, as
Claude Code's diff view is, so the panel is taken over for a moment rather than left, and Save
closes it; the drafts stay until the save is confirmed, so one that never lands still reads
"unsaved changes" (Leo).

**D141. A save tells the other panels, on a channel named from the token (2026-10-17).** A panel
holds what `install` baked when it loaded, and learned of a save made elsewhere only when the person
came back to it (D126), which misses two windows side by side with the pointer never entering one.
VS Code persists a webview's origin per viewType and extension id, so every editor-tab panel shares
one, across tabs and windows, and a `BroadcastChannel` reaches them all: measured live on 2.1.300 in
VS Code 1.141.2 from three panels in two windows, recorded in the knowledge base's
`vscode-extension-internals.md`. The sidebar is an origin of its own and hears none of it, and an
edit made outside a panel posts nothing, so the channel shortens the wait and is never relied on.
The look-on-focus read stays the backstop, and a message missed costs latency, not a different end.

**The name is `rigline-` and the first 32 hex digits of `sha256(token + "/broadcast")`**, baked into
`registry.js` as `broadcast`, and null without a token, when nothing saves from a panel to post
about. A guardrail in D79's middle sense, not a wall: nobody stumbles onto it, and whoever digs it out
of the registry knows they are unsupported. From the token because it has to survive installs —
every extension-host start runs one, and a name made afresh would cut off every open panel on every
reload anywhere — and the token already persists, is made race-safely and is per home. Derived, so
the name hands nobody the token; not from the home path, since a name anybody can compute is a
public one. It shows nothing a plugin cannot already read, since `registry.js` holds every section.

**The envelope is `{ v, from, ns, type, body }`, and what it closes is who may claim a namespace**,
not what may be said in one: `ns` is stamped by the host, as a settings section is, and `rigline` is
the host's. Rigline's carries two types — `saving`, what a save writes, posted as it starts, and
`saved`, what the file held of the same keys when it settled, posted whether it landed or not — from
the save state both editors share. A body names only the keys the save wrote: the layout, a plugin's
section, a block of Rigline's own. One built from a whole snapshot would push a stale copy of
everything else into every other window. A receiver drops and counts a message whose version,
sender, namespace or type it does not know, or whose body does not hold, and ignores a key it does
not know, so a newer payload's message costs an older panel only the wait for its own read, until the
reload the companion offers. No sequence numbers: two saves at once leave the last writer's value, as
the file does. No plugin capability: the namespace is room for one, which is a decision of its own.

**A `saving` value is optimistic and expires**, since posting on the save puts it ahead of the file.
While it lives, a read finding the file still at what the panel had before it was told is the write
not having landed, and reads as the value told; a read finding anything else wins at once, as a real
write. `saved` ends it, which is the common case. A saver whose window closed mid-save sends none, so
it also ends `CONFIRM_FOR_MS` after it began, judged when a read arrives rather than on a timer, which
leaves no instant at which every panel goes back to the file together. The hold sits once, in the
read every consumer goes through.

**A receiver takes a body as a read of the keys it names, and every read of the layout now does what
a read of the settings did (D140).** A panel with nothing unsaved shows a newer layout; one with
unsaved moves keeps them and is told, by the yellow R and the menu. Flagging a clean panel instead
left a second window on the old layout until somebody clicked Reload, which is the staleness this
exists to end, and the read that backs the channel up has to reach the same end it does.

**D142. A fresh install starts on a layout Rigline ships, written into the file (2026-10-19,
Leo).** Every element at its author's default put everything Rigline ships on one crowded row. Now
a missing `config.yaml` reads as the file Rigline would write, and that file starts with a layout of
the bundled elements in two rows. The first has model favourites, session id, worktree and messaging
address on the left, and Edit on the right. The second has the context percentage and bar on the
left, and session cost and both limits on the right. From then on it is an ordinary layout. A
command that creates the file writes the same document, so a first `rigline disable` keeps the
layout. A `config.json` split into the file (D91) is not a new file, and gets no layout.

The layout names only bundled elements. Another plugin's elements go where their author puts them,
after the listed ones in their place, and so does an element a later release adds to a bundled
plugin. Nothing is listed under `off`: everything it would hold is off by default already, and
listing it would stop a changed default from reaching anybody.

Reset to defaults and `rigline layout reset` go to this layout, not to nothing listed. Otherwise a
person's first reset would land on one long row, worse than where they started. *Plugin default* on
one element is unchanged, and `layout: {}` puts the whole layout at plugin defaults. The layout is a
constant in plugin-api's internal entry, which the engine and the panel both import, so Reset needs
nothing baked.

Somebody with no `config.yaml` gets this layout on update, including a person who used Rigline and
never changed anything. A file keeps what it says, even with no `layout` in it.

Rejected:

- Manifest defaults. A manifest names no row (D122) and no right side (D127). Elements at their
  defaults in one place sort by plugin, so a first row with session-id on both sides of worktree
  cannot be written as defaults at all.
- A layer under the person's layout. It needs rules for which list wins when both name an element,
  how its second row numbers against one the person makes, and what Save writes back. Written into
  the file, there are none.
- An absent `layout` key meaning the shipped layout. `writeLayout` drops the key when the last list
  empties, so a person sending every element to its plugin default would get the shipped layout
  back.

The cost: a later release that changes this layout reaches nobody who already has a file, which is
the trade a preset makes too (D131).

**Amends D122:** Rigline ships an arrangement of rows, of its bundled elements. **Amends D125:**
Reset to defaults goes to the shipped layout.

**D143. Rigline requires its companion (2026-10-20, Leo).** There is no functional Rigline without
a matching companion: Rigline is the engine, the injected host and the companion together. `rigline
install` puts the companion into VS Code, every injection a person runs makes sure it is there and
current, and nothing opts out of it. Somebody who does not want the companion does not want
Rigline, and `rigline uninstall` is how they leave. A machine that cannot install a VS Code
extension is outside the audience: it could not install an npm package that changes Claude Code
either. It is a major, 2.0.0. Plugins are not affected: a manifest is still `api: 1`, `ctx` and
`@rigline/plugin-api` lose nothing, and nothing compares a plugin's version with the engine's.

**Matching is D99's fingerprint, against the engine the companion runs**: the acquired engine in
`<RIGLINE_HOME>/engine`, recognised by its own path, or a checkout named by `rigline.enginePath`
(D94). A person's injecting verb installs the carried companion wherever a profile has another, and
self-update keeps it matching between those verbs. Any other engine, such as a plugin author's
workspace `@rigline/core`, counts any companion as current and installs only where a profile has
none. Replacing would match the companion to an engine it does not run, self-update would put it
back at the next start, and the next `dev` would replace it again. The time between the companion
moving the engine and the extension host restarting into the companion that engine carries is skew
that settles at the restart, and nothing refuses over it.

**The ensure step** is one function, `ensureCompanion`, run by `reinject` and once at the start of
`dev`, so every verb that injects for a person runs it, and it refuses only where a change is needed
and cannot be made. With no Claude Code installed it does not run, which leaves CI, WSL and a remote
host as they were. It reads the profiles with D100's reader, which needs no CLI and now gives each
profile's companion as its `extensions.json` entry names it. The targets are the profiles with
Claude Code, or the default profile where none lists it or the profiles cannot be read. Only where a
target is not current does it look for VS Code's CLI on `PATH`, refusing without one and naming the
fix, and install the carried VSIX: with `--force` where it replaces a companion, which a downgrade
after an engine rollback needs, and without it where the profile had none. Then it reads
`extensions.json` again and decides from that, never from the CLI's exit code, since a different
editor answering to `code` exits 0 having installed somewhere else. Every target current, it
injects; some, it injects and names the rest under *Needs you*; none, it refuses and injects
nothing. A refusal takes away no `restore` mark and undoes nothing already injected. The companion's
own runs and saves are exempt, since the companion updates and adds itself, and so is `install
--ext` (D118). `check` says what the step would do and installs nothing.

**What Rigline cannot see is closed from the other side.** Nothing tells the panel which profile it
is in, and the disabled list is in a profile's `state.vscdb`, which Rigline does not read. So every
person's verb and every companion start add the companion wherever a profile has Claude Code, and a
profile still without a working one is limited by itself. A Save there finds nothing, because the id
is held on the Marketplace (D93), and the panel's *unconfirmed* note names `rigline install`.

**`uninstall` is the whole of leaving.** It restores as `restore` does, leaving the mark; takes the
companion out of every profile that lists it through the editor's CLI, or says to do that from the
Extensions view where there is no CLI on `PATH`; and prints what it cannot do itself: reload every
window, `npm uninstall -g rigline`, and delete `~/.rigline`. Uninstalling from a profile stops a
running companion only at its window's next extension-host restart, and until then its runs would
undo the uninstall. So while the mark is there the engine offers a companion nothing:
`companion-status` answers `carried: null` and `companion-profiles` adds none. Being the engine's,
that holds a 1.x companion back too.

**The crossing from 1.x is the two commands a released 1.x companion and wrapper name**, `npm i -g
rigline@latest` and then `rigline vscode-setup`, in code nothing updates. So the 2.x wrapper counts
an installed engine of an older major as none, installs over it as on a first run, and moves from it
without the age and Node gates, since there is nothing it could stay on (D48, D116). `vscode-setup`
stays as a hidden alias of `install` that takes no flags. A newer major is still refused.

What went with optionality: Save's *Copy commands* fallback and the bake of whether a companion
answers, so Save is a link, or a disabled Save that says why where there is no token or the layout
is too large; the `companion` block in `config.yaml`, which the reader drops and nothing migrates;
`vscode-setup --remove` and `--profile`; and `watch`, since the companion is the watcher. The
`config.json` split (D91) goes in the same major, the alphas that wrote that file being long split.

Rejected:

- A recorded opt-out, which `--remove` would need so the next verb did not add the companion back.
  Leaving is `uninstall`.
- Asking the CLI whether each profile is current, which starts Electron per profile on every
  injection. The step reads files in the steady state and starts the CLI only to install.
- A `2.x` branch and a maintained 1.x line (D62), since nobody is on 1.x.

**Supersedes D80.** **Amends D99:** self-update stays, as the step between a person's runs, and its
rejection of `rigline update` installing the VSIX no longer holds. **Amends D100:** without
`skipProfiles`, `everyProfile`, the refusal to add over a different build, and the gate that adds
only in an editor where some profile has the companion already. **Extends D111:** under the mark the
engine offers a companion nothing, and `uninstall`, not `restore`, removes it. **Amends D115:**
`install` exits 1 where a target could not be made current, which only a major may add. **Amends
D93:** Save loses its gate on an installed companion, and the token stays. **Amends D94:** `install`
from a checkout is the developer's path `vscode-setup` was. **Amends D73:** an installed engine of an
older major is no engine. **Amends D62:** this major is built on `main`; the branch rule stands for
the next one, which will have users.

**D144. One look makes every profile's companion current, bounded by what it knows (2026-10-25,
Leo).** A profile with Claude Code holds the companion the engine carries, judged by D99's
fingerprint, and both looks apply that one rule: the ensure step before a person's injection
(D143), and the companion's look, `companion-profiles`, at every companion start. The companion's
look used to add a companion only where a profile had none, and self-update moved only the running
profile's, so a profile whose companion fell behind stayed behind until a person ran a verb there.

**The fingerprint carries the version's major.** D99 left `version` out so that a release which
leaves the companion alone reinstalls nothing, but the companion's behaviour depends on its version:
it hands its manifest's version to the wrapper's major gate. Read live on 2026-10-23: the companion's
bytes had not changed since 1.2.0, so 1.2.0, 2.0.0 and the carried 2.0.0 shared one fingerprint, two
profiles held 1.2.0, `install` and `check` called them current, and every start there failed the
major gate before self-update or the look could run. So D143's crossing left every profile but the
one a person's verb touched broken for good. Now the manifest is hashed with `version` cut to its
major: one reinstall per major, which is when the companion's behaviour changes, and none for a
patch or minor that leaves it alone.

**The companion's look replaces, but never at the carried version.** It can tell which engine its
own profile runs and not which engine another profile's companion runs, since `rigline.enginePath`
is per profile and a checkout build carries the release's version (D99). Replacing at the carried
version would re-extract the shared directory under a developer's running windows and fight their
checkout's `install`. A person's verb still replaces at the same version (D143). A checkout build at
an older version than a release's carried one is replaced, and the checkout's next `install` puts it
back, once per release. Targets are the ensure step's, so where `storage.json` is absent or
unreadable the look falls back to the default profile, which is usually the running one.

**Self-update no longer installs; the look is the companion's only way of installing a companion.**
It used VS Code's `workbench.extensions.installExtension` because, when it was built, profiles could
not be read and the API was the only way to name the profile the companion lives in. With the look
covering every profile, the running one included, the two would write one profile through two
mechanisms. What self-update did beyond installing falls out: once an install lands,
`extensions.json` lists the carried build and the next look skips it, so the `globalState` guard is
not needed; its same-version refusal is the look's; its *needs you* is the look's, once per distinct
failure. The engine keeps answering `companion-status` for companions released before this, which
self-update beside the look until their next restart; that skew settles and nothing is built for it.

**Every writer of a companion holds `<RIGLINE_HOME>/companion.lock`**: the look's install pass, the
ensure step's install pass, and `uninstall`'s removal. Under it the holder reads the profiles again,
and the look reads the `restore` mark again, so a second window that waited finds nothing to do and a
look that waited behind `uninstall` puts nothing back. It is not `inject.lock`, which is synchronous,
sized to a fifteen-second injection with a thirty-second wait, and taken by `restore`, the
blank-panel recovery, which must never refuse behind a VSIX install (D105). It has the home lock's
rules and is async, and it is never held across an injection, so nothing waits on both and nothing
nests. The steady state takes no lock: a look that finds every profile current from a first read
returns.

Read live in a scratch instance of VS Code with its own `--user-data-dir` and `--extensions-dir`: a
CLI `--install-extension` takes about 0.3 s with or without `--force`, and with or without a window
open on the profile. Installing where a profile had no companion starts it in that profile's open
window at once (D100). Replacing 1.2.0 with 2.0.0 under an open window extracts
`rigline.rigline-2.0.0` beside `rigline.rigline-1.2.0`, moves the profile's `extensions.json`, logs
"Extensions added from another source" in the shared process, and activates nothing: the running
companion runs on until an extension-host restart, so a replacement starts no burst of runs.

Rejected:

- Reading each profile's `settings.json` for `rigline.enginePath` and treating those profiles as
  running another engine. Exact, and it parses a JSONC file per profile at every start for a case
  only Rigline's own developers have, which the same-version bound already covers.
- Sharing `inject.lock`, for the reasons above.
- Keeping self-update beside the replacing look and covering the race with the lock. The lock
  cannot reach VS Code's API, so the race would stay.

**Amends D99:** the fingerprint carries the major, and self-update no longer installs; its
rejection of "a companion version that moves only when its bytes do" stands, since the version
still tracks releases. **Amends D100 and D143:** the companion's look replaces as well as adds,
never at the carried version, and under a lock. **Amends D105:** a second engine-side lock, for
companion writers.

**D145. An engine update that keeps failing wants a person (2026-10-25, Leo).** The companion logs a
failed engine update and stays green, carrying on with the engine it has, which is right for a
registry it cannot reach or a lock another run holds (D80 as D143 keeps it). It is wrong for a
version that cannot be installed: 2.0.1 reached `latest` depending on a `@rigline/plugin-api` that
was not yet published, and every 2.0.0 install failed at every start with `ETARGET`, green, with
nothing anywhere to say so. With the companion keeping everything current unattended (D144), staying
green there is staying behind unseen.

So the same version failing to install on two runs, with it still not installed, is *needs you*,
naming the version and the first line of the failure, and only where the status would otherwise be
green. The version is kept in the profile's `globalState` and cleared by an update that succeeds or
finds the engine current. Not counted: a failure with no version, which is a registry not reached,
and a held home lock, which `updateEngine` now marks `by: "lock"` and which several windows of one
profile starting together produce on first contact. Runs happen at a start or a new Claude Code
directory, so with one window open for days the second failure can be days after the first.

Rejected: counting failures across separate starts only, which needs a record of starts for what the
lock mark answers directly.

**Amends D80** as D143 keeps it: a repeated failure to install one version is not carried on from.

**D146. `release:finish` owns the verdict that a release is whole, and a scheduled check watches
the registry (2026-10-25, Leo).** Staging is consistent, but approval is per package and each one
moves that package's `latest`, so a release reaches users package by package. Approved on the
website in whatever order the checks finished, 2.0.1 put a core on `latest` that pinned a
plugin-api the registry did not have, for 43 hours, and nothing said so: the release run ends
before approval, and `release:finish` was the only thing that read the set and was optional once
the website had done the approving. 2.0.0 had done the same for about fourteen minutes, `rigline`
published before its core (`npm view <package> time`).

So `release:finish` approves all of the packages or none. It waits until each package still to
publish has a stage npm has finished checking, then approves through `npm stage approve`, which
takes the browser flow a security key can complete where pnpm's takes only a typed code. It
approves in an order derived from the manifests: each package after what it declares, and a
package that declares nothing in the set last, since it can only reach the set at runtime (D69).
The first refusal stops it, and it reads the registry back before it calls the release published.
`pnpm release` runs it after the push, so a release is one command that ends published. All the
packages still stage in one run, so npm's checks run side by side and the person is needed once,
when the slowest finishes. The website becomes the fallback.

And `registry.yml`, every three hours, reads the public registry: every dist-tag agreeing across
the packages, the most recently published version on all of them, and each dist-tag's set passing
`npm install --dry-run`. It never goes red over an unapproved stage. It catches what
`release:finish` cannot — a website approval left part-done, a set that breaks after shipping —
before D48's day lets companions move to it, though not before a first install does.

Rejected: holding `latest` back until the set is whole, the one arrangement where a partial
approval never reaches a user. It costs an authenticated retag per package every release, and it
reverses D61's *publish to the tag rather than move it*, for a route this makes the fallback.
Staging in waves, plugin-api first, which delays npm's slowest checks and adds an approval to
forget. Loosening the exact pins to `^`, which turns `ETARGET` into a pairing nobody tested and does
nothing for the packages that reach core at runtime.

**Amends D46:** approval is npm's, one package at a time in the derived order, rather than pnpm's
single batch, and that order replaces checking `rigline` beside core by hand.

**D147. Every panel shows the newest usage reading on the machine for its account (2026-10-26,
Leo).** The 5h and 7d windows reached a panel only from its own window's extension host, which
merges them and pushes them to that window's panels. A window's copy moved on its own turns and a
few `get_usage` reads, so one idle since lunch showed lunch while another spent the quota, and
usage-meter's pace, `used / elapsed`, drifted the frozen figure towards green. D129's "every panel
sees the same" held per window, not per account.

So the limits service shares readings on D141's channel, which reaches every editor-tab panel in
every window, and should reach every profile, since VS Code keeps the origin in application scope.

- **A reading carries when it was observed.** A session's `rate_limit_event`, read from the
  `io_message` carrying it, is stamped with the envelope's `hostForwardedAt`. The extension's
  `panel_usage_update` carries no time and is sometimes its hours-old seed for a new panel, so it
  counts as observed no later than it arrived.
- **The newest observation stands.** Where the times settle it, the newer reading stands whichever
  way the figure moves. Where they do not, a reading stands only by raising it: a later reset, or
  within one period more used. Resets an hour apart or nearer are one period, since the extension
  rounds one of its sources to the second. A stale seed cannot lower a fresher figure, and the next
  stamped reading corrects a wrong one.
- **Epoch time, with its one inaccuracy accepted (Leo).** Stamps are milliseconds since the epoch on
  one machine's clock, so time zones and DST do not move them. A clock corrected by hand or by NTP
  can let an older reading stand until the next turn.
- **Readings are keyed by account: the email address and the organisation's name, from
  `config.account`.** One address can hold a personal plan and a Team seat with separate limits. A
  panel that knows neither takes nothing and posts nothing. The key is a plain string, since a plugin
  already reads every message on the bus (authoring.md). A reading names no account, so the key is
  what the panel believes, and a tool swapping credentials under a running CLI can make it wrong
  until the next stamped reading.
- **A panel posts what its own sources changed, and never what it heard.** On learning its account
  it asks, and each panel holding a reading for that account answers. A window with both a sidebar
  and a tab bridges the two origins through its extension, which pushes to both.

Unchanged: `ctx.onUsageLimits` and its shape, and the `limits` contract's one message. The new taps
fall back to the old behaviour when absent, D129's exception for the auth messages. Claude Code's
own usage bars keep their window's copy, and Rigline sends nothing to bring them level.

Rejected: dating `panel_usage_update` with a host patch, a window reload and an anchor per version
for a message first-hand readings make a fallback. Keeping readings in the origin's `localStorage`,
which covers nothing: with no panel open nothing newer exists, and the sidebar's storage is its own.
A view across accounts, which is a rotation aid and a question for D77's document, not a feature.

**Amends D141:** the channel carries the host's messages about limits as well as saves, one
envelope with a body each type reads. **Amends D129:** the limits come from every panel on the
machine signed in to the account.

**D148. The corpus has a committed record, `packages/core/test/corpus.json`, which `pnpm corpus:add`
writes; the harness drives its newest version (2026-10-26).** The corpus directory is on one
machine and is not committed, so what CI can check about the harness's pin has to come from
committed files. `corpus:add` snapshots an installed version, adds it to the record and, when it is
the newest, runs `codegen` on it — so the record's newest and `generated.ts` move in one command,
and `page.test.ts` holds them together everywhere, CI included. The snapshot holds the injection
lock while it copies (D105), because the companion may be backing up and patching the same
directory, and a host patch leaves no marker a check of the copy could find.

Rejected: deriving the list from the corpus directory and the pin from `generated.ts`. CI cannot see
the directory, so it loses sight of skew, and every consequence then needs its own repair — a
release refusing to run without the corpus, a stand-in list where the corpus is absent, and the
whole harness tier skipping whenever an `install` has rewritten `generated.ts`. Having a script
rewrite the list and the pin in TypeScript source, which a data file makes unnecessary.

**D149. A release is cut only from a commit CI has been green on (2026-10-28, Leo).** `pnpm
release` asks for `ci.yml`'s verdict on the commit it would tag, after the local checks. Green
carries on, and a run still going is waited for. Anything else refuses: a failure, a cancelled or
timed-out run, no `gh`, and no run at all. `ci.yml` runs on every push to `main` and `*.x` with no
path filter, so no run means the commit was never pushed. `--skip-checks` is the one way past, as
it is for the local four.

Replaces a gate that refused only a known failure and carried on otherwise, so as to spare a
contributor without the GitHub CLI. That contributor does not exist: `gh` is already a release
requirement, and publishing takes the maintainer's npm second factor. The advisory gate passed over
exactly the case it exists for, a commit the matrix has never seen.

**D150. The editor context goes with a message only when ticked, by default (2026-11-23, Leo).**
Claude Code's panel adds the editor's state to every prompt, the selected lines as
`<ide_selection>` or the open file's path as `<ide_opened_file>`, and in the panel that block is the
only route to the model. Its chip offers an X, noticed after the turn has gone. Rigline inverts it:
its chip, `rigline/editor`, stands where Claude Code's was and names what is available beside an
empty checkbox, a tick sends it with the next message, and after that message the box is empty
again. `config.yaml`'s `editor.attach` is `ask`, the default, or `always`, which installs nothing
and leaves Claude Code's chip as it is. A value it does not know reads as `always`.

**Rigline's own, like D139's gate.** Rigline draws the control and owns the behaviour, and no plugin
gets a lever on what reaches the model, so there is no capability and nothing in `ctx`.

**On by default, where the gate and D120's writes wait for a person, because this only withholds.**
The hold is the panel's own X, `dismissSelection()`, and a tick is the panel's own update with the
dismissal cleared, so the panel composes every message itself and Rigline neither adds to one nor
reaches into one. The worst a wrong default can do is leave out a path or some lines the person did
not tick, and the chip shows what is left out, a click from sent. The
gate's default would hold a send nobody asked to have held; this one keeps back context nobody
chose to send. anthropic-compliance.md says so beside the gate's paragraph (D77), and stability.md
keeps the key, its values and the element's name.

**The hold is on the session, so every path to `send` agrees.** A subscriber on the session's
`selection` signal dismisses whatever the person has not ticked, synchronously, inside the panel's
setter and guarded so nothing it throws reaches Claude Code's code. The service holds every session
it finds above the footer spacer, on either half of React's pair, since a selection pushed to a
session off screen is still attached when it comes back. A tick also clears `lastSentSelection`,
without which two ticked messages on unchanged lines attach only the first. The reset follows the
send by reading the session: only `send` sets `lastSentSelection`, so a ticked session that has one
again has had its selection sent, and is held again on the next commit. A tick goes when the
selection empties, rather than waiting to attach whatever comes next.

**A stylesheet hides Claude Code's chip and the divider before it, and only while it agrees with
Rigline's.** A new session paints the chip for at least a frame before anything can find it, since
the panel seeds its selection as it makes it, and `display: none` adds no width to the footer's fit
ladder and mutates nothing inside it (D54). But a stylesheet hiding the panel's own disclosure is the
one way this could make things worse than doing nothing, so it goes in only once a session is held,
and if Claude Code's chip is there and the session under it still holds an unticked selection half a
second on, the service stops, takes the stylesheet out, puts back what it held, and says why in
*Diagnostics*. The session is what is asked, never the chip alone (amended 2026-12-22): from 2.1.336
the new look draws the chip on after its selection has gone, for as long as an edit's card covers the
composer, and reading that as an attachment stopped a hold that was working. Switching to
`always` live puts back what was held too, so Claude Code's chip shows the selection at once.

**Gaps are scoped by feature.** The panel-session layer's gaps carry `refuses`, so the four members
the hold needs refuse only the editor context, and the footer's `session` prop and `subscribe` refuse
both it and the model capabilities. The hold also rests on the anchors `selectionChip` and
`selectionDivider`; any of these missing leaves Claude Code's chip in place and fails the check by
name.

Rejected:

- Stripping the block from the outgoing `io_message`. The transcript row would show an attachment
  the model never got; `lastSentSelection` would record it as sent, so a later tick on the same lines
  would attach nothing; and the bus never unwraps `io_message`.
- Dismissing at submit, as the gate holds a send. It covers only the sends it intercepts, where
  holding the state covers every path to `send`.
- Tapping `io_message` for the reset. It would clone every streamed record for one bit the session
  already holds, and need a channel-to-session map the session makes unnecessary.

**D151. A post that arrives in frames is joined by the app's own rule, and one the host cannot join
is an error with nothing tapped (2026-12-09).** From 2.1.340 the extension host sends a post it
estimates at 128 KiB or more as `parts`, a list of UTF-8 JSON frames, in place of `message`: a
session load is its envelope and then its messages in slices, anything else one frame. The pre
hook's listener joins them before anything reads the post, by the rule the app's own listener
applies, so every tap and every ask sees the post it would have seen whole. The frames are read and
never consumed, because the app's listener runs next and joins them by taking them off the same
array.

A frame that will not decode, and a post in several frames that is not a session load, are a host
error naming the post's type, and nothing is tapped. A post put together wrong is worse handed on
than dropped, and the error is how a new framing shows in a report — this one cost every reopened
session its times for a version with nothing anywhere saying why. Evidence and the threshold are in
[research/framed-posts.md](research/framed-posts.md).

**D152. When the prompt cache lapses, as a host service, and a clock that stands in for Claude
Code's own (2026-12-09, Leo).** From 2.1.340 the panel's new look draws its prompt-cache indicator
only once the cache is cold, and puts a warm cache's minutes left on the model pill's tooltip, so
telling ten minutes left from fifty takes a hover. `uses.promptCache` grants `ctx.onPromptCache`,
handing `{ expiresAt, ttl, compacted }`, and the bundled `cache-clock` draws it as a clock with the
minutes left, red once the cache has lapsed. The reads are
[research/prompt-cache.md](research/prompt-cache.md).

- **Derived from the records, by the panel's own rule**, not read off the panel. Its figure is an
  English tooltip that exists only while warm, and the records carry everything it is computed
  from: the API's `usage`, which works on every version Rigline supports, including those from
  before the indicator. A wrong anchor or lifetime would be a plausible figure, which is P5's case
  for the host, as D121 was for context.
- **The rule** is the panel's: the lifetime from the reply's `cache_creation`, the anchor at the
  request, the main conversation's records only, a compaction cold until the next reply. Live
  records are received at the envelope's `hostForwardedAt`, never at the tap, since the replay
  buffer hands early records to a late tap; before 2.1.300, which has no stamp, at `Date.now()`, as
  the panel times them.
- **A session load replaces what is held.** The panel loads only its own session, and the
  transcript on disk is the whole account of it, so a reload or a reopened session starts at the
  right minute. A launch starts from nothing only when it is fresh and follows another conversation;
  a page's first channel is the session it loaded, whichever arrives first.
- **The service publishes on a reply or a compaction, never on a timer.** Whether `expiresAt` has
  passed is the plugin's comparison with the clock, so nothing ticks in the host.

**Claude Code's indicator is hidden while ours is on the page (Leo).** Kept red, ours would sit
beside the panel's own red clock for as long as the cache is cold, which D130's width rule forbids.
So `cache-clock` hides the panel's indicator by the anchor `cacheIndicator`, with one rule keyed to
its own element being in the document: `body:has(.rigline-cache-clock)`. Every way ours is absent,
placed `off`, the plugin disabled, or the element failing, brings the panel's back with no code
deciding it, as the editor hold hides the selection chip (D150). The anchor is optional, so the
plugin loads on a version without the indicator and hides nothing there.

Not built, each a gap a person may see and none moving the figure in an ordinary local window:

- **In doubt.** The panel withholds its warm figure after a model, effort or thinking change, since
  the next request may not read the cache. The cache still lapses when the clock says; reading those
  changes would need taps on several outbound requests.
- **A remote window's clock.** `hostForwardedAt` is the remote host's clock there, which the panel
  corrects for and this does not, so any skew between the machines shows in the figure.
- **Side questions** re-anchor the panel's clock while warm and not this one, which can go red early
  after one.

**Amended (2026-12-10, Leo): the panel's own record, and red when a setting has moved.** The
service no longer derives the cache from the records. The panel's session holds its own record,
`promptCacheRecord`, in every corpus version from 2.1.268, by an unminified field beside the
`modelSelection` and `effortLevel` the models service reads; the service reads it the same way,
finding the session above `footerSpacer` on each commit, and the panel-session layer asserts the
field at harvest (P1). Weighed against our own copy of the rule:

- **A clock standing in for the panel's must show the panel's number.** It hides the panel's
  indicator, so where the two disagree a person sees a different answer with nothing to compare it
  to. A copy of the rule drifts in silence when the panel's moves, and the panel's did move between
  2.1.268 and 2.1.340; a renamed field refuses the capability by name.
- **The record already has what the copy lacked**: the correction for a remote host's clock, side
  questions, a session moved in from the web, and each version's handling of a compaction.
- The cost is reading the panel's internals rather than the protocol, which the models service
  already does. Our derivation is in `1ac7f01`, which the service's source names where it reads the
  record.

**`changed`** joins what a plugin is handed: the settings that differ from those live when the
record's reply arrived, so the next request will not read the cache. Anthropic's caching reference
and the CLI agree that a different model, effort, thinking setting or fast mode misses
([research/prompt-cache.md](research/prompt-cache.md)), and switching back reads the old cache
again, so `changed` empties then. The panel's own *in doubt* flag only ever switches on, and only
withholds a figure, so this is the service's. A setting counts only where both sides are known:
effort where the model takes it and thinking level where it does not, and a reset to the panel's
default claims nothing. The model is compared by its resolved id with the 1M suffix kept where the
alias carries it, since Claude Code drops the suffix wherever it has no effect. A session opened from
history takes the settings live at that moment as its starting point, so a change before opening is
not seen. `cache-clock` shows `changed` as red, with the setting and the time the cache lasts until.

The gaps listed above for the derivation are closed by the record, apart from in doubt, which
`changed` replaces.

**D153. *Needs you* means the person reading it (2026-12-17, Leo).** The status item read *needs you*
for anything wrong, and most of it was ours: of nine runs in one machine's logs that showed it, eight
were `worktree`'s optional host patch not applying on 2.1.350. Every user was told they were needed,
and nothing they could do would end it.

A line needs you when you can end it on your own machine. Otherwise it waits on a release. The engine
sorts each line where it writes it, since only it knows the cause, and the report prints both lists
whatever anybody's settings say: *Waiting on a release*, then *Needs you*, still last (D98).

- **Waiting:** a Claude Code version Rigline cannot read; an anchor the table does not resolve, or
  resolves to several places, or could not count; a bundled plugin refused; any plugin loading
  without an optional part, since it loads.
- **Yours:** the files under `~/.rigline`, the Claude Code directories, a companion that could not be
  installed, a version `check` finds not injected, and a plugin you added that is refused. Nothing
  updates an added plugin unasked, so that line is all that says to run `rigline update`, and
  `rigline disable` ends it where no update helps. It goes on showing until one of them does.

**Exit 1 is for something that needs you, or a version left without Rigline.** So an anchor or an
optional part that has gone exits 0, where it exited 1. A version Rigline cannot read still exits 1,
which is how the companion tells it from the rest of what waits.

**In the companion**, what waits leaves the status green, with a line in the tooltip. A version left
without Rigline reads *Rigline: waiting for an update*, with no warning colour: green would be false
(P8), and the companion takes the release by itself. An engine that keeps failing to update comes
before it (D145), since then it does not. An engine that exits non-zero with no reason crashed, so it
reads *Rigline: failed*.

**`rigline.maintainerAlerts`**, off by default, makes what waits read *needs you* as well, for whoever
makes the release. It is a VS Code setting because it changes the status item alone, and
application-scoped so that it is set once for every profile and Settings Sync carries it between
machines.

**On the RIG pill**, red says something in this panel is not working, which is a different claim, so
most of what turns it red stays. Three of the host's checks only repeat what the install filed as
waiting: the anchor table, a bundled plugin refused, and an element whose place is gone. Those answer
`waiting`, listed as `WAIT` in *Diagnostics* and the copied report and never counted on the pill. A
refused plugin the person added still fails, as does an anchor their `anchors.json` names; the
registry bakes both. Everything the install cannot see stays red whoever mends it, since the pill is
the only sign of it and *Copy report* the only way it reaches us. So do the model gate and the editor
context when Claude Code changes under them: the person asked for something to be held, and it is not.

`waiting` is the host's alone. `ctx.check` keeps its three verdicts, and a plugin answering a fourth
has answered nonsense (D65). `maintainerAlerts` has no part in the pill: it reads *needs you* for the
same three already, and a panel cannot read a VS Code setting.

Accepted: D145's *needs you* can be a bad release rather than the machine, and the companion cannot
tell which. D146's registry check watches for the first. And a person whose bundled plugin has gone
sees a plain pill, with the reason in *Diagnostics*.

Rejected:

- Sorting in the companion, by the lines' wording. A reworded line would change sides unseen.
- The setting deciding what the engine prints or exits with. The log would then depend on it.

**Amends D27, D98, D104 and D115**, as each says.
