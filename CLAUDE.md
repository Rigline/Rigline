# Rigline — agent notes

A plugin layer for the Claude Code VS Code extension: a loader injected into the installed
extension's webview bundle, a capability-scoped context plugins are written against, and the
tooling that keeps it working across the extension's roughly weekly updates. Built to be
community-maintained.

**Start with [docs/architecture.md](docs/architecture.md)** for what Rigline is and how it fits
together, [docs/decisions.md](docs/decisions.md) for the principles and decisions the architecture
is derived from, and [docs/plan.md](docs/plan.md) for what is still open. **New work is planned in
`.local/plans/<topic>.md`**, which is gitignored: a plan is a working document, and whatever should
outlive it goes into `docs/` as the work lands. `docs/plan.md` takes no new plans. Update the plan before writing code; log status there, not here.

**Before deleting a landed plan, check its promises against `docs/`.** What a plan settled while
building, deferred, or said a doc would gain often never reaches one, and deleting the plan loses it.

**List `.local/plans/` before concluding there is no plan.** In-flight work lives there and nothing
committed points at it, deliberately: a tracked pointer into a gitignored directory goes stale the
day the plan lands and is deleted, which is how `docs/plan.md` came to name a working plan that no
longer existed. Where there is more than one, a `README.md` beside them gives the order to read and
build in. The directory is per working tree, so a worktree's plans are not in the main checkout's.

## Knowledge base

- [docs/plan.md](docs/plan.md): the open questions that are the next work, and what is deferred
  with its trigger. Nothing about where the work stands, which is git and the CHANGELOG.
- [history-1.0.md](docs/history-1.0.md), [history-m6.md](docs/history-m6.md),
  [history-m7.md](docs/history-m7.md) and [history-m8.md](docs/history-m8.md): archaeology for
  closed work — what each turned on and what
  its live reads found. Nothing in them is load-bearing.
- [docs/partial-bundles.md](docs/partial-bundles.md): why `install` refuses an unfinished extension
  directory — recording a half-written bundle as the pristine backup is silent and destroys
  `restore` (D81, D83). Both halves: structure, and a stability sample that blocks with
  `Atomics.wait` rather than making `install` async. Carries a negative result worth not
  re-proposing: a content check on the bundle's tail was evidenced against the corpus and rejected,
  because a rule that fits today's bundler refuses every install the day it changes.
- [docs/decisions.md](docs/decisions.md): the numbered principles and decisions, in order.
- [docs/research/](docs/research/): evidenced reads of Claude Code that a decision cites, each claim
  marked with how far it was verified, keeping what no decision used. Nothing that only one build
  can locate, and nothing of Anthropic's internal flag or telemetry names: those go in a `notes/`
  folder beside the version's snapshot in `c:\dev\kb`.

The internals, for a contributor to Rigline itself. The shape, not the argument — the argument is in
decisions.md, and each doc cites the decisions it rests on.

- [docs/architecture.md](docs/architecture.md): the map. What runs in Node and what in the webview,
  the one channel between them, the packages, the three registries, the install, update and boot
  pipelines, failure isolation, where state lives, which reload a change needs. Start here.
- [docs/identifiers.md](docs/identifiers.md): the layer contract, each layer and what it
  anchors on, floors and views, the stability diff, codegen's two outputs, adding a layer.
- [docs/bus.md](docs/bus.md): the protocol's three shapes, the single egress, what a tap is handed,
  the replay buffer, the rewrite chain and its refusals, `resend`, the session and tool services.
- [docs/host.md](docs/host.md): the injected runtime — what lands on disk, `pre.js`, the `post.js`
  kernel, the capability module contract, the manifest, the registry, diagnostics.
- [docs/patches.md](docs/patches.md): byte substitutions in `extension.js` — why the capability
  exists, rebuild-from-backup, the three refusals, and how to write one.
- [docs/companion.md](docs/companion.md): the VS Code extension that re-injects after an update and
  is part of Rigline (D143) — a second retrieval layer (D80), finding Node, the home lock, what it
  watches, the ensure step every injection runs, `uninstall`, the reload offer, what Rigline cannot
  see about profiles, and how to reproduce each case live.
- [docs/transcript.md](docs/transcript.md): the three-way join behind an entry, row identity through
  React, the sweep, and what a decoration must never do to a row.
- [docs/verification.md](docs/verification.md): the four tiers, the corpus, the harness, the live panel,
  the packed install, and which tier a question belongs to.
- [docs/ci.md](docs/ci.md): the delivery model. The branching rule, why versions and both dist-tags
  are derived rather than chosen, the release commands, the workflows, and what is still
  outstanding.
- [docs/releasing.md](docs/releasing.md): the published packages, the stage-then-approve split,
  the one-time setup on npm and the extension registries and why each step of it is a person's, and cutting a release.

Written for somebody else, so don't rewrite them for us:

- [docs/anthropic-compliance.md](docs/anthropic-compliance.md): what Rigline does and does not do to
  Anthropic's extension, how we read their terms, and the standing invitation to correct us. Written
  for Anthropic, linked from the top of the README. The position it commits to is D77; changing what
  it claims is a decision, not an edit. It describes what Rigline can do, which bounds every plugin:
  never a count of the bundled plugins, and those only as examples, since they reach no further than
  anybody's. A new bundled plugin should never need it to change; a new capability may. What it
  promises is a kind of thing; where it names today's instances of that kind, it says "at the time
  of writing".
- [docs/plugin-policy.md](docs/plugin-policy.md): what the host makes impossible for a plugin, what
  is asked of an author, and what we explicitly do not police. Written for a plugin author. Keep the
  two halves apart — a guarantee the architecture backs, and an obligation nobody is checking. We do
  not claim to review plugin source, and the licence stays MIT (D79).
- [SECURITY.md](SECURITY.md): reporting a vulnerability, or a plugin breaching plugin-policy.md,
  privately through GitHub. Written for a reporter. What it counts as a vulnerability is
  plugin-policy.md's walls, so the two change together.
- [README.md](README.md): the front door, for somebody deciding from one screen whether Rigline is
  worth their time. That screen is what they get, a picture, the install, and the compliance notice
  D77 promises at the top; how it works comes after. [packages/cli/README.md](packages/cli/README.md)
  is the same front door on npm, with absolute image URLs.
- [docs/config.md](docs/config.md): `~/.rigline/config.yaml`, what it holds and how commands edit it,
  and the files beside it. Written for a user. The header every new `config.yaml` carries links it.
- [docs/layout.md](docs/layout.md): arranging the panel, editing in place first, then the `layout`
  key and `rigline layout`. Written for a user. config.md keeps only a pointer to it.
- [docs/screenshots.md](docs/screenshots.md): every image the docs show, and a script for capturing
  each by hand. Written for whoever redoes them. An image a doc gains goes in its list.
- [docs/presets.md](docs/presets.md): a layout in a file — the four verbs, what a preset carries and
  what it refuses, the three that ship, and picking one in the panel. Written for a user. The
  foundation is D131: a preset is a layout, never a rig, so it installs nothing and switches nothing
  off; the reader's strictness is D132; the bake, the one directory read behind it and the panel's
  row text are D133. A row holding only an absent plugin's elements does not survive a panel edit,
  which is stated rather than fixed — the concept the panel lacks is named in D133.
- [docs/anchors.md](docs/anchors.md): what an anchor is, and repairing one through
  `~/.rigline/anchors.json` without waiting for a release. Written for a user.
- [docs/support.md](docs/support.md): where Rigline works and what is not supported yet, as a
  matrix. Written for a user. What gets supported first goes by demand, not by who asked first, so
  it never gives a date and nothing here promises one.
- [docs/stability.md](docs/stability.md): what the current major keeps stable, for a plugin and for a
  person's machine, and what it does not. Written for both. It is a promise: a change that would
  break something on it waits for a major, and changing what it claims is a decision.
- [docs/authoring.md](docs/authoring.md): writing, testing and shipping a plugin. Written for a
  plugin author; `packages/create-plugin/template/` is the scaffold it starts from.

## Rules that will cost you if you break them

- **Expose a curated verb, never a channel.** Which Claude Code functionality a plugin may reach is
  Rigline's decision and not an author's: a plugin names no message type, no settings key and no
  payload, and a verb's field set is closed and enumerated in host code (P9, D120 as amended). The
  tell that a capability has become a channel is that its reach widens when the extension's does,
  with no decision of ours in between. `apply_settings` is the worked case — it takes arbitrary keys,
  so having the host build the payload bounded the values and left Claude Code's whole settings table
  reachable. A write that reaches Claude Code's own settings or behaviour needs a person as well as a
  verb — a plugin persisting state of its own does not — and what proves the person differs by case,
  so read D120 rather than assuming one mechanism covers it. `navigator.userActivation` is not that
  mechanism: it reads active during `setup`, before anything has been clicked.
- **Build no secrecy from plugins inside the webview.** A plugin runs in the app's realm and reads
  every message on the bus ([authoring.md](docs/authoring.md)), so hashing, hiding or gating a value
  there guards nothing and costs code. The walls are D79's — no network, no files, no Node — and a
  threat model that needs another wall is a decision, not a helper function.
- **A decision's number is only safe at merge time.** `decisions.md` hands out the next free number,
  which is a race whenever another session or branch is also appending: check it when you write the
  entry *and* again before you merge, because the number you took may have been claimed in between.
  It cost the settings work D133 and D134, both filed against a free number and both taken on `main`
  by something else by the time the branches met; they are D137 and D138. Renumbering is not just
  the heading — the entry's own cross-references, `CLAUDE.md`, the plans, source comments and test
  names all cite it. Find that set by diffing the two refs, never by eye: with both numbers live on
  both sides, the file cannot tell you which citation means which entry. Afterwards assert every
  citation resolves to a defined entry. `c:\dev\knowledge\merging-append-only-docs.md` has both as
  scripts, and the same file's other half is why a cut release swallows a branch's `Unreleased`
  entries. Taking a
  `P` number for a principle sidesteps the race, since those move far more slowly.
- **Never name a minified JS identifier.** Bundler-generated, changes every build. Plugin-facing
  hooks come from harvested layers or the curated anchor table. Build-time harvesting may anchor on
  unminified property names only because codegen asserts every anchor and fails loudly.
- **Never put third-party code in the static import.** A throw there blanks the panel with no
  attribution. Plugins load after boot, dynamically, each in its own try/catch.
- **Look classes up module-scoped, and remember a class still is not an identity.** Local names are
  reused across modules, which is what module-scoping fixes. It does not fix the other half: one
  module-scoped class can be applied to several different controls, because a class names a look and
  sharing a look is what a style is for. `modelPill_gGYT1w` is on the model picker *and* the
  agent-map button, and resolving it to `[0]` put three decorations on the wrong one for an
  afternoon while every check reported green. Five of fifteen identity anchors have this property
  (D7). So an anchor resolves to a *selector* and the host queries with `querySelector`: never add a
  `kind: "singleton"` entry without checking what else wears its class, and never reach for a class
  where a selector is what you want.
- **Never decorate a container whose owner measures its children.** The composer footer sums the
  widths of its own element children to pick one of three fit stages and resets that measurement,
  through `flushSync`, on any foreign mutation inside it — so a decoration there is part of the
  layout decision *and* a trigger for it. Anchoring one to the model pill, which the widest stage
  moves out of the footer, oscillates at one cycle per frame and makes the composer unclickable.
  Footer decorations anchor to `footerSpacer`, which renders in every stage, via `mountBefore`
  (D54). The general rule the anchor table now carries: before mounting, ask what the parent does
  about its children.
- **Cite a decision, never restate it.** The argument lives in [docs/decisions.md](docs/decisions.md);
  a source comment gets the one sentence a reader needs *here* plus `(D74)`. Re-explaining the
  reasoning inline gives it two homes that drift, and it is how a comment grows to four lines when
  one was required. Comments here have been running long — keep them to the minimum the code and its
  surroundings cannot supply.
- **Bound any regex you run over a stringified record.** `JSON.stringify` output is one line;
  `.*` and `(.+?)` cross into unrelated fields. Exclude `"` and `\` and cap the length.
- **Patch bundles byte-faithfully, and whole.** Write through `writeFileAtomic` (D114), and read and
  write bytes: text-mode I/O rewrites every line ending on Windows. Format before `pnpm build`: it
  rewrites sources, and a build older than its sources is one `bundledDir()` refuses, which fails
  every harness file at once. `codegen` reads `generated.ts` in either ending, which a plugin
  author's own checkout elsewhere may need.
- **Keep `index.js.orig` and `extension.js.orig` intact.** They are the only recovery from a blank
  panel or a broken extension host.
- **Never point a test at the live extension directory.** Copies only.
- **Run `pnpm build`, not `pnpm -r build`, before any test run.** The recursive one builds each
  package and stops; the copy into `dist/bundled` is the *root* `build` script's second step, so
  `pnpm -r build` leaves a stale bundle and `bundledDir()` refuses — in core's own `assets` tests as
  readily as in the harness, which is where this actually bites. The harness is the reason the guard
  exists: it drives the *real* bundle in a browser and `preparePayload` copies
  `dist/bundled/{pre,post}.js`, so vitest alone exercises whatever was last built, not your source. `dist/bundled` is a copy, so the chain is `src` -> each `dist` ->
  `dist/bundled`, and a break anywhere in it means the payload is not what your source says.
  `bundledDir()` checks the whole chain and refuses with the build command — so this costs you a
  re-run rather than a green result about code that is not loaded, but the rebuild is still yours to
  do.
- **Code kept twice names its other copy, in both copies.** The wrapper depends on no Rigline
  package (D69), so a rule both sides need is written twice, and changing one copy without the
  other fails silently. Each copy's comment gives the other's path.
- **A plugin's problem never blocks the install.** Report it by name, inject around it, refuse it
  at load. A collapsed harvest refuses its one version and leaves it as it was (D104); only
  Rigline's own build failure stops the run.
- **Never spawn `npm` or `pnpm` by bare name.** On the Windows runner each is a `.cmd`, which a
  spawn without a shell never finds, while this machine's nvm puts `.exe`s on PATH, so it passes
  here and fails only in CI. Run npm as `process.execPath` with `findNpmCli()`, and pnpm through
  `cmd /d /s /c` on Windows, as the packed tests do. `c:\dev\knowledge\node-tooling.md` has the why.

## Working on the live extension

    pnpm build              # host, core, cli, the first-party plugins, then core's dist/bundled
    pnpm rigline install    # the companion where a profile needs it, then inject every version, bake
                            # plugins, record the baseline; --verbose for detail
    pnpm rigline check      # the same report, writing nothing
    pnpm rigline add SPEC   # install a plugin from a directory or npm, name it, re-inject
    pnpm rigline remove N   # delete a plugin from ~/.rigline/plugins, and re-inject
    pnpm rigline disable N  # switch a plugin off in config.yaml, and re-inject
    pnpm rigline enable N   # switch it back on, and re-inject
    pnpm rigline list       # every plugin, in load order: version, origin, source, switch, uses
    pnpm rigline layout     # where each element is; place, order or reset, and re-inject
    pnpm rigline layout presets          # the shipped presets and yours
    pnpm rigline layout apply NAME|FILE  # a preset in place of your layout, and re-inject
    pnpm rigline layout export NAME|FILE # your layout as a preset
    pnpm rigline layout undo             # the layout the last apply replaced, and re-inject
    pnpm rigline status     # per version: vanilla or patched, by backup
    pnpm rigline restore    # every version back to the extension's bytes
    pnpm rigline uninstall  # restore, and the companion out of every VS Code profile
    pnpm rigline codegen    # regenerate plugin-api's generated.ts
    pnpm rigline diff A B   # identifier drift between two extension dirs
    pnpm rigline doctor     # install state per version, as a pasteable report

`pnpm rigline <command>` is a root script forwarding to `rigline-engine`, core's bin, linked by the
root's `@rigline/core` devDependency. **This checkout does not use the `rigline` package**, and must
not: that is the retrieval layer a user installs, and running it here would fetch an engine from npm
(D69). Every verb below is the engine's and reads the same either way — `rigline check` is what a
user types, `pnpm rigline check` is what you type. `update` is the engine's too, but only its second
half: here `pnpm rigline update` moves plugins from npm and re-injects, and never moves the engine,
which is the wrapper's first half (D106).

**An argument containing a space cannot go through `pnpm rigline`.** pnpm's shim loses the quoting
and cmd.exe then splits the *Node interpreter path*, so `pnpm rigline layout apply "my
preset.yaml"` dies naming a directory that has nothing to do with what you typed and never reaches
the engine — the missing `$ rigline-engine ...` echo is the tell. Call the bin directly:
`node packages/core/dist/engine/bin.js layout apply "my preset.yaml"`. Any bin through pnpm has
it, so `pnpm vitest -t "two words"` fails the same way: filter on one word instead. Calling
`node_modules/vitest/vitest.mjs` directly is no way round it for the harness, which resolves a
second vitest copy and so finds no runner (`reading 'config'`). The detail is in
`c:\dev\knowledge\node-tooling.md`.

Rebuilding the payload or a plugin and running `install` again refreshes the files in place
without rewriting the bundle. `restore` is the undo and the recovery from a blank panel; it needs
only Node and this checkout.

`install` from this checkout also rewrites the root `generated.ts` from the newest Claude Code
installed, and says it needs you. When that is newer than the harness's `HARNESS_VERSION`, `git
checkout -- generated.ts` unless you are moving the harness, which is `pnpm corpus:add`
([verification.md](docs/verification.md), *Adding a version to the corpus*): `page.test.ts` holds
the two together.

`install` is the one write command about the injection, and `check` is its read-only half. `add`,
`remove`, `disable` and `enable` change the plugin set and re-inject afterwards, so a plugin is one
reload away rather than one reload and a command a person has to know about (D55, D56). `rigline
update` is split: the wrapper moves the engine, then the engine moves the plugins and re-injects
behind both (D55, D69, D106).

The first-party plugins are bundled inside `@rigline/core` and discovered in place, so this
checkout's `plugins/` shadows them and `disable` is the only way to decline one (D71, D72). In a
published install they are the only root that has them; here they are found twice, quietly.

**Point the companion at this checkout's engine.** `pnpm rigline install` puts this checkout's
build of the companion into every profile with Claude Code, and whenever it adds one it prints the
line to add to VS Code's user settings: `rigline.enginePath`, naming this checkout's
`packages/core/dist/engine/bin.js` (D94, D143). Set it in every profile the companion is in, which
is every profile with Claude Code, not only the one you work in, because every profile's companion
writes the same Claude Code directories. Unset, every extension-host start — *Reload Window*, *Restart Extensions*, opening VS
Code — has the companion run `install` with the released engine, whose payload silently replaces
this checkout's while every check passes, and everything it runs for the panel, Save included, is
released code. Set, the status item reads *Rigline (dev)*. The tell that it is not working is a
copied report without what you just built; compare the installed `post.js` with
`packages/core/dist/bundled/post.js`. `pnpm build` and `pnpm rigline install` again after changing
the companion itself, or after giving another profile Claude Code: while `rigline.enginePath` is
set, the companion installs no companion anywhere (D144), so the checkout's `install` is what moves
it. A profile without the setting still replaces a checkout build at an older version than the
release's, and `install` puts it back. Switching the machine between the checkout and the release
is CONTRIBUTING.md's *The checkout or the release*.

**From a worktree beside another session, stop at the harness.** There is one live extension: an
`install` from the worktree and one from the main checkout overwrite each other's payload, and the
next reload re-injects whichever checkout `rigline.enginePath` names. Look at it live after the merge.

**Copy `.local/` out of a worktree before removing it.** It is gitignored and so per working tree,
which means the plans in `.local/plans/` exist nowhere else, and `git worktree remove` deletes
ignored files without warning — being ignored is what stops them blocking the removal, not what
protects them.

An update installs a new versioned directory and deletes the old one, so it silently reverts the
injection. A window that was open keeps running the old directory until *Developer: Reload Window*.
A payload change needs *Developer: Reload Webviews* (current window only, and it ends the in-flight
turn of any Claude session in that window). A changed host patch needs a window reload.

A Linux checkout lives at `~/rigline-linux` inside WSL Ubuntu, with its own `node_modules` — one
directory cannot hold both platforms' native binaries. It exists because the release gate runs on
one platform and so cannot see a platform assumption, which is how `1.0.0-alpha.7` was spent. Use
`bash -ic`, not `-lc`: nvm installs into `.bashrc`, which a login shell does not read. The corpus is
at a Windows path, so its tests skip there with a reason: a healthy run there is zero failures and
every skip naming the corpus, not a particular number of skips.
[docs/releasing.md](docs/releasing.md) has the command, how to learn that number when something has
to match it, and why CI, not this, is the gate.

Reference bundles are at `c:\dev\kb\vscode-claude-code-versions\<version>\`. The extension deletes
superseded versions, so snapshot a new one there before it goes, from its `.orig` backups:
[docs/verification.md](docs/verification.md) has the recipe. Older VSIXs can be fetched from
the Marketplace.

The CLI is in none of them. It is `resources/native-binary/claude.exe` in the installed extension,
a Bun build whose JavaScript `grep -a -o '.{300}some phrase.{300}'` reads, and each running CLI
process describes itself in `~/.claude/sessions/<pid>.json`. Read the CLI there before inferring
its behaviour from what reaches the panel.

## Workflow

Work on `main` and commit straight to it; commit at each checkpoint rather than accumulating a
large tree. Stage by path if `git status` shows changes you did not make. Commit messages go
through a file (`.local/.commitmsg.tmp`) and `git commit -F`.

**A user-visible change updates `CHANGELOG.md` in the same commit**, under `## Unreleased` (D60).
User-visible means somebody installing a package would notice: behaviour, the CLI's surface, what a
plugin can do, what the scaffolder emits, a dependency floor. Refactors, docs and tests are not,
and padding the file with them makes the real entries harder to find. It is written for somebody
reading it on npm, not for us — say what changed for them, not which function moved.
`pnpm release <increment>` cuts and pushes a version — changelog, manifests, commit, tag — then
waits for npm and approves every package in order (D146); `pnpm release:finish` resumes one that
was stopped. The release refuses a version the changelog has no section for.
[docs/releasing.md](docs/releasing.md) is the runbook. **Both publish, so they are Leo's to run.**
Check a change to the release scripts with their tests under `scripts/lib/` and `pnpm release
<increment> --dry-run`, which loads every module and exits before writing anything.

**Panel text states; the docs explain (D130).** A first-party pill, tooltip or menu item says what
is there, for a person who reads it daily. Keep a short hint at how to use it, and a distinction
that changes how a value reads. A minor caveat goes in the plugin's README. Width under the
composer is the scarcest thing in the panel (Leo, 2026-10-17): an element never repeats what Claude
Code's own controls already show, and a word a highlight or a position already says is cut.

**Until 1.0.0 ships, compatibility with an earlier alpha is not a reason against a design.**
stability.md binds from 1.0.0. Choose the right shape, and where a person's files need it, migrate
them once; an older alpha failing on a migrated file is expected.

**Transient version skew between live parts earns almost no machinery** (Leo, 2026-10-16). Two
windows can run different payloads, because a window keeps the extension directory it booted with
until a reload, and an older companion can meet a newer engine. Those windows are narrow and they
*settle* — the companion offers the reload that ends them — so reduced or absent functionality while
they last is the right answer, and a version that says "I do not understand this, fall back" is the
whole of what is wanted. What this rules out is building compatibility across the skew: translating
between protocol versions, keeping two shapes alive, or arguing that a format must be right first
time because peers coexist. It is not a reason against getting a shape right, and not a licence for
a skew that *does not* settle — a file on disk outlives every window, so what persists is governed
by stability.md instead.

Toolchain: pnpm 12, Node 22.12+ (26 here), TypeScript 6, Rolldown, Vitest, ESLint with
typescript-eslint, and Prettier (D136). Semicolons are
required. CI runs lint, typecheck, build and test on every push and pull request, over a Node
matrix whose lowest rung is the `engines` floor the published packages declare (D59) — so moving
that floor means moving the rung and six manifests together.
