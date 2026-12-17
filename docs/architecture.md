# Architecture: what runs where, and the seams between

The map of the system, for somebody about to change part of it. [decisions.md](decisions.md) says
why the shape is this shape; this says what Rigline is, where things are and what may talk to what;
[plan.md](plan.md) holds what is still open. The five other topic docs go a level down:
[identifiers.md](identifiers.md), [bus.md](bus.md), [patches.md](patches.md),
[transcript.md](transcript.md), [verification.md](verification.md). [host.md](host.md) is the
injected runtime in detail, and [companion.md](companion.md) the VS Code extension.

## What Rigline is

A plugin layer for the Claude Code VS Code extension. A small loader is injected into the installed
extension's webview bundle; plugins are written against a capability-scoped context the loader
provides; and a toolchain harvests the identifiers plugins depend on from whichever extension
version is installed, so an extension update is a diff to read rather than a breakage to chase.

The ambition is a community-maintained system in the spirit of Forge for Minecraft: a
stable-enough API over a host that changes weekly by design, with the fragile parts owned in one
place and the extension points curated. The anchor table is Rigline's mappings file in that sense.
The user's story is short and the design answers to it: find a plugin, install it, keep it updated
without thinking about it.

**session-id, time-marks and worktree are why Rigline exists.** They are the gaps that motivated
building a plugin layer at all, not demonstrations of one, and a Rigline installed without them is a
loader with nothing in it. Read anything about their distribution, their versioning or what ships by
default in that light: they are the product, and the probe is the instrument that says whether the
product is working.

## Two machines, one channel

Everything here happens in one of two places, and the split is not organisational — it is forced.
The webview's CSP is `default-src 'none'` with no `connect-src`, so nothing running in the panel can
read a file, fetch, or ask anybody a question. Whatever the panel needs to know, some Node process
has to have written down beforehand.

Three more facts about the host force the rest of the shape:

- The app calls `acquireVsCodeApi` exactly once, at boot, and every outbound message goes through
  the object it returns. A wrapper installed before boot is the single egress and the only place a
  tap or a rewrite can live ([bus.md](bus.md)).
- The extension host has required `extension.js` before any webview code runs, so a change to it can
  only happen at install time, and only takes effect after a window reload
  ([patches.md](patches.md)).
- A throw in a statically imported module fails the whole module graph, and the panel renders blank
  with no attribution. Only Rigline's own pre hook may be static; everything else loads dynamically,
  each in its own try/catch (*The boot pipeline*, D2).

**Node, at install time.** Locate the installed extension directories, read their bundles, harvest
the identifiers, resolve the anchor table against them, discover plugins, apply host patches, and
write the loader and its data beside the bundle. This is `@rigline/core`, with `rigline` as a thin
command surface over it.

**The webview, at boot.** Two injected lines load a pre hook and a post hook. The pre hook wraps the
bus before the app touches it; the post hook reads the data Node left, builds a `ctx` per plugin and
loads them. This is `@rigline/host`, built to the two hook files and, beside them, the runtime
modules plugins import: one React for every plugin (D87).

The channel between them is a directory of files. There is no protocol and no handshake, and
nothing can push into a panel; it can only read a file again, under a fresh query string:

    webview/rigline/generated.js   the identifier tables harvested from this directory's bundle
    webview/rigline/registry.js    the enabled plugins, their declarations, patch outcomes, the layout
    webview/rigline/plugins/<name>/  each enabled plugin's directory

One thing goes the other way: a link a person clicks, which VS Code routes to the companion's URI
handler. That is the panel's Save, and it needs the companion, which is part of Rigline: where no
token was baked, or the layout is too large for a link, Save is off and says why (D93, D143). And
one channel runs between panels, a `BroadcastChannel` named in `registry.js` that reaches every
editor-tab panel. A saving panel tells the others what it saved, a hint that shortens their wait for
their own read and is never relied on in its place (D141), and each panel shares the usage readings
its sessions see, so every panel on an account shows the newest (D147).

Two consequences run through everything. **The payload is version-independent** (P7): `pre.js` and
`post.js` name no harvested identifier, so one build of them serves every installed version, and
everything version-specific is data in `generated.js` written per extension directory. And **a fact
Node has and does not write down is a fact the panel cannot have** — which is why the outcome of
each host patch is carried into `registry.js` rather than derived: nothing in a webview can read
`extension.js`.

## Packages

| path | package | what it is |
| --- | --- | --- |
| `packages/plugin-api` | `@rigline/plugin-api` | The shared vocabulary: `PluginContext`, the manifest type and its JSON schema, the anchor names and specs, the capability *contracts*, and the pure derivations (session rule, stream shape, transcript join). Pure data and pure functions, so both machines import it. Its `/ui` subpath is the React half, which the panel serves and core never imports (D87). |
| `packages/core` | `@rigline/core` | The engine. Node: locate, harvest, codegen, inject, restore, discover, bake, the install flow, the anchor table, the plugin manager with its npm fetch, and every command, behind the bin `rigline-engine`. Also ships the assets — see below. |
| `packages/cli` | `rigline` | The retrieval layer (D69, D106). It installs the engine under `~/.rigline/engine` and runs it: `update` moves the engine and hands the rest to it, and every other verb is forwarded. Depends on no Rigline package. |
| `packages/host` | `@rigline/host` (private) | The injected runtime: `pre.js`, `post.js`, and `runtime/` (D87). |
| `packages/create-plugin` | `create-rigline-plugin` | The scaffold, as real files under `template/`. |
| `packages/vscode` | `@rigline/vscode` (private) | The companion extension: a second retrieval layer that acquires the engine and spawns it when an extension update lands (D80), and answers the panel's Save. Required: every injection a person runs puts it into each profile with Claude Code (D143). Built to `rigline.vsix`. |
| `packages/harness` | (private) | Playwright over the real bundle. See [verification.md](verification.md). |
| `plugins/*` | first-party plugins | `session-id`, `worktree`, `time-marks`, `context-meter`, `usage-meter`, `cache-clock`, `model-favourites`, `probe`. |

**Core carries the assets, in `dist/bundled/`** (D71): `pre.js`, `post.js`, `runtime/`, and each
first-party plugin's `rigline.json` and built entry. `@rigline/host` is private and `plugins/*` are not
published, so without this nothing a person installs holds the thing that gets injected — which is
what `rigline install` threw `payload is missing pre.js` over. Core rather than the wrapper, because
core is what injects and what discovers. The companion's `rigline.vsix` ships there too, so
`rigline install` installs the companion the engine was built with and fetches nothing.

The copy is a workspace step, `scripts/bundle-assets.mjs`, run by the root `build` after `pnpm -r
build`: the plugins are built by `rigline-engine build`, which is core's own bin, so a build-order
edge from core to the plugins would be a cycle. `bundledDir()` in
[assets.ts](../packages/core/src/assets.ts) resolves it — by walking up to core's own
`package.json`, which is one answer under vitest's alias, in `dist`, and in `node_modules` — and
refuses a bundle older than the builds it was copied from.

`plugin-api` is the load-bearing one, and the rule that keeps it honest is that it may import
nothing from core or host and its root and `/internal` must run in both — which is why the React
half is a subpath neither imports. The root is what a plugin is written against and the major keeps;
`/internal` is the root plus what host and core share, and is not kept (D108). A capability's
*contract* lives there — the manifest shape, what it depends on, what it says about itself — and
its *grant* lives in host. That is what lets `rigline install` and the kernel ask the same question
of a manifest and be unable to disagree: both call `capabilityViolation(uses, tables)`, from
`@rigline/plugin-api/internal`.

## The three registries

Three kinds of thing get added over the life of this project, and each has a registry so that adding
one is a module or a table row rather than an edit in five places.

**Identifier layers**, in `core/src/layers/`. A layer is one place in the extension plugins may
depend on, plus the harvest that reads it out of a bundle. `LAYERS` in `layers/index.ts` is the one
list; codegen, the stability diff and the install gate all iterate it. Adding a layer is a module
implementing `Layer` plus an entry there and a field on `Harvest`. See
[identifiers.md](identifiers.md).

**Capabilities**, split across three packages by what each half needs. The contract
(`plugin-api/src/capabilities/<key>.ts`) is data and pure functions: the manifest key, its schema
fragment, its shape check, the identifiers it expands to, and the sentences `describeUses` prints.
The module (`host/src/capabilities/<key>.ts`) is the runtime grant. Core needs neither — it asks the
contracts. The kernel knows no capability by name: it builds a `ctx` by asking every module in
`MODULES` for its slice. See [host.md](host.md) for the contract in full.

**Anchors**, in `core/src/anchors/`, with the names flowing to plugin-api so a manifest and a
`ctx.anchor()` call are typed. The table maps a stable name to a module-scoped class plus what tells
that class's element apart from anything else wearing it; resolution happens per extension directory
at install time and the answer is written into `generated.js` as data. See [anchors.md](anchors.md),
which is written for a user repairing one, and D7 for why an anchor resolves to a *selector* and not
to a class.

## The install pipeline

`rigline install` is the one write command about the injection, and `check` is the same report
writing nothing (D55). Before the flow, every injection a person runs makes sure of the companion:
each VS Code profile with Claude Code gets the build this engine carries, and where one needs it and
cannot have it, nothing is injected (D143, [companion.md](companion.md)). The flow in
`core/src/update/flow.ts` reads `config.yaml` once, before any
directory, so a file that does not hold stops the run with nothing written (D110). Then it runs over
every installed extension directory; per directory, `inject.ts`'s `install()` does this, in this
order, and the order is load-bearing at three points:

0. **Refuse a directory that is not whole**: a file missing, or one still growing between two
   samples a quarter of a second apart (D81, D83). See [partial-bundles.md](partial-bundles.md).
1. **Settle the webview backup.** `index.js.orig` is the authority on whether a bundle is patched
   (D38), and everything downstream harvests from it, so it is made trustworthy first: no backup
   means the live bytes become one; live equal to the backup, or equal to this loader's own patch
   over it, means nothing to do; the backup appearing *inside* the live bytes with some other head
   or tail means a patch this installer did not write, rolled back; no relation at all means the
   extension was replaced in place and the live bytes are the new baseline.
2. **Harvest before anything is written**, and generate. A version this Rigline cannot read is
   refused here, so one an earlier run injected keeps that injection whole (D104).
3. **Write the payload before the bundle is patched.** A static import pointing at a file that is
   not there yet blanks the panel on the next reload. Then `generated.js`, from the merged anchor
   table, so a local override reaches the loader and not just the report about it (D44).
4. Discover plugins, and take the set `config.yaml` leaves enabled.
5. Rebuild `extension.js` from `extension.js.orig` plus every enabled plugin's declared patches, and
   write it only if the bytes changed. See [patches.md](patches.md).
6. Copy each enabled plugin's directory through the output filter, and bake `registry.js`.
7. Check every enabled plugin's declarations against this version's tables, and its host patch as
   the kernel reads it, and report by identifier (D43, D98). This changes nothing — a refused plugin
   is still copied and still baked, and the kernel refuses it at load exactly as it would have.
   Enforcement stays in one place.
8. **Only now** decide whether the two-line patch needs writing at all. After step 1 the live bytes
   are in exactly one of two shapes, so a rebuild-and-reinstall — the whole development loop —
   rewrites nothing.

A plugin's problem never blocks any of this (D27). Nor does one version's: a version Rigline cannot
read, or one still being written, is refused and left as it was, and every other version is installed
(D104). Only a failure in Rigline's own build stops the run.

The report is written for whoever ran the command: a line per state, then what to reload, then
*Waiting on a release*, then *Needs you*, last (D98, D153). What the installer logs per directory is `--verbose` only, and what moved
since the baseline goes to `~/.rigline/drift.txt`, since the next install moves the baseline.

`restore` is the inverse and the recovery path: copy both backups back, re-read to confirm the bytes
match, remove the payload directory. With no backup, or one that recorded the loader, the original
is the bundle less Rigline's two lines, and the payload stays wherever the bundle still imports it.
It leaves `restored` in `RIGLINE_HOME`, which keeps the companion from injecting until a person does
(D111). It needs only Node and the engine — not VS Code, and not a working extension. `uninstall` is
`restore`, then the companion out of every profile, and while the mark is there the engine offers a
companion nothing to reinstall itself from (D143).

## The update pipeline

`rigline update` is two halves in two processes, the engine first, so the new engine does the
placing and the injecting (D106). The wrapper's half:

1. Resolve `@rigline/core`'s tag and install it into `<RIGLINE_HOME>/engine` only if the version
   differs. The release-age gate applies unless no engine of this major is installed yet (D48,
   D143), and a failed resolution is reported while the run carries on with the engine it has.
2. Run that engine's `update` with every argument but `--tag`.

The engine's half, which is all `pnpm rigline update` does in a checkout:

3. Resolve each recorded plugin source, and fetch, vet and place the ones that moved (D70).
4. Run one `install`, whether or not anything moved, so the payload on disk is this engine's (D75),
   and so is the companion in every profile (D143).

The companion does step 1 and then an `install` on every activation and every arriving Claude Code
version. It then makes every profile of its own editor hold the companion that engine carries, its
own profile included (D144) ([companion.md](companion.md)).

## What the pieces rely on across versions

The wrapper, the companion and an open panel each meet engines of other ages. Nothing updates the
wrapper, the companion carries its acquisition frozen in a VSIX until the next is installed (D144),
and a panel keeps running the `post.js` it loaded while the engine moves under it. So what each
relies on in an engine holds for a whole major, and [stability.md](stability.md) promises it to a
user; changing any of it is a new major (D112). Everything else between them may change in any release.

**The wrapper** relies on:

- the package name `@rigline/core`, installed with npm into `<RIGLINE_HOME>/engine` (D73);
- `bin["rigline-engine"]` in that package's manifest for the entry, and its `version` for the major
  gate and the notice that a newer wrapper is out;
- argv, passed as typed, and the exit code passed back;
- `update` meaning the rest of an update once the engine has moved, taking every argument the
  wrapper's does but `--tag`.

It reads nothing the engine prints and holds no verb list, so a verb an engine adds reaches a 2.0
wrapper with no wrapper release. An installed engine of an older major it counts as none, and
installs over (D143).

**The companion** relies on the same acquisition, since it bundles the wrapper's `engine.ts` (D80),
and on:

- `install --companion`, whose exit code says only whether something needs the person or a version
  was left without Rigline, and whose two headings say which (D153): what the window needs is decided
  from the bytes (D82). The flag keeps it out after a `restore` (D111);
- `companion-status PATH`, whose answer never changes within a major, since it is how a companion
  released before D144 becomes a new one (D99). While a `restore` holds it offers nothing,
  `carried: null` (D143);
- `companion-profiles` and its four flags (D100, D144), which is how every later companion is
  replaced. Its JSON carries `v: 1`, and a companion ignores a `v` it does not know, so a new shape
  costs an old companion one look's report while the install still happens. While a `restore` holds
  it installs nothing;
- `list`, piped to a person, and `layout save PAYLOAD`, whose first line is its outcome: it begins
  `rigline: ` when the save was refused, and says `over a change` when it overwrote one made since
  the panel loaded (D92, D93). The payload carries a version of its own, which the engine checks and
  the companion never reads.

**An open panel** relies on:

- the Save link's address, `vscode://rigline.rigline/layout?p=PAYLOAD`, which whatever companion is
  installed answers, however much older than the panel it is (D93);
- `registry.js`'s `layout` export, which its `post.js` re-reads after the engine has moved and
  rewritten the file (D92).

**Between them**, every wrapper and companion of a major takes the lock at `<RIGLINE_HOME>/.lock`
around an engine install (D80), and judges one left behind the same way: the file holds
`{ pid, since, what }`, and is taken over once it is a minute old and its holder has gone. Both find
`RIGLINE_HOME` by the engine's rule, which the wrapper copies and the companion bundles (D69).
Beyond `layout save`'s first line, neither relies on the wording of a report, on `list --json`, or
on any file under `RIGLINE_HOME` but the lock and the engine's manifest.

## The boot pipeline

    import"./rigline/pre.js";/*RIGLINE-PRE*/
    …the extension's bundle, byte for byte…
    /*RIGLINE-POST*/import("./rigline/post.js").catch(…);

The static import evaluates before the bundle body, which is the only moment at which
`acquireVsCodeApi` and the React devtools hook can still be wrapped — the app calls the first
exactly once at boot, and react-dom looks for the second when it initialises. The dynamic import at
the tail runs after `createRoot().render()`, and its `catch` is what stops a post-hook failure
reaching the app.

So `pre.js` is the file that may never throw: every statement is inside one `try`, and no code from
outside it is reachable. Plugins load in `post.js`, dynamically, each in its own try/catch. That
split is the whole of D2, and it is why a plugin can be arbitrarily broken without blanking a panel.

`post.js` imports `generated.js` and `registry.js`, builds the kernel services — among them the two
behaviours that are Rigline's own rather than a plugin's, the model gate (D139) and the
editor-context hold (D150) — and walks the registry in order: patch verdict, declaration check, surface check, dynamic import, `ctx` from the
capability modules, `setup()`. Then it seals the replay buffer in a `finally`, and starts the shell:
Rigline's one React root, which draws the RIG pill, the menu with Rigline's own *Diagnostics*,
Layout and *Settings…* after every plugin's entries, every element where it is placed, while the
layout is edited in place the handles over them, and the settings screen with its tabs (D88, D90,
D95, D119, D140). [host.md](host.md) has the step list
and what the diagnostics record.

## Failure isolation, by layer

Each layer catches what the one below it can do, and the property is structural rather than a
promise:

- A **plugin** that throws in `setup`, in a handler, or on import is disabled by name, its teardowns
  run, and every other plugin loads (P3).
- A **capability** a plugin did not declare throws when called, which disables that plugin.
- A plugin's **component** — a menu entry, an element or a settings tab — that throws while
  rendering is caught by a boundary of its own, which disables that plugin and leaves the shell to
  everyone else.
- Rigline's **editor-context hold** is refused by name where an identifier it rests on is gone, and
  stops and gives the panel back when Claude Code's own chip outlasts it, so its failures are Claude
  Code's own behaviour rather than an attachment nobody can see (D150).
- The **post hook** as a whole is behind the injected `.catch()`, so the app boots without plugins.
- The **pre hook** cannot fail, by construction.
- The **injection** is reversible from the backups, without VS Code.
- A **host patch** that does not locate cleanly is refused rather than guessed at, and only a
  *required* one refuses its plugin.

## Surviving an extension update

The extension updates roughly weekly and users take it almost immediately, so the failure that
matters is not a spread of old versions to support: it is the window between an update landing and a
plugin's maintainer catching up. Four mechanisms shorten that window, ranked by what they buy.

- **The anchor table and its local override** (D7, D44). The only repair that works without the
  plugin's author: one curated entry, fixed once, repairs every plugin that used the name, and
  `~/.rigline/anchors.json` lets that fix reach users the day it is found rather than the day it is
  published. This is the argument for curating aggressively, and for counting a plugin's raw `cls()`
  calls at install, since those are the dependencies no table fix can reach.
- **Optional declarations** (D41). The loss of one decoration costs one decoration, rather than the
  whole plugin.
- **The install-time check** (D43). The user learns what broke, by identifier, at install; the
  maintainer gets that name in the bug report.
- **Successor suggestions in the diff** (D45). When the maintainer or the curator does sit down, the
  diff already names the likely replacement.

Backward compatibility is deliberately absent from that list (D42): a plugin ships one build, and
per-version variants ask an author to predict a release that does not exist yet.

## Where state lives

**In the repo**, `generated.ts` at the workspace root: our own harvest, committed as the baseline
the first-party plugins compile against and the install flow diffs the next version against (D29,
D40). At the root rather than inside a package, so that keeping a harvest out of the published
package is a property of the layout, and so one file serves every plugin in the workspace the way
the template needs (D50). It imports nothing.

**On a user's machine**, under `~/.rigline/`: `config.yaml` (what a person decides — plugins switched
off, the layout — edited by hand as well as by commands, which edit it in place, D91),
`sources.json` (where `add` brought each plugin from, which `update` reads — both files the engine's
to write, never the wrapper's, D74), `plugins/` (installed third-party plugins), `anchors.json` (local overrides and additions to
the anchor table), `baseline.json` (the last harvest), `drift.txt` (what moved at the last install
that found drift, since the next moves the baseline, D98), and `engine/` (the npm prefix the wrapper
installs `@rigline/core` into, D73 — the one directory here that `rm -rf` is the documented repair
for), `.lock`, held while an engine installs so the CLI and the companion cannot install over
each other, `inject.lock`, held while an engine injects, checks or restores (D105),
`companion.lock`, held while an engine installs or removes a companion (D144), and `restored`,
left by `restore` until a person injects again (D111). A clone of
this repo is for developing Rigline, not for using it.

**In the extension directory**, everything under `webview/rigline/` plus the two `.orig` backups.
All of it is derived and all of it is disposable — except the backups, which are the only recovery
from a blank panel or a broken extension host. `registry.js` also carries the engine version that
wrote it (D75), which is the one thing there that is not derivable from the directory: without it a
payload three releases old is indistinguishable from the one this engine would write, and after an
upgrade that is exactly the question.

**Discovery roots**, in precedence and load order (D56, D71): this checkout's `plugins/` when the
engine is running from it, then `~/.rigline/plugins`, then core's `dist/bundled/plugins`. The user's
directory outranks the bundled set, so a fork installed over a bundled name wins — the escape hatch
that repairs a broken first-party plugin without waiting for a release. A bundled plugin cannot be
removed, only switched off, which is what `rigline disable` is for (D72).

## What a change costs to see

Three different reloads, and picking the wrong one is the commonest way to debug code that is not
running:

| changed | what it takes |
| --- | --- |
| a plugin, or `pre.js`/`post.js` | `rigline install`, then **Developer: Reload Webviews** — current window only, and it ends the in-flight turn of any Claude session in it |
| `extension.js`, via a host patch | **Developer: Reload Window** |
| the extension itself updated | a new versioned directory, so the injection is gone: `rigline install` again |

The harness is the way to avoid the reload loop for anything it can answer; see
[verification.md](verification.md).
