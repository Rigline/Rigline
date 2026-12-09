/**
 * The curated anchor table: stable names for the pieces of the extension's UI a plugin may target.
 *
 * The extension's stylesheet is CSS-modules output, so every class is `<local>_<hash>` where the
 * six-character hash identifies the module the class was defined in. Local names are reused across
 * modules (`message` is defined in five, `menuPopup` in five, `branchPill` in two), so a class is
 * only meaningful as a module-scoped pair. Plugins could carry those pairs themselves, and may
 * (`uses.classes` in the manifest, `ctx.cls()` at runtime), but a pair is opaque to read, opaque to
 * review, and has to be corrected in every plugin when the extension moves it.
 *
 * This table is the alternative: one name per piece of UI, resolved to the pair here, validated
 * against every extension version by the update flow, and corrected in one place. A plugin
 * declares `uses.anchors: ["modelPill"]` and calls `ctx.anchor("modelPill")`. An anchor whose
 * class has gone from the installed extension is reported against this table and refuses only
 * the plugins that declared it.
 *
 * **A class is not an identity** (D7). One class is applied wherever that look is wanted, so
 * `modelPill_gGYT1w` is on the model picker *and* on the agent-map button, and a name resolved to
 * a bare class and taken as `[0]` can point at the wrong control while every check passes. So an
 * entry says which of three things it names — one element, many elements, or a look to borrow —
 * and carries whatever else it takes to pick its element out of the ones sharing the class. Core
 * counts how many places the bundle applies each class and refuses to resolve a `singleton` that
 * is applied more than once without a refinement — or without `knownSites`, which is how an entry
 * says the extra references were read and are one control.
 *
 * Adding an entry: verify the pair against the installed bundle (the class map the core harvests
 * is the source of truth; search the bundle for `local:"local_hash"`), describe what the element
 * is and where it renders, mark whether it is one element, many, or a style to borrow, refine it
 * against whatever else carries the class, and note any condition under which it does not render.
 * An entry is a promise to keep the name pointing at the same piece of UI across versions.
 */

import type { SlotPosition } from "./elements.ts";

/** The webview surfaces the extension creates. The full editor is the one with no distinguishing global. */
export type Surface = "editor" | "sidebar" | "sessionList";

/**
 * What an anchor names.
 *
 * `singleton` and `collection` were one `element` kind until the uniqueness rule needed saying:
 * the model pill is one element and a second match is a bug, transcript rows are many by design
 * and the question there is whether everything carrying the class really is a row. Held apart,
 * the distinction is simply which of the two standard query calls the host makes. `style` is
 * exempt from all of it, because a borrowed class being applied in several places is the point of
 * borrowing it.
 */
export type AnchorKind = "singleton" | "collection" | "style";

export interface AnchorSpec {
  /** The six-character CSS-module hash. */
  readonly module: string;
  /** The local class name inside that module. */
  readonly local: string;
  /** One element, many elements, or a look a plugin borrows for its own markup. */
  readonly kind: AnchorKind;
  /** What it is and where it renders, for authors and for anything describing a plugin. */
  readonly description: string;
  /**
   * The rest of the selector, appended to the resolved class: `[role="combobox"]`, `:not(...)`,
   * a second class. Plain CSS, with none of our own vocabulary in it. Required of a `singleton`
   * whose class the bundle applies at more than one site, and the way a `collection` says which of
   * the elements carrying the class are the ones it means.
   *
   * Anchor it on something that crosses a serialisation boundary (P1) — ARIA, a `data-` attribute
   * the app queries itself — and never on a second hashed class, which would need resolving too.
   */
  readonly refine?: string;
  /**
   * The name of an ancestor anchor this one sits inside, resolved to
   * `<ancestor selector> <this selector>`. For the case a module-and-local pair can never express:
   * a class that means one thing inside a particular container and something else outside it. An
   * ancestor that does not resolve leaves this one unresolved rather than falling back to the bare
   * class.
   *
   * Typed `string` rather than `AnchorName` because `ANCHORS` infers its own key union, so naming
   * the union here makes the table circularly reference itself. `WithinAnchors` below asserts the
   * same thing after the fact, and the table's own test asserts what a type cannot: that the
   * ancestor is an element rather than a style, and that no chain of them loops.
   */
  readonly within?: string;
  /**
   * "I have read these application sites and they are one control." For a `singleton` only, and
   * only where a refinement is not the answer.
   *
   * The site count is an upper bound: it counts every reference to a class, so the bundle passing
   * one somewhere as a value reads as a site — which is exactly what one of `modelPill`'s three
   * already is. Without this, a maintainer meeting that has two discharges, and both are bad: a
   * refinement against something that discriminates nothing, or relabelling the anchor
   * `collection`, which switches the check off permanently. Under weekly extension releases the
   * relabel is the cheaper move every time, so the rule would corrode itself.
   *
   * It is bounded, not a blanket exemption: a count above `count` is ambiguous again, and the
   * failure names both numbers. `why` is required for the same reason a host patch's is — the field
   * exists to be read by the next person, and a bare number invites bumping without looking.
   */
  readonly knownSites?: { readonly count: number; readonly why: string };
  /** The surfaces it renders on, where known. Absent means not yet measured. */
  readonly surfaces?: readonly Surface[];
  /**
   * Where an element may go at this anchor; absent means nowhere. Marked only where an element has
   * been placed and its container does not fight it (D54, D90).
   */
  readonly slots?: readonly SlotPosition[];
  /** The condition under which it renders, when it is not always present. */
  readonly when?: string;
}

export const ANCHORS = {
  modelPill: {
    module: "gGYT1w",
    local: "modelPill",
    kind: "singleton",
    refine: '[role="combobox"]',
    description:
      "The model picker pill in the composer footer. It is a combobox button, so mount after it rather than inside it, or a decoration inherits its click handling and its accessible name and stops being selectable text. The agent-map button wears the same pill class and is not a picker, which is what the refinement excludes. Read it for what the pill says; do not mount on it. The footer moves it between two containers as the footer's fit ladder changes stage, so a decoration anchored here enters and leaves a container whose owner measures its children, and oscillates against it (D54). Footer decorations go on footerSpacer.",
    surfaces: ["editor", "sidebar"],
  },
  modelPillRow: {
    module: "gGYT1w",
    local: "modelPillRow",
    kind: "singleton",
    description:
      "The wrapper the composer footer puts the model pill in once the footer is too narrow to hold it inline. Not a static layout variant: the footer measures its own children and escalates a three-stage fit ladder, and this row is stage 2 (D54). Anything mounted here is on screen only while the footer is that narrow.",
    surfaces: ["editor", "sidebar"],
    when: "Only at fit stage 2, which the footer sets on itself as data-fit-stage; the pill always renders, the row only sometimes.",
  },
  footerSpacer: {
    module: "gGYT1w",
    local: "spacer",
    kind: "singleton",
    knownSites: {
      count: 3,
      why: "the other two are the footer's own fit measurement: one tests a child against the class, one reads the gap's width as the room a squeezed name may take",
    },
    description:
      "The flexible gap dividing the composer footer's left cluster from its right. The anchor for a footer decoration, and the reason is the footer rather than the gap: the footer measures the widths of its element children to decide a three-stage fit ladder, and resets that measurement through flushSync on any foreign mutation inside it, so a decoration whose footer membership changes with the stage fights the ladder that moved it (D54). This one renders in both layouts, so a decoration mounted against it contributes a constant width and the ladder converges. The footer counts the spacer itself as zero width, by class. Use mountBefore to land at the end of the left cluster; mountAfter puts a decoration at the start of the right cluster, before Rigline's own pill and the permission-mode picker.",
    surfaces: ["editor", "sidebar"],
    slots: ["before", "after"],
  },
  selectionChip: {
    module: "gGYT1w",
    local: "selectionChip",
    kind: "singleton",
    description:
      "Claude Code's chip in the composer footer naming the editor context the next message carries, the selected lines or the open file, with an X that drops it. Rigline hides it while editor.attach is ask and draws its own in its place.",
    surfaces: ["editor", "sidebar"],
    when: "The panel's session holds a selection or an open file, from 2.1.269.",
  },
  selectionDivider: {
    module: "gGYT1w",
    local: "divider",
    kind: "singleton",
    description:
      "The divider the composer footer draws immediately before the selection chip, and only with it.",
    surfaces: ["editor", "sidebar"],
    when: "Whenever selectionChip renders.",
  },
  cacheIndicator: {
    module: "a_iRsA",
    local: "host",
    kind: "singleton",
    knownSites: {
      count: 2,
      why: "2.1.336 draws the wrapper in two components, the new look's bare warm icon and the full indicator: one control in two states, never both at once",
    },
    description:
      "Claude Code's prompt-cache indicator in the composer footer: a clock, with the minutes left while the cache is warm, red once it is cold, and its tooltip. This is the wrapper holding both. cache-clock hides it while its own clock is on the page.",
    surfaces: ["editor", "sidebar"],
    when: "In the new look, only once the cache is cold; in the old look, whenever the panel knows the cache's lifetime. From 2.1.278.",
  },
  composer: {
    module: "07S1Yg",
    local: "inputContainer",
    kind: "singleton",
    description: "The container of the prompt input at the foot of the transcript.",
    surfaces: ["editor", "sidebar"],
  },
  composerBox: {
    module: "cKsPxg",
    local: "inputContainer",
    kind: "singleton",
    description:
      "The bordered box of the composer: the prompt input, the controls row and, at fit stage 2, the model pill's own row. A fieldset inside the composer's form, so a button with no type placed in it submits the prompt unless Rigline placed it. Its background is absolutely positioned over the whole box, so a child needs position: relative to be seen and clicked. Rigline's rows are kept last in it.",
    surfaces: ["editor", "sidebar"],
  },
  transcriptRow: {
    module: "07S1Yg",
    local: "message",
    kind: "collection",
    refine: "[data-transcript-message]",
    description:
      "Every transcript row, user and assistant alike. The transcript capability finds rows by this class. React can hand one element to a different message, so hold nothing against an element. The refinement is the app's own row marker, which it queries itself; without it the focus view's todo item comes back as a row.",
    surfaces: ["editor", "sidebar"],
  },
  assistantRow: {
    module: "07S1Yg",
    local: "timelineMessage",
    kind: "collection",
    refine: '[data-testid="assistant-message"]',
    description:
      "An assistant transcript row. The class alone is the timeline look rather than the row: the focus view's fold, subagent and todo rows all wear it, and so does a user row carrying IDE diagnostics, which is why this is refined down to the app's own test id.",
    surfaces: ["editor", "sidebar"],
  },
  userRow: {
    module: "07S1Yg",
    local: "userMessageContainer",
    kind: "collection",
    refine: '[data-transcript-message]:not([aria-label="Claude Code"])',
    description:
      "A user transcript row. The refinement is the app's own row marker, which the per-block containers nested inside the row do not carry, less the panel's own notes, which wear the row's class and marker under Claude Code's name.",
    surfaces: ["editor", "sidebar"],
    when: "Most user rows carry it; a user row with IDE diagnostics wears the assistant row's class instead. Rely on transcriptRow to enumerate rows.",
  },
  sessionListItem: {
    module: "OOQiHg",
    local: "sessionItem",
    kind: "collection",
    description:
      "One row of the session list. The list is virtualised, so only rows on screen exist.",
    surfaces: ["sessionList"],
  },
  sessionListItemName: {
    module: "OOQiHg",
    local: "sessionName",
    kind: "collection",
    within: "sessionListItem",
    description:
      "The title text inside a session-list row. Scoped to the row rather than refined, because the name renders as a span in one branch and a contentEditable span in another and both are legitimately it; the containment is what the pair alone could never say.",
    surfaces: ["sessionList"],
  },
  sessionStatusFilterButton: {
    module: "OOQiHg",
    local: "statusFilterMenuButton",
    kind: "singleton",
    description: "The button that opens the session list's status and tab filter menu.",
    surfaces: ["sessionList"],
  },
  worktreePill: {
    module: "OOQiHg",
    local: "worktreePill",
    kind: "collection",
    description: "The pill naming a session's worktree in the session list.",
    surfaces: ["sessionList"],
    when: "The session is in a worktree other than the one the window is open on.",
  },
  worktreeBannerName: {
    module: "aqhumA",
    local: "worktreeBannerName",
    kind: "singleton",
    description: "The worktree name inside the banner that says this session is in a worktree.",
    surfaces: ["editor", "sidebar"],
    when: "The panel's session is in a worktree other than the one the window is open on.",
  },
  marketplaceTabBar: {
    module: "yumWmQ",
    local: "tabBar",
    kind: "singleton",
    description: "The tab bar of the plugin marketplace dialog.",
    when: "The marketplace dialog is open.",
  },
  footerMenuPopup: {
    module: "8RAulQ",
    local: "menuPopup",
    kind: "style",
    description:
      "The composer footer's own pop-up menu. Borrow these footerMenu* classes so a plugin's pop-up matches the app's.",
  },
  footerMenuPopupRight: {
    module: "8RAulQ",
    local: "menuPopupRight",
    kind: "style",
    description: "The right-aligned variant of the footer pop-up.",
  },
  footerMenuHeader: {
    module: "8RAulQ",
    local: "menuHeader",
    kind: "style",
    description: "The header block of the footer pop-up.",
  },
  footerMenuHeaderTitle: {
    module: "8RAulQ",
    local: "menuHeaderTitle",
    kind: "style",
    description: "The title inside the footer pop-up's header.",
  },
  footerMenuHeaderHint: {
    module: "8RAulQ",
    local: "menuHeaderHint",
    kind: "style",
    description: "The hint text inside the footer pop-up's header.",
  },
  footerMenuDivider: {
    module: "8RAulQ",
    local: "menuDivider",
    kind: "style",
    description: "A divider between footer pop-up sections.",
  },
  footerMenuItem: {
    module: "8RAulQ",
    local: "menuItemV2",
    kind: "style",
    description: "A row in the footer pop-up.",
  },
  footerMenuItemText: {
    module: "8RAulQ",
    local: "menuItemText",
    kind: "style",
    description: "The text block of a footer pop-up row.",
  },
  footerMenuItemLabel: {
    module: "8RAulQ",
    local: "menuItemLabel",
    kind: "style",
    description: "The label of a footer pop-up row.",
  },
  footerMenuItemDescription: {
    module: "8RAulQ",
    local: "menuItemDescription",
    kind: "style",
    description: "The description under a footer pop-up row's label.",
  },
  itemTime: {
    module: "cO8y_Q",
    local: "itemTime",
    kind: "style",
    description:
      "The app's small, dimmed time label. Borrow it for a time that should look like the app's own.",
  },
} as const satisfies Record<string, AnchorSpec>;

export type AnchorName = keyof typeof ANCHORS;

export const ANCHOR_NAMES = Object.keys(ANCHORS) as readonly AnchorName[];

/**
 * Whether `anchor` can render on `surface`, by the table. `surfaces` absent means not yet measured,
 * which reads as yes: as no, it would switch off everything resting on half the table (D68).
 */
export function rendersOn(anchor: string, surface: Surface): boolean {
  const spec = (ANCHORS as Partial<Record<string, AnchorSpec>>)[anchor];
  return !spec?.surfaces || spec.surfaces.includes(surface);
}

/** Every name the table's `within` fields mention. */
type WithinNames = {
  [K in AnchorName]: (typeof ANCHORS)[K] extends { readonly within: infer W } ? W : never;
}[AnchorName];

/**
 * `AnchorSpec.within` has to be typed `string` to keep the table from circularly referencing its
 * own key union, so the narrowing it wanted is asserted here instead: this alias fails to compile
 * if any `within` names something that is not an anchor. Exported so that it is a declaration
 * rather than an unused local, and so the failure names the file a reader has to fix.
 */
export type WithinAnchors = OnlyAnchorNames<WithinNames>;

/** The constraint is the assertion: a `within` that is not an anchor name fails to satisfy it. */
type OnlyAnchorNames<T extends AnchorName> = T;
