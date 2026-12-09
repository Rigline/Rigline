# Verification: four tiers, and knowing which one a question belongs to

Rigline's tests answer four different kinds of question, against four different things, and most
of the work is putting a question in the right place. A question about a regex against a real bundle
belongs to the corpus; a question about whether a decoration survives a re-render belongs to a
browser; a question about what a person who installed from npm actually gets belongs to the tarball;
and a question about whether the whole thing works in the actual extension belongs to the live
panel's *Diagnostics*, and nothing else can answer it. The reasoning is D36 and D39 in
[decisions.md](decisions.md).

Everything but the live panel runs under one `pnpm test`.

A tier's number is what it is called, not how close it is to a real editor. Tier 4 arrived last and
is the cheapest of the four; it sits at the end because that is where a new one goes.

## The rule that comes before the tiers

**Never point a test at the live extension directory** (D39). A failing assertion mid-test leaves a
real install half-patched, and the panel renders blank when the static import is broken. Tests work
over throwaway copies (`mkdtempSync`) and over the corpus, which is read-only by convention and
outside the repo.

The same holds for the home. A test that drives `update` or `check` sets `RIGLINE_HOME` to
a temporary directory, as `flow.test.ts` does, since every path the flow defaults to is under it:
`anchors.json`, the baseline, and `inject.lock`. Without that, the suite writes the lock into the
developer's own home, and resolves anchors against their `anchors.json`, so it passes or fails
depending on the machine.

And for VS Code. Every injection a person runs reads VS Code's profiles and may install the
companion through `code` (D143), and those are found through `PATH`, `APPDATA`, `XDG_CONFIG_HOME`
and the `VSCODE_*` variables, none of which a mocked `homedir` moves. A test that runs an injecting
verb takes the editor-free environment in `packages/core/test/sandbox.ts` for the whole file, as
`main.test.ts` does with `editorlessStubs` and the packed tests with `editorless`. The guard in
`main.test.ts` runs `install` over a fixture and fails if a profile read or an editor search left
the scratch home.

An `install` over an installed fixture, rather than `--ext`, also rewrites the `generated.ts` in the
working directory, which under vitest is this checkout's root. Point `process.cwd` at the scratch
home in any test that does it, or the committed harvest becomes the fixture's and every plugin's
typecheck fails on the next run.

## A test whose pass is an absence must first prove the trigger fired

Half the assertions worth making about this project are negative: no notification, no rewrite, no
reaction. Every one of them passes just as convincingly when the thing under test never ran, and
that failure is invisible — it looks exactly like success and arrives faster.

It has been read wrong twice. A companion test that asserted silence after an extension replacement
passed while the replacement went into a profile the window did not use, onto a version whose
directory already existed; nothing moved, so nothing fired, so the silence meant nothing. The same
shape a layer down: "the second run wrote nothing" is worthless unless the first run wrote
something.

**So a negative assertion carries a positive one.** Name the observable that proves the trigger
arrived — the log line, the changed mtime, the new directory — and assert that too, in the same
test or the same live read. Where the trigger is a person's command, check its effect on disk rather
than its exit code: an install that resolved to a version already present reports success and
changes nothing.

This is not tier-specific. In tier 1 it is the assertion above the one you meant to write; in tier 4
it is the line you look for in the output channel before concluding that the silence after it was
the designed silence.

## A write is checked on the panel's own controls, never on what was sent

A capability that changes something in Claude Code is verified by what Claude Code's own controls
show afterwards. That a request went out proves only that it went out: the harness's host is a
reply table that never acts on a write, so "the right `set_model` was sent" passed while the real
panel went on showing the old model (D120 as amended). The harness renders the real panel, so the
assertion that would have caught it was always available — after the click, read the panel's own
picker.

Two habits come with it. **A fake reply carries what the real host sends, read in its bundle**, not
what the code under test expects: a reply shaped by the same belief as the code agrees with it by
construction, which is how `set_model_response.applied` was a string in both for a whole release
cycle. And **a test written for a bug that got through is run once against the old code**, to see it
fail; one that cannot is not the test that was missing.

Even so, what Claude Code does with a write is a live-panel question. A capability that writes is
not built until somebody has used it there.

## A step nobody has run is a defect, not a gap

A claim nothing has exercised — a pipeline step, a live acceptance read — is carried as *unrun* until
something does, and is discharged at the first release that makes it possible. Green tiers around it
are not evidence for it: the first release driven end to end found five things the pipeline asserted,
and none of them was true.

## Tier 1: Node, under vitest

Pure functions and file transforms: every harvest layer, the diff and its successor suggestions,
codegen's byte-stability, the injector, discovery and registry baking, every capability contract's
`violation` and `summary`, the manifest reader and the JSON schema, the anchor resolver and the
override merge, the tarball reader, the registry client with its fetch injected.

The engine's verbs are driven through `runEngine` in `engine/main.test.ts`, with `homedir()` mocked
to a temporary directory, so both `EXTENSIONS_DIR` and `RIGLINE_HOME` are scratch. The file refuses
to run if the mock missed (D39). What needs an installed extension belongs in the flow's tests
instead, since `pluginOptions` asserts the build is current.

The built `pre.js` is tested here too, against a stubbed `acquireVsCodeApi` in the same process:
immutability, envelope unwrapping, the buffer, the chain, resend, the counts. It needs no DOM, so it
does not need a browser.

Two sources of bundle text, and the difference matters:

- **Synthetic fixtures** (`packages/core/test/fixtures.ts`) pin a pattern's edges — the hyphenated
  local name, the lazily-initialised module map, the `sessionId:"abc123_OOQiHg"` near-miss, a
  payload whose value is a call or an array. They are built to clear every layer's floor, so an
  install test can run against a fixture extension end to end.
- **The corpus** (`c:\dev\kb\vscode-claude-code-versions\<version>\`, one directory per version
  holding `extension.js`, `package.json` and what the extension ships in `webview/`, which from
  2.1.336 includes the files the bundle loads lazily, `math.js` among them) is the only
  guard against a regex drifting away from real minified output. A test that needs a version it does
  not have **skips with a reason** rather than failing, so a fresh clone is not blocked on a
  download — but a machine that develops Rigline should have it. The ground-truth tests sweep every
  version in `packages/core/test/corpus.json`, the committed record of the corpus; the harness
  drives the newest of them, `HARNESS_VERSION`, which the committed `generated.ts` is harvested
  from (D148).

Both are also read a second way: rewritten by Rolldown, whose minifier quotes differently from
Claude Code's bundler, and held to the same harvest (`minifier.test.ts`, D101). That covers a change
of bundler, which neither source shows on its own.

### Adding a version to the corpus

    pnpm build
    pnpm corpus:add [version]    # the newest installed by default
    pnpm typecheck
    pnpm test

then read what moved and commit `corpus.json` and `generated.ts` (D148). The command:

- Copies the extension's own bytes, never its injected ones: the bundles a harvest would read, which
  is the backup where one is current, and the rest of `webview/` but Rigline's own `rigline/`, which
  the harness serves. It holds the injection lock while it does, so the companion
  cannot patch the directory mid-copy, and refuses a directory still being installed (D81) or a
  webview bundle that contains `rigline`. A host patch leaves no marker to look for, so that half
  rests on the backup and the lock.
- Records a version already snapshotted but not yet recorded, as one taken before an update deleted
  it is, when every file it would copy matches the snapshot's, and otherwise refuses naming the file
  that does not. It never writes over a snapshot, and files only the snapshot has, its `notes/`
  among them, are not compared.
- Adds the version to `corpus.json` and prints `rigline diff` against the version below it.
- When the version is now the newest, runs `codegen` on the new corpus directory, which rewrites
  `generated.ts` and so moves the harness, and reports any anchor the version leaves ambiguous. A
  missing one shows in the counts and fails `resolve.test.ts`. An older version, fetched as a VSIX
  and installed, joins the sweep and moves nothing.

A new version also adds its corpus tests to the Linux checkout's skip count
([releasing.md](releasing.md)).

The injector's fixtures deliberately carry CRLF line endings and non-ASCII bytes, because
byte-faithful I/O is the property under test (D37): text-mode I/O on Windows rewrites every line
ending and turns a 133-byte patch into a 2.2 KB one.

Tests resolve `@rigline/plugin-api` and `@rigline/core` to their **sources**, through aliases in
`vitest.config.ts`, so a test never runs against a stale `dist/`. Builds and typechecks resolve
through each package's exports, as a consumer would.

### The compile test

`packages/core/test/compile.test.ts` drives `tsc` in a child process, because it asks the one
question no runtime test can: does a plugin author find out *while typing* that they have paired a
class with the wrong module or named a message that does not exist.

Both halves of D40 are asserted. With a harvest, the unions narrow and a wrong pair is an error;
with no harvest, every union widens to `string` and the same source compiles — which is what lets a
freshly scaffolded plugin build before codegen has ever run. The augmentation is written *outside*
the fixture plugin's directory and pulled in by the tsconfig, because that is the arrangement the
template needs: one harvest at a workspace root serving every plugin in the repository (D50).

It is worth the child process. A module augmentation resolving and merging across a program boundary
is exactly the kind of property that works when it is set up and quietly stops working a year later.

## Tier 2: the harness, over the real bundle

`packages/harness` boots the extension's **actual webview bundle** from a corpus snapshot, in
headless Chromium, with a faked `acquireVsCodeApi` and a scripted host — no VS Code, no install, and
no reload loop. It answers everything about host and plugin DOM behaviour: does a mount land beside
the right anchor, survive a re-render, keep registry order; does a refusal leave the other plugins
alone; does a rewrite reach the wire; does a decoration find its row.

Four pieces:

- **The fixture page** (`page.ts`) reproduces the extension's own `getHtmlForWebview` template: the
  three `window.IS_*` globals, `#root`, a CSP close to the real one, and an inline script defining
  `acquireVsCodeApi` before the module script runs. It hard-codes no identifier from any bundle,
  only the boot contract every version relies on, so one page serves every corpus version. It
  renders either of the two looks the extension gives a window (below).
- **The fake host** is a reply table keyed by the outbound request's inner type — a plain table, not
  a stateful mock, because the real host's behaviour is not what is under test. It is seeded with
  the boot floor every surface needs; `get_claude_state`'s `config.openNewInTab` is set true because
  that is what makes the app's own tab-title effect actually call `renameTab()`, turning a dead
  branch into something a rewrite test can observe. `test/page.test.ts` holds each key to a real
  message type and each reply to the one the harvest pairs with its request, reading the committed
  `generated.ts`, so it runs without corpus or browser and is exact only while that file and
  `HARNESS_VERSION` are the same extension. Only opening a saved session (`appSession`, below) makes
  the app post `update_session_state`, and no test of a session id does that yet, so session-id's
  click-to-copy is not covered at this tier.
- **`appModels`** boots the fake host offering a model list and launching on a model and an
  effort, so the panel seeds its own session as it does live; a test of what is live boots with it
  rather than pushing `update_state`, which never moves a running session's picker. The shapes the
  panel needs are the real host's: `claudeSettings` with `effective` and `sources` beside
  `applied`, and `applied.model` a concrete id. Without either, boot fails as a timeout waiting for
  the model pill, and the reason is a page error in `consoleErrors`. A pushed `update_state` keeps
  `authStatus`, or the panel drops to its sign-in screen.
- **`appSession`** gives the fake host a session saved on disk: it lists it and answers
  `get_session_request` for it, and a test opens it by pushing the host's own `activate_session`.
  Every post the fake host makes goes out as the real host's does from 2.1.340: `message` under
  131,072 characters of JSON and `parts` from there up, a session load as its envelope and then
  slices of its messages (D151). `__harness.framed` records each framed post's frame count, so a test
  can show the framing happened rather than assume it.
- **`preparePayload`** writes exactly what a real injector would leave on disk: `pre.js` and
  `post.js` copied from `@rigline/core`'s `dist/bundled`, `generated.js` harvested fresh from the
  corpus version, a `registry.js` baking whichever fixture plugins the test wants, and each plugin's
  source as a module string. From `dist/bundled` rather than from `packages/host/dist`, so this tier
  drives the bytes a user gets rather than a second source of truth (D71).
- **`register(version)`** launches one browser per file and gives each test its own payload, server
  and page. Per-test on purpose: a plugin deliberately made to fail writes an expected
  `console.error`, and a shared page would leak it into an unrelated test's assertions.

**The tier runs twice, once in each look.** The extension chooses a look per window, and for the
new one `getHtmlForWebview` links `newLook.css` in place of `index.css` and puts `data-look="new"` on
the body. The webview gates much of its own behaviour on that mark: the footer's squeeze, the V2
menus, its own tooltips. `vitest.config.ts` has a `harness-old` and a `harness-new` project, which
differ only in `RIGLINE_HARNESS_LOOK`. `runLook()` reads it, `boot({ look })` overrides it for one
test, and `pnpm vitest --project harness-new` runs one look. Where a test meets a difference, it
asserts both halves rather than skipping one:

- At fit stage 2 the old look moves the model pill into `modelPillRow`. The new look keeps the pill
  in the footer and may squeeze or lower parts of it, setting `data-squeeze` and `data-lowered`;
  from 2.1.340 it squeezes only the agents pill, which the harness never draws, so a harness footer
  only changes stage. Wait for `data-fit-stage="2"`, never for the pill row, and count a settled
  footer with `footerChanges()`, which watches all three attributes.
- While an element is hovered or focused, the new look's tooltip moves its `title` into `data-tip`.
  Read a tip with `tipOf()`.
- The new look asks the host for the theme's token colours (`get_code_colors`) and throws on a reply
  without them, so the fake host gives the real host's answer for a window with no theme.

Two details that were each a debugging session before they were code:

**`boot()` waits on `diagnostics.bufferSealed`, not on the app's own markup.** The pre hook is
static but `post.js` loads dynamically, so the app can be fully rendered before a single plugin's
`setup()` has run. A test that waits on a node its own plugin placed gets the synchronisation for
free; one that reads what `setup()` installed on `window`, or pushes a message expecting a tap to be
listening, does not — and it fails only when the machine is loaded enough to widen the window, which
is the whole suite and never the test alone. `bufferSealed` is set in the `finally` of the
plugin-loading loop, so it means *every plugin has had its chance*, refusals included.

**A failed test prints what each of its panels held**: the page's console errors and the kernel's
diagnostics, read before the page closes. Read them before the assertion. `boot()` accepts a plugin
that did not load, because a refusal is something tests are about, so a wait for what that plugin
draws times out with the app itself healthy; the plugin's own reason is in the report.

**A module the page could not fetch is the machine's, not the code's.** `Failed to fetch dynamically
imported module` beside `net::ERR_NO_BUFFER_SPACE` is Windows refusing the socket: with WSL2 or
Hyper-V installed and the default dynamic port range, about one connection in 16,384 fails, however
few ports are in use, and one shared chunk failing takes every plugin importing it. The cause and the
one-off command that ends it are in `c:\dev\knowledge\workstation.md`.

**`bufferSealed` does not mean the shell has loaded.** The shell — the RIG pill, its own
`style[data-rigline-style="rigline"]`, Rigline's own elements — starts after the seal and imports
`runtime/shell.js`, so a count of Rigline-owned nodes taken straight after `boot()` races it and
flips with load. Count only the nodes the test is about, or wait for the shell.

**To assert that something survives a panel's read, wait for the read.** A read is an `import()` of
`registry.js?read=N`, so `page.waitForResponse` on that URL, then a tick, is when the panel has taken
it in. An assertion made before then passes whatever the read would have done: the broadcast's
optimistic hold looked tested until the hold was switched off and the layout case still passed.

**A pushed reply reaches Rigline's taps and not the app.** The app settles a `response` by its own
`requestId`, so one a test invents is dropped with a warning after the taps have seen it: a service
learns from it and the panel's own controls do not. To move the panel itself — its model picker,
its pill — push the inbound request the extension host would, which for the model list is
`update_state` carrying `config` beside `state`. Keep `authStatus` in that `state`: the app
replaces its whole state with each one pushed and reads `authStatus` off it, null when absent.

**`remove` stands up an extension update in front of the real bundle.** It deletes named anchors,
modules or message types from the tables the loader reads, leaving the bundle itself untouched —
which is precisely the state a plugin meets on the morning after an update it has not caught up
with, and a state no harvest would ever produce. An anchor is removed from all three tables at once
(class, selector and reason), because an anchor that resolved to no class but still to a selector
would leave `watch` finding the element the test says has gone.

**Rebuild before running these.** `preparePayload` copies `dist/bundled/{pre,post}.js`, so vitest
alone exercises whatever was last built. A change to
the host with no `pnpm build` would give a green run against the previous payload — a result about
code that is not loaded, which is worse than a red one — or a failure you then debug in source that
was never running. `bundledDir()` refuses rather than letting either happen, and it carries the
whole chain rather than the half `preparePayload` used to: `dist/bundled` newer than
`packages/host/dist` and each `plugins/*/dist`, *and* each of those newer than its own `src` — since
a stale `host/dist` copied faithfully into a newer `bundled` passes the first link on its own. The
refusal names the build command. The rule used to live in `CLAUDE.md` and rely on everybody
remembering it.

**The harness footer fits at any width.** Without `appModels` the fake host configures no models, so
the model pill is nearly empty and the fit ladder never leaves stage 0. A test about fit stages widens the pill with a
stylesheet — `.inputFooter_gGYT1w .modelPill_gGYT1w{min-width:240px}`, which the ladder measures as
a long model name — and then narrows the viewport. A stylesheet is not a mutation inside the footer,
so it does not reset the ladder itself. At 400px wide that reaches stage 2 in both looks.

**From 2.1.300 the app holds every transcript row hidden for twenty seconds.** A row whose standing
is *held* renders with an inline `visibility: hidden` until the app's own hook engine answers for it
— so that text its hooks would redact is never shown first — and with no engine answering, the hold
expires on a 20s timer from the moment the channel opens. The fake host answers nothing, so every
row in the fixture page is hidden for the whole of a test's life. Layout is unaffected, so positions,
classes, paddings and mounts all still mean what they did; what is no longer readable at this tier
is *whether something is visible*, because `getComputedStyle` inherits the row's `hidden`. Ask the
rule instead — `element.matches(theSelector)` — and keep `getBoundingClientRect` for the box. A read
that wants to screenshot the transcript waits the hold out.

**The harness's only launch is at boot**, before any plugin loads, so a service sees it replayed
after it was posted. Something that reacts to a `launch_claude` by sending — an ask — is in the
opposite order live, where a session opened later launches with the plugins already listening. That
ordering is pinned in `pre.test.ts`; the harness cannot show it (D121).

**A second session in the panel needs `openNewInTab` off first.** `init` sets it true, so a pushed
`create_new_conversation` asks the host for a new editor tab, and the panel keeps the session it
had. Push `update_state` with `openNewInTab: false`, keeping `authStatus`, and the same push then
creates and activates a new session.

**A question about a transient polls every animation frame.** The panel reads its checks once a
second, which lands in the frame between React moving a node and the pass moving it back only
sometimes — live, a blip on the RIG pill. A harness case asking whether that ever happens reads the
checks in a `requestAnimationFrame` loop, and asserts the trigger was seen as well as the failure
not. Counting frames beats a `MutationObserver` on an element found at boot, too: a new session
brings a new composer footer, so an observer on the old one sees nothing of what the new one draws.

**An exploratory read lives in `.local/reads/`**, which is gitignored: a measurement taken to inform
a plan rather than a property to keep. It gets a `vitest.config.ts` of its own that spreads the
root's, sets `root` to the repository and `include` to itself, and clears `projects`, which would
otherwise take over from that `include`. It runs with
`--reporter=verbose`, since the default reporter hides a passing test's output. What it finds goes
into the plan; the file does not ship.

**Look at a UI change before calling it done.** Assertions check where things are, not how they
read, and a marker drawn over a label passes every one of them. A read that boots the harness and
calls `page.screenshot()` shows the real composer with Rigline's layer over it — without VS Code's
theme, whose colours only tier 3 shows.

### The suite leaves the machine room

`vitest.config.ts` caps the workers at six. Vitest's default is the cores less one, and a harness worker
is node and a browser of several processes, so the default saturates the machine by itself. Chromium
cannot exit while every core is busy: its shutdown waits on threads it runs below normal priority,
which Windows starves, so a close that takes 80ms takes 2 to 30 seconds and the file fails on a hook
after all its tests passed. Measured on 24 cores, 2026-11-23, as the suite's wall time and its slowest
browser exit:

| other load | default, 23 workers | 12 | 8 | 6 |
| --- | --- | --- | --- | --- |
| none | 51s, 2.2s | 47s, 0.2s | 46s, 0.2s | 46s, 0.2s |
| 3 cores busy | 51s, 2.0s | 48s, 0.3s | 47s, 0.2s | 48s, 0.2s |
| 10 cores busy | 60s, 8.3s | | 50s, 0.2s | 50s, 0.2s |
| a second suite | 64s, 10.2s | 55s, 3.3s | 54s, 0.5s | 52s, 0.2s |

More workers buy nothing because `kernel.test.ts` is one sequential file that takes about as long as
the whole run. A limit on the harness alone costs more than it saves: Vitest runs projects with
different limits one after another. The browser's close is given longer than the 30 seconds after which
Playwright kills it, so a slow exit is never a failure of its own.

That the starved threads are the cause is measured, not read: 28 browsers launched at once exit in 0.2
to 0.9 seconds when the cores are held by idle-priority work, and 2.6 to 24.6 when it is normal-priority.
Chromium's [shutdown.md](https://chromium.googlesource.com/chromium/src/+/main/docs/shutdown.md) (Step 3)
says the main thread blocks on thread-pool tasks already running, and
[platform_thread_win.cc](https://chromium.googlesource.com/chromium/src/+/main/base/threading/platform_thread_win.cc)
that background threads run at the lowest priority; no source found joins the two.

A file skips, with a reason, when the corpus lacks its version or Chromium will not launch — and the
reason says which. After a Playwright bump, the browser it needs is usually what's missing, and
then every harness file skips. Install it with `pnpm --filter @rigline/harness exec playwright
install chromium`. The command the reason suggests, `pnpm exec playwright install`, finds no
`playwright` at the root.

## Tier 3: the panel, in the real extension

*Diagnostics*, Rigline's own entry in its menu, shows every contributor's checks in the actual
webview, and is the only tier that exercises the real extension host, the real CSP, the real React
build and the real install.

**A check is contributed** (D63). The kernel and each capability module contribute the host's lines
under `rigline`; every plugin contributes its own through `ctx.check`, under its own name. So the
panel answers *which part of this is broken* — and a plugin, which is precisely the thing whose
failure was invisible, now has somewhere to say what working would look like.

`plugins/probe` is one contributor among several, which is the test of whether the shape is right. It
keeps only what is an experiment rather than a reading: register a tap and check the tap saw the
app's original, rewrite twice and check the chain composed. It reaches everything through `ctx`,
exactly as a third-party plugin would, which is what makes an all-green badge evidence rather than
self-assessment. *Diagnostics* itself is the host's, so the lines behind the badge's count are there
with the probe switched off (D119).

The verdict logic behind `rigline` is pure and tested in Node, in
[verdicts.test.ts](../packages/host/test/verdicts.test.ts), with the registry's own behaviour — a
throwing check, a malformed one, the grouping — beside it in `checks.test.ts`, and the report's text
in `report.test.ts`. Tier 2 proves the registry and *Diagnostics* end to end through the real `ctx`,
in [kernel.test.ts](../packages/harness/test/kernel.test.ts). What is left for this tier is the
thing none of them can answer: whether the lines are true of a real panel.

Three verdicts, and **`n/a` is a real state**: a check that cannot apply on this surface, or has had
no opportunity yet, says so instead of guessing. The panel, the badge count and the clipboard are
all built from one run of the registry, so they cannot disagree about what a check found.

A question about how something looks, before anything is built for it, is a snippet pasted into
*Developer: Open Webview Developer Tools* that places the candidates in the real panel to be
compared by eye.

The loop is: `pnpm build`, `pnpm rigline install`, *Developer: Reload Webviews*, read the `RIG`
badge — on the full editor, the sidebar and the session list, because the three surfaces differ in
what exists to check.

A read that would cost a reload of the window you work in, or that needs a click VS Code itself
routes, can run in a second, isolated VS Code driven over CDP. It uses a copy of the extension with
this checkout's payload injected against a scratch home; the recipe is in
`c:\dev\knowledge\vscode-extension-internals.md`. The Layout submenu's Save was read there end to
end, except for one leg it cannot reach: the engine re-injects `~/.vscode/extensions` whoever runs
it. So the real companion running the real `layout save` is unrun until the first release that
carries both.

Its copied report also carries the numbers nothing else can produce: the meters' peaks, the mount
counters, and the two findings that should be empty. `mounts.multiple` names a singleton anchor
whose selector matched several elements, so a decoration may be on the wrong control.
`mounts.abandoned` names a mount or watch the host gave up on, so a decoration is gone and the panel
was flickering before it went. Its `broadcast` line is how two windows are read against each other:
a save in one raises the other's `heard`. Tier 2's two pages share an origin by construction, so
only this tier says whether VS Code's webviews do (D141).

`rigline doctor` is the other half of a bug report: install state per version, as a pasteable
report, from files we wrote. VS Code's own logs are deliberately out of scope (D53).

They are still where a developer reads what the panel sent and how the extension took it. The
extension writes `Claude VSCode.log` under the newest `%APPDATA%\Code\logs\<stamp>\window<n>\exthost\
Anthropic.claude-code\`: every message the webview posts (`Received message from webview`), the
extension's error answering one, and the CLI's own debug lines, API requests included. It is how
the ask was found overtaking its launch, and how its cost was counted.

## Tier 4: the tarballs, installed

`packages/cli/test/packed.test.ts` packs what a release would publish, installs those tarballs into
**two** temporary prefixes with nothing else on the machine, and runs `install` out of them against
a fixture extension directory. Then it runs `add` from npm and `update` through the packed wrapper,
which is where a split between the wrapper and the engine goes wrong (D106).

Two prefixes because that is what a user has (D73): `rigline` on its own, and `@rigline/core` with
its dependency under a temporary `RIGLINE_HOME/engine`. The engine goes in through
`engineInstallArgv`, the construction the wrapper itself hands npm, so what runs here is the real
invocation rather than a copy that can drift from it.

`add` and `update` resolve against a registry the test serves itself, with the engine at the version
installed and one plugin whose tag the test moves, and they assert which paths it was asked for, so
a run that reached another registry fails. Both re-inject with no `--ext`, so they run with a home
holding no extension and a `PATH` holding no editor, and without any `npm_` variable: under `pnpm
test` the environment carries `NPM_CONFIG_REGISTRY`, which on Windows is the same name as the one
the test sets.

`packages/create-plugin/test/packed.test.ts` asks the same of the scaffolder: its tarball, added to a
temporary project by pnpm, run by name as `pnpm exec create-rigline-plugin`. pnpm reaches a bin
through a link, and a scaffolder that exited 0 having written nothing through one shipped in every
alpha while its tests, which import it, passed.

It exists because of a failure the other three could not see. Every one of them drives this
workspace, where a relative path from a package's `dist` happens to reach the files beside it.
Installed from npm those paths reach nothing, and `rigline install` threw `payload is missing pre.js`
for two releases while every tier was green. The question it owns is therefore narrow and nothing
else asks it: **does what a person downloads do its job?**

Three details are load-bearing:

- **`pnpm pack`, never `npm pack`.** npm leaves `workspace:*` in the packed manifest, which installs
  as a dependency npm cannot resolve. pnpm substitutes the exact version, which is also what lets
  the tarballs resolve each other (D46).
- **`--offline`**, so a run that silently reached for the registry would fail rather than becoming a
  test of the network. Nothing needs it: the published packages depend on each other, and the
  engine's one third-party dependency is pinned exactly and packed from the copy this workspace
  installed (D87), which is what the registry would have served.
- **`--ignore-scripts`**, because nothing here has an install script and the surface is declined
  rather than defended (D47). And `RIGLINE_HOME` points into the temporary directory, so the run
  cannot read or write the developer's own config, plugins or baseline.

**Checking a generated scaffold is a manual pass, and it is not tier 4.** Tier 4 packs and installs
*our* tarballs; a scaffold is a workspace `create-rigline-plugin` writes, whose dependencies resolve
from the registry. To run one against this tree rather than against what is published: scaffold into
a temporary directory, `pnpm pack` core and plugin-api into it, rewrite the two Rigline ranges in the
generated root and member manifests to `file:` those tarballs, and set `minimumReleaseAge: 0` in the
generated `pnpm-workspace.yaml` — the gate refuses a registry-resolved transitive dependency
published inside its window, and `--config.minimumReleaseAge=0` does not override it. Add
`overrides: { "@rigline/plugin-api": "file:./<its tarball>" }` there too: core's own dependency on
plugin-api is an exact version, which otherwise resolves to the published one and fails at
`codegen` on anything plugin-api has gained since. Then
`pnpm install`, `codegen`, `build`, `typecheck`, `test`. Stop before `rigline add`: it re-injects
whatever extension is installed on the machine, which is not something a check should do to somebody's
editor. What this catches and nothing else does is the resolution question — whether
`rigline-engine build` finds rolldown from the workspace it is invoked in.

**That pass cannot see the gate at all, and the gate is where a scaffold broke.** Rewriting the
ranges to `file:` and zeroing the age removes both halves of the question, so the release-age failure
D50 records — a workspace unable to install the release that scaffolded it — is invisible to it by
construction. The pass that sees it is the published one, and it is only available in the day after a
release: `npm create rigline-plugin@latest` into a temporary directory, then `pnpm install` and
nothing else. It passes when the two `minimumReleaseAgeExclude` entries name the versions the
manifests declare. To check the exclusion is still *narrow*, widen `minimumReleaseAge` to something
no package satisfies and install again: every third-party dependency should be refused and no
`@rigline` one.

It also runs `rigline` **by name**, through the shim npm wrote from the `bin` field, and not only
`dist/index.js` by path. Three declarations have to hold together for a command to exist at all —
`bin` in the manifest, the entry inside `files`, and the shebang surviving `removeComments` in the
build config — and running the file directly asks none of them. A local install rather than
`--global`, because both go through npm's `bin-links` and only the location differs; `--global`
costs about seven seconds of fixed overhead on Windows to test npm's own prefix layout, which is
npm's business rather than ours.

It asserts what the command *did* — the payload beside the bundle, the four plugins baked into
`registry.js` with their entry files present, "injected" printed — and deliberately not its exit
code. A synthetic bundle carries none of the curated anchors, so every plugin's declaration check
fails against it and `install` exits 1 to say a person is needed. That is D27 working rather than a
failure: a refused plugin is still copied, still baked, and never blocks the injection.

It runs under `pnpm test` with everything else, and costs about a second. A script of its own and a
fifth CI step would buy a faster inner loop and give up the one property it exists for — a check
that has to be remembered is a check that answers a question nobody asked on the day it mattered,
which is the whole diagnosis of what it catches. It needs no corpus and no browser, so unlike tier 2
it is one of the few things a CI run proves as fully as a local one.

## In CI, and what it cannot reach

`.github/workflows/ci.yml` runs `lint`, `typecheck`, `build` and `test` on every push to `main` and
every pull request, on Node 22.12.0, 24 and 26, and once each on Windows and macOS at 22.12.0
(D59). The release workflow runs the same four steps again before it stages anything, so nothing
reaches npm that a pull request would not already have failed on.

What CI cannot reach is the corpus, which lives outside the repository: tier 2 skips in full, and
the corpus-backed half of tier 1 skips with it. So a green run there is the pure functions, the
transforms, the synthetic fixtures and tier 4, on four runners — and every line of the table below
that says *corpus* or *harness* is answered on a maintainer's machine or nowhere. That is the reason
[releasing.md](releasing.md) asks for a local run before a release, and the reason the skip carries
a reason rather than passing quietly.

Tier 4 is the exception, and worth naming as one. It needs no corpus, no browser and no registry, so
it runs in full on every rung — which matters because the question it asks is about the artefact CI
is about to stage.

The floor rung is the one part of the matrix that is not free to move: 22.12.0 is what the four
published packages declare in `engines`, so lowering or raising it means moving the rung first and
then the same number in the workspace root and the scaffolder's template (D59).

## Choosing a tier

| the question | where it belongs |
| --- | --- |
| does this regex read a real bundle | corpus, tier 1 |
| does this regex handle *that* shape | synthetic fixture, tier 1 |
| do these bytes round-trip | tier 1, over a throwaway copy |
| does the compiler catch a wrong pair | the compile test |
| does this node land in the right place, survive a re-render, keep its order | the harness |
| what happens to a plugin the day an identifier goes | the harness, with `remove` |
| does a write move the panel's own controls | the harness, read off those controls; then live |
| is it in the tarball, and does it work from there | tier 4, the packed install |
| does it work in the actual extension | *Diagnostics* in the live panel, and only there |

When a tier cannot answer a question, say so rather than approximating it in a cheaper one. The
harness cannot tell you whether the real composer reflows around your decoration; the corpus cannot
tell you whether react-dom injected. Both of those are live-panel questions, and were found there.
