# The host: loader, kernel, capabilities, manifest

The reference for how the injected runtime works. Decisions it rests on are in [decisions.md](decisions.md); this document is the
shape, not the argument.

## What the injector leaves on disk

For every installed extension directory `anthropic.claude-code-<version>-<platform>/`:

    webview/index.js            the app bundle, with two lines added
    webview/index.js.orig       the app bundle as the extension shipped it
    extension.js                the host bundle, rebuilt from its backup plus declared patches
    extension.js.orig           only once any enabled plugin declares a patch
    webview/rigline/pre.js       the pre hook, one prebuilt file
    webview/rigline/post.js      the post hook, one prebuilt file
    webview/rigline/runtime/     the modules plugins import — react, its JSX runtime, react-dom,
                                 and @rigline/plugin-api/ui (D87) — and shell.js (D88)
    webview/rigline/generated.js the identifier tables harvested from this directory's bundles
    webview/rigline/registry.js  the enabled plugins, their declarations, patch outcomes, the layout,
                                 what Save goes through (D93), and the presets (D133)
    webview/rigline/plugins/<name>/…   each enabled plugin's directory, tests excluded, its entry's
                                       runtime imports pointed at runtime/

The two lines:

    import"./rigline/pre.js";/*RIGLINE-PRE*/
    …the bundle, byte for byte…
    /*RIGLINE-POST*/import("./rigline/post.js").catch((e)=>console.error("[rigline] post-hook",e));

The static import at the head evaluates before the bundle body, which is the only way to wrap
`acquireVsCodeApi` before the app's single call to it. The dynamic import at the tail runs after
`createRoot().render()`, and its `catch` is what stops a post-hook failure reaching the app.
Neither line names anything from the bundle. Relative specifiers resolve against the bundle's own
resource URI, so `webview/rigline/` sits inside `localResourceRoots` without touching the host
bundle, and module scripts pass their nonce to what they import, which is what the CSP admits.

The backup file, never the marker comment, decides whether a bundle is patched (D38). Status
compares live bytes against the backup and answers `unknown` rather than guessing when there is no
backup. Restore copies backups back, removes `webview/rigline/`, and re-reads to confirm.

## pre.js

Statically imported, so nothing in it may throw: every statement is inside one `try`, and no code
from outside this file is reachable. It is version-independent by construction: it names no
harvested identifier and reads no generated table. What it does:

- Wraps `acquireVsCodeApi`, caching the single real call, and installs itself as the one egress.
- Taps both directions. Outbound: the wrapped `postMessage`. Inbound: a `message` listener
  registered at static-import time, so it precedes the app's own. Each message is recorded under
  its outer type and, for `request` and `response` envelopes, under the inner type as well, so a
  tap on `rename_tab` sees the request payload and a tap on `request` sees every envelope.
  `io_message` is never unwrapped: it carries a protocol nested inside ours.
- Buffers from boot for replay to read taps that register late, and seals the buffer when the post
  hook reports plugin loading complete (D3). Live delivery clones once per message for all taps and
  deep-freezes the clone; replay clones per late tap. A message that cannot be cloned is skipped
  for taps and still delivered to the app.
- Runs the outbound rewrite chain: per message type, in registration order, each rewriter given a
  frozen view with earlier patches applied, returning a patch or nothing; the result is a copy,
  never an edit of the app's object; the app's message goes to the extension host whatever a
  rewriter does (D20). Keeps the app's last original message per outbound type for `resend`, mints
  a fresh request id for it, and refuses a resend while the chain is running.
- Sends the host's own asks (D120): a request on a named channel with a fresh id, untapped and
  outside the chain, after whatever message is being posted when it is asked. Its reply settles the ask by request id and never reaches a tap; the app still
  receives it and drops it. At most eight await a reply, each for a minute.
- Counts outbound sends per type at the egress, so a rewriter registering late can be told how many
  it missed.
- Installs or chains the React devtools hook, and coalesces the app's commit notices to one per
  animation frame. The first renderer to inject is the app's, since react-dom initialises in the
  bundle body before `post.js` can load another: its version is kept, and a later renderer — a
  plugin's own React, or Rigline's — is counted in `diagnostics.react.foreign` and otherwise
  ignored. A row's fiber is read off the element itself, by the `__reactFiber$` prefix (D103).
- Publishes all of this on `globalThis.__rigline` as the bridge the post hook drives, with a
  `diagnostics` object the shell's *Diagnostics* reports. The bridge is host-internal and not part
  of `ctx`, and no plugin reads it (D119).

## post.js: the kernel

Dynamically imported after boot. In order:

1. Guard product-scheme links: a click on a `vscode:` link that misses VS Code's own listener
   navigates the panel to an error page nothing recovers, so a capture listener cancels its default
   before any plugin can render one (D93).
2. Import `./generated.js`. If that fails, load nothing and say why: empty tables would refuse
   every plugin naming an identifier that has not gone.
3. Import `./registry.js`. Publish the recorded patch outcomes to diagnostics, and build the layout
   editor from its `layout` and `save` and the settings editor from its `settings`, `model` and
   `editor` (below). Subscribe to the models service, which finds the panel's own session above the footer
   spacer on each commit (D120 as amended), so its taps on the panel's model requests are in before
   the buffer seals.
4. Install the model gate where `registry.js`'s `model` asks for one (D139): capture listeners for
   the composer's send keystroke and its form's submit, and the strip above the composer that names
   what is live and sends anyway. It is drawn before anything is held, so a held send always has its
   way past on screen, and shown as soon as a new session needs a choice; a launch that resumes a
   session counts as chosen. Before any plugin loads, so the models service's taps are in before the
   buffer seals. Off, or on a surface the anchor table says has no `composerBox`, nothing is
   installed, and the latter is no fault (D68). A read of `registry.js` that finds the mode changed
   puts the interception in or takes it out; the send key's setting is read from boot whatever the
   mode, since a gate switched on after the seal could not learn it.
   Install the editor-context hold where `registry.js`'s `editor` asks for one, which by default it
   does (D150), unless `attachGaps` finds a panel-session member or an anchor it rests on gone, in
   which case it says so and Claude Code's chip stays. `kernel/attach.ts` finds every session above
   the footer spacer on each commit, as the models service does, and subscribes to each one's
   `selection`, calling the panel's own `dismissSelection` from inside the setter so the selection
   never reaches a send unticked. A stylesheet hides Claude Code's chip and the divider before it,
   since a new session paints them for a frame before anything can find it; if the session under that
   chip still holds an unticked selection half a second on, the hold has missed it, so the service
   stops and gives the panel back. The chip alone says nothing, since the new look lets it linger. `always`, or a read that switches to it, takes everything out and puts back what
   was held.
5. If the app has made its one call to `acquireVsCodeApi`, replace the global with one that throws,
   as VS Code's own does on a second call (D79). Never before, or a plugin could get there first.
6. For each registry entry, in registry order:
   a. If the injector recorded a required patch as not applied, refuse with that reason.
   b. Check the manifest's `uses` against the tables through the capability contracts (below).
      A violation refuses the plugin by name with the specific identifier and never imports it.
   c. Check `surfaces` against the current surface; a plugin not for this surface is skipped
      with status `inactive`, which is not a failure.
   d. Dynamically import the entry in its own try/catch.
   e. Build the plugin's `ctx` by asking every capability module for its slice, each scoped to
      what this plugin declared. A method called for something undeclared, or for an identifier
      this version lacks, throws a `CapabilityViolation`, and the kernel disables the plugin before
      it leaves `ctx`, so catching it changes nothing (D15). Any other throw is the plugin's. `ctx`
      and `ctx.optional` are handed over behind a Proxy, under which reading a member this release
      lacks is the same violation (D109).
   f. Call `setup(ctx)` in its own try/catch; keep its teardown. A promise instead disables the
      plugin (D109).
7. Seal the replay buffer, in a `finally`.
8. Start the shell (D88): place the RIG pill after the footer spacer, before the permission-mode
   picker, or in a corner where there is none (D54); start the once-a-second check run that sets its failing count; and import
   `runtime/shell.js`, the React root that draws the pill, the menu and every element. Failing to
   load it is an error in `diagnostics.errors` and costs the menu and the elements, never a plugin.

## The shell

Rigline's one React root, built with the runtime so it shares React and `@rigline/plugin-api/ui`
with every plugin it renders (D87, D88). It renders into a container on `body` and portals the pill
and the elements into host-placed nodes. The menu stays out of the footer, which re-measures on any
mutation inside it (D54).

The menu itself is `@rigline/plugin-api/ui`'s, not the shell's: the panel, its levels and its keys
live beside the components plugins build entries from, because those components read a context the
panel provides, and a context is shared only by code importing the same module instance. The shell
takes the panel from `@rigline/plugin-api/ui/internal`, which is in the runtime build's shared
chunks and not in `RUNTIME_MODULES`. The runtime build resolves plugin-api through its `exports`
with tsconfig off, for the same reason: `paths` would give the shell the source and the served
entries the build, and two copies of the context mean every plugin's `MenuItem` throws.

Each contribution renders, grouped by plugin in registry order with a divider between plugins
(D89), inside an error boundary that disables its plugin through the plugin's own error path; the
root's `onCaughtError` is silenced because that path already logs it, attributed. Contributions
mount when the menu opens and unmount when it closes. A submenu portals its level into the panel and
only the top level shows, so the levels beneath keep their state. The panel listens for keys on
`window`, in capture, and stops the ones it takes, so the app's own `document` listeners never see
an Escape that closed the menu.

After every plugin's entries come Rigline's own: *Diagnostics*, always, then Layout while any element
is declared, then *Settings…*, which opens the settings screen and says "unsaved changes" while any
tab holds a draft. *Diagnostics* shows the run the pill's count came from, grouped by contributor, and
Copy report puts [report.ts](../packages/host/src/shell/report.ts)'s text on the clipboard (D53,
D119).

### Elements and zones

`ctx.element(id, Component)` is on `ctx` beside `check`, declared by the manifest's `elements`
rather than by a key of `uses`, so no capability module owns it (D90). The kernel places each bound
element where the layout editor's working copy puts it, and places it again whenever a change to
the copy moves its place or its rank; an element that moves renders afresh where it lands:

- An anchor slot is a `span.rigline-slot` the kernel builds once per element and places with the
  mount service, under the plugin's name, behind a watch on the anchor. A replaced anchor gets the
  same node back, so the portal into it never changes target and the component keeps its state. A
  plugin's own elements are ordered by manifest position within its registry slot, so two at one
  anchor never claim the same position.
- A zone is its rows, `rigRow`, `rigRow 2` and on (D122), and each row is two places, its left side
  and `rigRow right` (D127). Each row is a `div.rigline-zone` the kernel places, as `rigline`, while
  at least one element is on either side, and removes when the last leaves. It is built holding two
  `div.rigline-side` nodes, `data-rigline-side` left and right, and an element renders into the side
  its place names. The rows are kept last in `composerBox` through the mount service's `last`
  placement, their number as their order, which moves them back once each time React appends the
  model pill's own row after them. A row takes `position: relative`, or the box's absolutely
  positioned background covers it. A side hides itself when every element in it renders nothing, and
  a row when both its sides do.
- A placement the tables or the engine cannot provide leaves the element unplaced; one the surface
  has not got likewise, without being a fault. Core's `elements are placed` check names both kinds,
  along with any declared element that `setup` never bound, which is the one that fails (D153).

The root renders one portal per target: an anchor slot's element, or a zone's elements in order.
Each element renders in its own boundary and its own `form.rigline-element`, so its controls never
belong to the composer's form. The mount service cancels every submission of such a form, and a
submission of the app's form whose submitter or focused field is inside any host-placed node, in
capture on `document`.

Per-plugin status is `loaded`, `refused`, `error` or `inactive`, each with a reason, on
`diagnostics.plugins` in registry order. Disabling a plugin at runtime runs every teardown it
registered and the one it returned.

### The layout editor

The kernel's `layout.ts` holds the saved layout the panel shows and a working copy every move changes
(D92, D93). The shell adds a Layout submenu after every plugin's entries while any element is
declared, listing each by where the copy puts it, with its moves; every move keeps the menu open, so
the panel behind it is the preview. Save is a real link, `vscode://rigline.rigline/layout?p=…`,
carrying the copy, what it started from and the token. Where `registry.js`'s `save` holds no token,
or the copy is too large for a link, Save is disabled with the reason as its title, the shape the
settings screen's has; nothing about the companion is baked, since it is part of Rigline (D143).

Node cannot push into a panel, so what it learns about the file it pulls, by re-importing
`registry.js` under a fresh query: after a Save click, until the baked layout equals the copy; when
the menu opens or edit mode starts; when the person comes back to the panel — the window's `focus`,
the document turning visible, the pointer entering it — at most every 30 seconds (D126); and for
Reload. A read that finds a newer layout shows it where nothing is unsaved, and where something is,
keeps the copy and says a newer layout is saved behind it, which stops the reads on coming back
until Reload or a save. Another panel's save arrives the same way, from the broadcast below (D141).

That read carries the presets with the layout, since it is the only one: Reload refreshes both, so a
preset just exported in a terminal appears (D133). Only the layout decides whether a newer one is
saved — a list that moved is not a layout that moved.
Each read keeps its module for the panel's life, which is why nothing reads on a clock. A confirmed save says so for a moment and then goes, closing edit mode unless the
copy has moved since (D125).

The edit bar's **Presets** button lists what `install` baked, a person's own above the shipped ones.
Picking one shows that layout in the working copy, so Save keeps it and *Revert changes* drops it; a
file that could not be read is a disabled row carrying its reason, and a preset naming elements this
panel has not got says that a save here forgets where it puts them (D133). The list keeps its own
open state rather than the overlay's `opened` slot, which is there to close a pop-over whose anchor
has moved to or from off.

Rigline's own elements, `rigline/edit`, `rigline/reload` and `rigline/editor`, are bound once
`shell.js` has loaded, from the components it exports as `riglineElements`, at a registry order
after every plugin's (D97). They go through the same `element` service as a plugin's, reporting to
the shell's error path. A click on Edit or Reload with Ctrl or Cmd held does the other one's action,
and Reload starts off (D124). While a newer layout is saved behind unsaved changes, each one's R is
the theme's warning colour and its tooltip says so (D126, D141). `rigline/editor` is the
editor-context chip, before the footer spacer by default: it draws the attach service's state, and
its checkbox calls the service's `toggle` with the event, which acts only on one a person caused
(D150). It draws nothing while nothing is available, or the hold is off or refused.

Edit in place, a checkbox at the top of the submenu, sets the editor's `editing` store (D95). While
it is set, the kernel holds every row in place, empty or not, and the next row as the target that
makes one, marked `data-rigline-editing` so its CSS shows the row with its name; with two rows or
more each also keeps end padding, `data-rigline-handle`, for its handle (D122). Every edit renumbers
the rows from one, and the kernel publishes `places` again whenever the copy changes.

The shell's `edit.tsx` draws on the root's own layer, never in the app's DOM: a handle over each
element with a box, measured every frame as a range over its `form`, and a bar above `composerBox`
holding a tray of the elements without one, Reset to defaults, Save, Revert changes
(Reload while nothing is unsaved) and Done. An element drawing nothing still has a box: while
editing, its boundary renders `span.rigline-standin` with its title after its content, which CSS
shows only as the form's only element child (D128). A
handle's click or Enter opens the element's moves, the items its row in the submenu opens, in a
`MenuPanel` anchored at the handle. A drag outlines only the places its element offers that this
panel has, and calls the editor's `drop` once, on release; the bar is the target for off. A slot's
target is a band drawn beside its anchor rather than a placeholder in the footer (D54). A row's
handle opens *Move row up* and *Move row down*, and its drag calls `moveRow` on release, with a
marker between rows.

### The settings screen

The shell draws it as a framed panel over the app, as Claude Code's diff view is, which Escape or a
press in the margin closes, and Save closes too. It holds a rail of tabs, Rigline's first and then each plugin's in
registry order, and the tab beside it, or a list leading into it where a container query finds no
room for both. Rigline's own tab is bound once `shell.js` has loaded, from the component it exports
as `riglineTab`, through the shell service's `tab` as a plugin's `ctx.settingsTab` is, so there is
one mechanism. Each tab renders in a boundary that disables its plugin, inside three contexts: its
fault path, its settings saver, and its draft, which `useSettingsDraft` reads.

The kernel's `settings.ts` holds what `registry.js` last held of every plugin's section and of
Rigline's own settings, and a draft per tab, `{ from, to }`, only while it differs from what is
saved. A clean tab therefore shows the file as last read; a dirty one keeps its `from`, and says
when the file has moved under it. Drafts outlive switching tabs and closing the screen, and a tab
torn down takes its draft with it. Save merges every draft into one link: each plugin's under
`sections`, stamped with its owner and checked with `maySaveSection`, and Rigline's under the
payload's own `rigline` member, never as a section. `MAX_SETTINGS_PAYLOAD` is spent across all of
them, and a Save that will not fit, or has no token to carry, is disabled with the reason. Revert
re-reads and drops every draft.

Every read of `registry.js`, whoever asked for it — either editor's confirmation, Reload, the menu
opening, look-on-focus — feeds the settings editor, which publishes only what changed: a plugin's
section to its `ctx.onSettings`, Rigline's model settings to the models service and the gate, and
its editor settings to the attach service.
A `SaveSettings` click confirms through the same poll. Both editors share `saving.ts`, the save
state and the poll that ends in `unconfirmed`; the layout editor adds only the closing of edit mode.

### Telling the other panels

`kernel/peers.ts` opens a `BroadcastChannel` under `registry.js`'s `broadcast`, which `install`
derives from the token, and opens none where that is null (D141). Every editor-tab panel shares one
origin, so the channel reaches the others in every window; the sidebar's origin is its own. It owns
the envelope, `{ v, from, ns: "rigline", type, body }`, and hands each body to the reader its type
registered. Two kinds of message use it: saves, in `broadcast.ts`, and usage readings, in the limits
service.

`saving.ts` is the poster of saves, so either editor's save is told the same way: `saving` as
`confirm` starts, with what the save writes, and `saved` as it ends, with what the last read found
of the same keys, landed or not. A body names only the layout, plugins' sections and blocks of
Rigline's own that the save wrote.

A receiver takes a body as a read of the keys it names: into the settings editor's saved state, and
to the layout editor's `observe`, which shows it or says it is newer as a read does. A `saving`
value is also held per key, over every read, while the file still holds what the panel had before it
was told; a read finding anything else, a `saved` for the key, or `CONFIRM_FOR_MS` passing ends it.
That hold is `broadcast.seen`, applied in the one `readSaved` every consumer goes through.

The limits service posts `limits`, `{ who, readings }`, when a reading from its own panel's sources
changes what it holds, and `limits-ask`, `{ who }`, when it learns its account; a panel holding a
reading for that `who` answers with what it holds. `who` is the account's email address and
organisation's name, and a panel takes only its own. Each reading carries when it was observed and
whether that is exact, and `supersedes` in plugin-api decides which stands (D147).

A message whose version, sender, namespace or type the panel does not know, or whose body does not
hold, is dropped, and `diagnostics.broadcast` counts it with the reason, beside what the panel
posted and heard, in total and by type; the copied report carries that line.

The kernel knows no capability by name. It owns the plugin lifecycle, the per-React-commit pass
that re-places mounts and re-anchors watches (D52), the mount arbitration (host-placed nodes ordered
by registry order and stamped `data-rigline-mount`), and the diagnostics object. Everything a plugin can do comes from a
capability module.

## The capability module contract

Two halves, in two packages, joined by a key.

**The contract** (plugin-api, `capabilities/<key>.ts`) is data and pure functions, usable in Node
and in the webview:

```ts
interface CapabilityContract<K extends UsesKey> {
  readonly key: K;
  /** The ctx members this capability grants, for the advisory source scan and for documentation. */
  readonly grants: readonly string[];
  /** This key's fragment of the manifest JSON schema, so an editor validates before anything runs. */
  readonly schema: Readonly<Record<string, unknown>>;
  /** Validate the manifest's value for this key: shape only. A string is the reason it is malformed. */
  shape(value: unknown): string | null;
  /** Every identifier this declaration depends on that the tables lack, one reason each. */
  gaps(declared: Declarations[K], tables: IdentifierTables): readonly string[];
  /** One line per thing the declaration lets the plugin do, for `describeUses`. */
  summary(declared: Declarations[K]): readonly string[];
}
```

`gaps` returns a list rather than the first answer because both verdicts read it. A required
declaration is refused on the first gap — the name is what makes a refusal attributable, and a
module that has gone loses every class in it at once — while an optional one is reported on all
of them, since each is a decoration the plugin will go without and the author is owed the whole
list (D41). `schema` states the same rule `shape` enforces, in the one language editors read;
neither can be derived from the other, so a test holds them together.

`capabilityViolation(uses, tables)` walks every contract; it is what the update flow asks before
injecting and what the kernel asks before importing, so the two cannot disagree.

**The module** (host, `capabilities/<key>.ts`) is the runtime half:

```ts
interface CapabilityModule<K extends UsesKey> {
  readonly contract: CapabilityContract<K>;
  /** The slice of ctx for one plugin, or the methods that throw when the plugin did not declare the key. */
  grant(grant: Grant): Partial<PluginContext>;
  /** The slice of ctx.optional, for the lookups that may answer null (D41). */
  grantOptional?(grant: Grant): Partial<OptionalContext>;
  /** The lines this capability contributes under `rigline`, registered once at boot (D63). */
  checks?(kernel: Kernel): readonly Check[];
}
```

`Grant` is what a module is handed for one plugin: its `PluginRecord` (name, entry, surfaces,
`uses`, patch verdict, registry order), the `Kernel`, `own(teardown)` to register what the disable
path must undo, `disable(reason)` for the plugin in hand, and `guard(what, fn)` to wrap a plugin
callback so a throw disables rather than escapes. `own` on a plugin already disabled runs the
teardown at once. A module refuses a violation by throwing `CapabilityViolation` from
`kernel/types.ts`, never a plain `Error`, which the kernel would leave to the plugin.

`grantOptional` is a second method rather than a nested key in `grant`'s return, so the kernel's
merge stays a flat `Object.assign` and one capability's slice cannot clobber another's. Only the
two lookup-shaped capabilities implement it: everything else optional needs no API, because a
handler that never fires is already what absence does.

`Kernel` is what a module may reach through: the bridge's bus and react halves, the tables, the
surface, the diagnostics, the registry as the injector baked it, and the shared services — mounts,
session, tools, transcript, checks. Modules do not import each other; a capability that needs
another's state (the transcript needs the session) asks the kernel for a shared service the kernel
owns.

`checks` is called once per module, before any plugin loads, so `rigline` is the first contributor in
the panel. A module is handed the `Kernel` because a module's check is a reading of state it already
owns — where a plugin's check is handed nothing (D63). Two of the three switch modules read
`kernel.plugins` first, through `usedOnSurface`: a capability nothing on this surface declared
reports `n/a` and why, and the tap such a check would need is never installed for a panel that was
not going to install it anyway.

### Initial capabilities

| key | manifest value | grants | expands to |
| --- | --- | --- | --- |
| `anchors` | `AnchorName[]` | `anchor(name)` | the anchor table's classes |
| `classes` | `{ [module]: local[] }` | `cls(module, local)` | those classes |
| `messages` | `MessageType[]` | `onMessage(type, handler)` | those message types |
| `rewrites` | `{ [type]: field[] }` | `rewrite(type, transform)`, `resend(type)` | those outbound fields |
| `mount` | `true` | `mount`, `mountAfter`, `mountBefore`, `watch` | nothing |
| `style` | `true` | `style(css)` | nothing |
| `tools` | `true` | `onToolUse(handler)` | `io_message` |
| `session` | `true` | `onSessionId(handler)` | `update_session_state` |
| `transcript` | `true` | `decorateTranscript(build)` | `get_session_response`, `io_message`, anchor `transcriptRow` |
| `menu` | `true` | `menu(Component)` | nothing |
| `context` | `true` | `onContextUsage(handler)` | `io_message` |
| `cost` | `true` | `onSessionCost(handler)` | `io_message` |
| `limits` | `true` | `onUsageLimits(handler)` | `panel_usage_update` |
| `promptCache` | `true` | `onPromptCache(handler)` | anchor `footerSpacer`, react-dom, the panel session's cache members |

`decorateTranscript` registers nothing on a surface where `transcriptRow` is measured as not
rendering, the same reading `watch` makes of its own anchor (D68). Not merely tidy: the sweep runs on
the React commit signal, so a decorator registered where no row can exist queries for one per commit
for the life of the window. A missing React renderer is the other case and still throws, because
that one is a fault.

`surface` and `check` are on every `ctx` without a declaration. `surface` is a string, and knowing
which one you are on grants nothing; `check(name, run)` hands the host a function and takes nothing
back, so there is no identifier for a manifest to name and no gap a declaration could report (D63).
The rule both rest on, and that a third undeclared member would have to satisfy: **an undeclared
member may not widen what a plugin can reach.**

`watch(anchor, onFound)`: the host calls `onFound(element)` when an element for the anchor is
present and again whenever the element it last handed over leaves the document and a new one
appears, returning that call's teardown before the next; the plugin polls nothing. It runs on the
same per-React-commit pass as mount re-placement (D52), not on a mutation observer.

It watches nothing, cleanly, in two cases that are the same answer to the plugin — there is nothing
to mount on. An optional anchor this *extension* has not got (D41), and an anchor the table records
as not rendering on this *surface* (D68). The second reads `ANCHORS[name].surfaces` and acts only
when it is present, because absent means *not yet measured* and half the table is still absent. A
plugin that has no work at all on a surface says so with `surfaces` in its manifest instead, and is
skipped as `inactive`.

`mount`, `mountAfter`, `mountBefore`: inside the target, immediately after a sibling, immediately
before one. Mounts sharing an anchor are ordered by the host in registry order, which for both
sibling placements reads left to right — so the *highest* order ends up nearest a `before` anchor.
Choosing between them is not only about where a decoration looks right: a container whose owner
measures its element children makes every child part of that owner's layout decision, and a
decoration that enters and leaves such a container fights the measurement it is part of. The
composer footer is one, which is what `footerSpacer` and `mountBefore` exist for (D54).

Both re-placement and re-anchoring stop after a bounded run of corrections that never settles. The
mount or the watch is abandoned by name in `diagnostics.mounts.abandoned`, its node is removed, and
the plugin is disabled through its own error path — a decoration is never worth a panel flickering
at frame rate.

`style(css)`: a host-managed `<style>` element, removed on teardown. Before it is placed, the text
is scanned (`stylesheetNames` in plugin-api), and a class from this version's class table the
plugin did not declare, any selector on the `class` attribute, or an `@import` is a violation
(D107).

`rewrite` and `resend` together, for anything the app sends at boot: `rename_tab` fires from a
reactive effect at session creation, before any dynamically imported plugin can have registered a
rewriter, so a rewrite of an early message type always misses the first sends (`missed` in the
rewrite log says how many). `resend(type)` is therefore the normal pattern for such a type, not a
fallback: register the rewrite, and once the app has sent the type, resend it. The app answers a
resent request's fresh id with a console warning that no handler matched, and drops it; nothing
else happens.

## The manifest, `rigline.json`

```json
{
  "$schema": "node_modules/@rigline/plugin-api/schema/manifest.json",
  "api": 1,
  "name": "session-id",
  "description": "The panel's session id, beside the model pill.",
  "entry": "dist/index.js",
  "surfaces": ["editor", "sidebar"],
  "uses": {
    "anchors": ["modelPill", "footerMenuPopup"],
    "classes": {},
    "messages": ["io_message"],
    "rewrites": {},
    "mount": true,
    "style": true,
    "tools": false,
    "session": true,
    "transcript": false
  },
  "patches": [
    { "find": "…", "replace": "…", "why": "…", "required": false }
  ]
}
```

- `api` is `1` and is the version of this shape and of `ctx`; it moves only when the meaning of
  something existing changes, never for growth.
- `name` must match the plugin's directory name and be a valid npm package name segment.
- `entry` is relative to the manifest and must exist.
- `surfaces` is optional; absent means all three.
- `uses` holds every dependency; a key absent is the same as its empty value. Shape is validated
  by each contract; identifiers are validated against the installed tables.
- `patches` is validated for shape at read time (equal byte length, non-empty, `find !== replace`)
  and applied at install time (D25).

The manifest is read as data and never evaluated (D12, D14). Package metadata lives in
`package.json`.

## The registry, `registry.js`

Baked by the injector per extension directory:

```js
export const engine = "<the rigline version that wrote this>";
export const plugins = [
  { name, entry: "./plugins/<name>/<entry>", surfaces, uses, elements, patchRefusal: null | "reason" },
];
export const patches = [{ plugin, why, required, applied, reason? }];
export const layout = { "<place>": ["<plugin>/<element>", ...] };
export const presets = [{ name, origin, description, problem, layout }];
export const presetsOmitted = 0;
export const settings = { "<plugin>": { ... } };
export const model = { requireChoice: "off" | "unlessDefault" | "always", default: null | { model, effort? } };
export const editor = { attach: "ask" | "always" };
```

`model` is Rigline's own, `config.yaml`'s `model` block as `readConfig` read it: the gate's mode and
the person's default (D139). The kernel reads it with the same `readModelSettings`, and a value it
cannot read leaves the gate off. `editor` is the same for the `editor` block (D150): read with
`readEditorSettings`, and absent, from an older payload, as `ask`.

`presets` is every preset `listPresets` found, shipped and a person's own, each name once and each
carrying why it could not be read where it could not (D133). `presetsOmitted` counts those a bound
left out, which the list says in a line rather than in a row each.

`layout` is `config.yaml`'s, as written, entries that do not resolve included (D92). The shell
resolves each element against it as `ctx.element` binds it, with `placeElement` from `plugin-api`,
the same function `install` reports from: the first list naming an element puts it there if it
offers that place, and a listed element's rank is its index less 2^20, ahead of every registry rank.

Registry order is discovery order: the configured plugin directories in order, each `readdirSync`
sorted, with the probe last. It is the order mounts sharing an anchor appear in and the order
rewriters compose in.

`engine` is the payload's stamp (D75), and it is here rather than in a file of its own because the
webview cannot fetch: anything the panel reads has to be a module the post hook already imports, and
this is the one `install` bakes. The kernel copies it onto `diagnostics.engine`, so a plugin reads
it the way it reads every other host-provided value and never imports the host (D18, D63). Node-side,
`parseRegistry` reads it back out with a bounded regex and `doctor` reports it against `CORE_VERSION`;
absent means a payload injected before the stamp existed, which is a fact about its age and never a
problem with the registry.

## Diagnostics

`globalThis.__rigline.diagnostics` is what the copied report is made of: timing of the two hooks,
whether the wrapper was installed and called, inbound and outbound counts, buffer size and sealed
state, clone counts and the worst clone by type, resend count, the per-plugin status list, the
rewrite log (plugin, type, fields, ran, applied, missed), the recorded patch outcomes, the version
the tables were harvested from, the React hook state and commit and notice counts, the transcript
sweep counters, the mount counters, a per-second peak for every hot path (D53), and the storage
ring's own state. It is read by the shell and by nothing a plugin can declare.

Two of those are findings rather than numbers to weigh, and both are empty in the ordinary case.
`mounts.multiple` names an anchor declared to mean one element whose selector matched several, so a
decoration may be on the wrong control (D7). `mounts.abandoned` names a mount or a watch the host
gave up on, so a decoration is gone and the panel was flickering before it went (D54); the `rebind`
meter's peak is the early warning for the same condition.

## The check registry

Beside `diagnostics` on the bridge, and filled in by the kernel: `globalThis.__rigline.checks`, null
until the kernel has run and null forever if it never did. Beside rather than inside, because
`diagnostics` is data the recorder snapshots into the storage ring.

`add(contributor, name, run)` registers one line and returns its removal; `run()` executes every
registered check now and returns them grouped — `rigline` first, then each contributor in the order it
first appeared, which for plugins is registry order because setup runs in it (D66). Nothing sorts on
the verdicts: a list that reorders as they change slides a line out from under a pointer mid-click.

Three contributors, two paths. The kernel's own lines and each capability module's come through
`kernelChecks` and `CapabilityModule.checks`, and are handed the `Kernel`. A plugin's come through
`ctx.check`, and are handed nothing. The host runs them all the same way: a check that throws, or
returns something that is not a verdict, becomes one failing line naming its contributor, and
nothing else happens — no disable, and nothing in `diagnostics.errors`, which would count one fault
twice under the wrong layer's name (D65).

A host check has a fourth verdict, `waiting`: not working, and only a release mends it, which the
install already said. It is listed and not counted on the badge (D153). A check earns it by repeating
what the install knew. One the panel alone can find out fails, whoever has to mend it.

The cadence belongs to whoever renders. The shell asks once a second, for the life of the window,
because the badge's failing count is on screen whether or not the panel is open — which is what
makes *a check reads, it does not compute* a rule rather than a preference (D64). *Diagnostics*
shows that same run, so it never runs the checks a second time.

## Verification

Node tests, against throwaway copies and the corpus: the injector (byte delta, contiguous original,
CRLF preserved, backup authority, every-version behaviour, host patches rebuilt from backup and
written only on change, restore round-trip, status verdicts); discovery and registry baking; the
built `pre.js` against a stubbed `acquireVsCodeApi` (immutability, unwrapping, buffer, chain,
resend, counts); every contract's `gaps` and `summary`.

*Diagnostics*, live: every contributor's lines under its own heading, the probe's experiments among
them, `n/a` where a check cannot apply on a surface, and the `RIG` badge green or red with the total
count. Leo reloads webviews and reads the badge on the full editor, the sidebar and the session list.
The verdict logic behind `rigline` is unit-tested in `packages/host/test/verdicts.test.ts`, the
registry's own behaviour in `checks.test.ts` beside it and the report's text in `report.test.ts`,
because none of them needs a browser to be argued about.

The Playwright spike, if it boots the real bundle: a third tier for host and plugin DOM behaviour
that needs no VS Code.
