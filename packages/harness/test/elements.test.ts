/**
 * Elements against the real bundle (D90): an anchor slot in the composer footer, the rigRow zone at
 * the foot of the composer box, the submit guard, and what happens to an element with nowhere to go.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { FixturePlugin } from "../src/payload.ts";
import {
  footerChanges,
  harnessSkipReason,
  RIGLINE_OFF,
  register,
  runLook,
  HARNESS_VERSION as VERSION,
} from "../src/suite.ts";

const SPACER = { anchor: "footerSpacer", at: "before" } as const;
const AFTER_SPACER = { anchor: "footerSpacer", at: "after" } as const;
/** At stage 2 the old look moves the model pill into a row of its own, and the new look keeps it. */
const OLD_LOOK = runLook() === "old";

interface CheckLine {
  readonly name: string;
  readonly verdict: string;
  readonly detail: string;
}

/** One of core's check lines, run now. */
function coreCheck(page: Page, name: string): Promise<CheckLine | null> {
  return page.evaluate((wanted) => {
    const bridge = (
      globalThis as {
        __rigline?: {
          checks: {
            run(): readonly { contributor: string; results: readonly CheckLine[] }[];
          } | null;
        };
      }
    ).__rigline;
    const host = bridge?.checks?.run().find((g) => g.contributor === "rigline");
    return host?.results.find((r) => r.name === wanted) ?? null;
  }, name);
}

const skip = await harnessSkipReason(VERSION);

describe.skipIf(skip !== null)(
  `elements against the real bundle${skip ? ` (${skip})` : ""}`,
  () => {
    const boot = register(VERSION);

    it("places elements either side of the footer spacer, and the RIG pill before the mode picker", async () => {
      const slotted: FixturePlugin = {
        name: "slotted",
        manifest: {
          elements: {
            badge: { title: "Badge", placements: [SPACER], default: SPACER },
            tail: { title: "Tail", placements: [AFTER_SPACER], default: AFTER_SPACER },
          },
        },
        source: `import { jsx } from "react/jsx-runtime";
import { Pill } from "@rigline/plugin-api/ui";
export default { setup(ctx) {
  ctx.element("badge", () => jsx(Pill, { children: "badge" }));
  ctx.element("tail", () => jsx(Pill, { children: "tail" }));
} };`,
      };
      const booted = await boot({ plugins: [slotted], layout: RIGLINE_OFF });
      const { page } = booted;
      try {
        await page.waitForSelector('[data-rigline-slot="slotted/badge"] .rigline-ui-pill');
        await page.waitForSelector('[data-rigline-slot="slotted/tail"] .rigline-ui-pill');
        await page.waitForSelector(".rigline-pill");
        const order = await page.evaluate(() => {
          const badge = document.querySelector('[data-rigline-slot="slotted/badge"]');
          const name = (e: Element | null) => {
            if (e === null) return null;
            if (e.classList.contains("spacer_gGYT1w")) return "spacer";
            if (e.classList.contains("container_8RAulQ")) return "mode";
            if (e.querySelector(".rigline-pill") !== null) return "rig";
            if (e.hasAttribute("data-mic-slot")) return "mic";
            return e.getAttribute("data-rigline-slot") ?? e.className;
          };
          const run = [badge];
          while (run.length < 8 && name(run.at(-1) ?? null) !== "mode") {
            run.push(run.at(-1)?.nextElementSibling ?? null);
          }
          return {
            owner: badge?.getAttribute("data-rigline-mount") ?? null,
            text: badge?.textContent ?? null,
            run: run.map(name),
          };
        });
        // The new look portals its mic button into a slot of its own, and the pill stays left of it (D54).
        expect(order).toEqual({
          owner: "slotted",
          text: "badge",
          run: [
            "slotted/badge",
            "spacer",
            "slotted/tail",
            "rig",
            ...(OLD_LOOK ? [] : ["mic"]),
            "mode",
          ],
        });
        expect(await coreCheck(page, "elements are placed")).toMatchObject({
          verdict: "pass",
          detail: "2 placed, 0 off",
        });
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("draws the RIG pill as the footer's other pills are, in its own colour", async () => {
      const slotted: FixturePlugin = {
        name: "slotted",
        manifest: {
          elements: { badge: { title: "Badge", placements: [SPACER], default: SPACER } },
        },
        source: `import { jsx } from "react/jsx-runtime";
import { Pill } from "@rigline/plugin-api/ui";
export default { setup(ctx) { ctx.element("badge", () => jsx(Pill, { children: "badge" })); } };`,
      };
      const booted = await boot({ plugins: [slotted] });
      const { page } = booted;
      try {
        await page.waitForSelector('[data-rigline-slot="slotted/badge"] .rigline-ui-pill');
        await page.waitForSelector(".rigline-pill");
        const read = await page.evaluate(() => {
          const box = (selector: string) => {
            const e = document.querySelector(selector);
            const r = e?.getBoundingClientRect();
            return r ? { height: r.height, mid: r.top + r.height / 2 } : null;
          };
          const rig = document.querySelector(".rigline-pill button");
          return {
            element: box('[data-rigline-slot="slotted/badge"] .rigline-ui-pill'),
            rig: box(".rigline-pill button"),
            background: rig ? getComputedStyle(rig).backgroundColor : null,
            title: rig?.getAttribute("title") ?? null,
          };
        });
        expect(read.element).not.toBeNull();
        expect(read.rig?.height).toBe(read.element?.height);
        expect(read.rig?.mid).toBeCloseTo(read.element?.mid ?? Number.NaN, 0);
        expect(read.background).toBe("rgb(45, 125, 70)");
        expect(read.title).toBeNull();
      } finally {
        await booted.close();
      }
    }, 20000);

    it("keeps a pill's size through a flash that fits, and grows it for one that does not", async () => {
      const flashing: FixturePlugin = {
        name: "flashing",
        manifest: {
          elements: { badge: { title: "Badge", placements: [SPACER], default: SPACER } },
        },
        source: `import { jsx } from "react/jsx-runtime";
import { useState } from "react";
import { Pill } from "@rigline/plugin-api/ui";
function Badge() {
  const [flash, setFlash] = useState(null);
  window.__flash = setFlash;
  return jsx(Pill, { flash, children: "abcdefgh" });
}
export default { setup(ctx) { ctx.element("badge", () => jsx(Badge, {})); } };`,
      };
      const booted = await boot({ plugins: [flashing] });
      const { page } = booted;
      try {
        const pill = page.locator('[data-rigline-slot="flashing/badge"] .rigline-ui-pill');
        await pill.waitFor();
        const flash = (text: string | null) =>
          page.evaluate(
            (t) => (window as unknown as { __flash: (t: string | null) => void }).__flash(t),
            text,
          );
        const shown = async () => (await pill.innerText()).trim();
        const resting = await pill.boundingBox();

        await flash("copied");
        await expect.poll(shown).toBe("copied");
        expect(await pill.boundingBox()).toEqual(resting);

        await flash("a flash wider than the pill");
        await expect.poll(shown).toBe("a flash wider than the pill");
        const grown = await pill.evaluate((e) => ({
          width: e.getBoundingClientRect().width,
          spills: e.scrollWidth > e.clientWidth,
        }));
        expect(grown.width).toBeGreaterThan(resting?.width ?? Number.POSITIVE_INFINITY);
        expect(grown.spills).toBe(false);

        await flash(null);
        await expect.poll(shown).toBe("abcdefgh");
        expect(await pill.boundingBox()).toEqual(resting);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("keeps rigRow last in the composer box through fit stage 2, and gone with its last element", async () => {
      const rowed: FixturePlugin = {
        name: "rowed",
        manifest: {
          elements: { note: { title: "Note", placements: ["rigRow"], default: "rigRow" } },
        },
        source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) {
  window.__unbind = ctx.element("note", () => jsx("span", { className: "harness-row-item", children: "in the row" }));
} };`,
      };
      const booted = await boot({ plugins: [rowed], layout: RIGLINE_OFF });
      const { page } = booted;
      try {
        await page.setViewportSize({ width: 720, height: 800 });
        await page.waitForSelector('[data-rigline-zone="rigRow"] .harness-row-item');
        const box = () =>
          page.evaluate(() => {
            const box = document.querySelector(".inputContainer_cKsPxg");
            const zone = document.querySelector('[data-rigline-zone="rigRow"]');
            const item = document.querySelector(".harness-row-item");
            const rect = item?.getBoundingClientRect();
            const hit = rect
              ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
              : null;
            return {
              last: box?.lastElementChild === zone,
              afterModelRow:
                zone?.previousElementSibling?.classList.contains("modelPillRow_gGYT1w") ?? false,
              hit: hit !== null && item !== null && (hit === item || item.contains(hit)),
              stage: document.querySelector(".inputFooter_gGYT1w")?.getAttribute("data-fit-stage"),
            };
          });
        expect(await box()).toMatchObject({ last: true, afterModelRow: false, hit: true });

        // A long model name, as far as the fit ladder can tell, pushes the footer into stage 2, where
        // the old look's React appends the model pill's own row after whatever is last in the box.
        await page.addStyleTag({
          content: ".inputFooter_gGYT1w .modelPill_gGYT1w{min-width:240px}",
        });
        await page.setViewportSize({ width: 400, height: 800 });
        await page.waitForSelector('.inputFooter_gGYT1w[data-fit-stage="2"]');
        await page.waitForFunction(() => {
          const zone = document.querySelector('[data-rigline-zone="rigRow"]');
          return zone?.parentElement?.lastElementChild === zone;
        });
        expect(await box()).toEqual({ last: true, afterModelRow: OLD_LOOK, hit: true, stage: "2" });

        // Settled, not merely passing through: the fit holds while nothing changes.
        expect(await footerChanges(page)).toBe(0);

        await page.evaluate(() => (window as unknown as { __unbind: () => void }).__unbind());
        await page.waitForSelector('[data-rigline-zone="rigRow"]', { state: "detached" });
        const d = await booted.diagnostics();
        expect(d.mounts.abandoned).toEqual([]);
        expect(d.errors).toEqual([]);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 30000);

    it("keeps the placement check quiet across fit stages, and settles with a badge before the spacer", async () => {
      const rowed: FixturePlugin = {
        name: "rowed",
        manifest: {
          elements: {
            badge: { title: "Badge", placements: [SPACER], default: SPACER },
            note: { title: "Note", placements: ["rigRow"], default: "rigRow" },
          },
        },
        source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) {
  ctx.element("badge", () => jsx("span", { children: "badge" }));
  ctx.element("note", () => jsx("span", { children: "note" }));
} };`,
      };
      const booted = await boot({ plugins: [rowed] });
      const { page } = booted;
      try {
        await page.setViewportSize({ width: 720, height: 800 });
        await page.waitForSelector('[data-rigline-zone="rigRow"]');
        await page.addStyleTag({
          content: ".inputFooter_gGYT1w .modelPill_gGYT1w{min-width:240px}",
        });
        // Every frame, because a once-a-second poll lands between a move and its correction only
        // sometimes, and the property is that it never reports one as a failure.
        await page.evaluate(() => {
          const w = window as unknown as {
            __lines: string[];
            __stages: Set<string>;
            __rigline: { checks: { run(): { results: CheckLine[] }[] } };
          };
          w.__lines = [];
          w.__stages = new Set();
          const poll = (): void => {
            const footer = document.querySelector<HTMLElement>(".inputFooter_gGYT1w");
            w.__stages.add(footer?.dataset.fitStage ?? "");
            for (const group of w.__rigline.checks.run()) {
              for (const r of group.results) {
                if (r.name === "mount: nodes are where the host put them") {
                  w.__lines.push(`${r.verdict}: ${r.detail}`);
                }
              }
            }
            requestAnimationFrame(poll);
          };
          requestAnimationFrame(poll);
        });
        for (let i = 0; i < 5; i++) {
          for (const width of [520, 460, 440, 520, 560]) {
            await page.setViewportSize({ width, height: 800 });
            await page.waitForTimeout(30);
          }
        }
        const { lines, stages } = await page.evaluate(() => {
          const w = window as unknown as { __lines: string[]; __stages: Set<string> };
          return { lines: w.__lines, stages: [...w.__stages] };
        });
        // The trigger, seen: the old look moves the pill between containers and the host puts the
        // footer's nodes back after it; the new look keeps the pill where it is and changes stage.
        if (OLD_LOOK) expect(lines.some((l) => l.includes("being put back"))).toBe(true);
        else expect(stages.length).toBeGreaterThan(1);
        expect(lines.filter((l) => l.startsWith("fail"))).toEqual([]);

        // Then held at stage 2: the fit stops moving, with the badge still before the spacer (D54).
        await page.setViewportSize({ width: 400, height: 800 });
        await page.waitForSelector('.inputFooter_gGYT1w[data-fit-stage="2"]');
        expect(await footerChanges(page)).toBe(0);
        const beforeSpacer = await page.evaluate(() => {
          const footer = document.querySelector(".inputFooter_gGYT1w");
          const spacer = footer?.querySelector(":scope > .spacer_gGYT1w");
          const badge = [...(footer?.children ?? [])].find((c) => c.textContent === "badge");
          return (
            badge !== undefined &&
            spacer != null &&
            (badge.compareDocumentPosition(spacer) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
          );
        });
        expect(beforeSpacer).toBe(true);
      } finally {
        await booted.close();
      }
    }, 30000);

    /**
     * An element's button with no type in the footer would otherwise be the composer's default button,
     * which Enter in any field of the form clicks, so each element renders in a form of its own.
     */
    it("keeps a button with no type, and Enter in a field, from sending the prompt or clicking another element", async () => {
      const formy: FixturePlugin = {
        name: "formy",
        manifest: {
          elements: {
            "footer-button": { title: "Footer button", placements: [SPACER], default: SPACER },
            "row-button": { title: "Row button", placements: ["rigRow"], default: "rigRow" },
            field: { title: "Field", placements: ["rigRow"], default: "rigRow" },
          },
        },
        source: `import { jsx } from "react/jsx-runtime";
window.__clicks = {};
const button = (id) => () => jsx("button", {
  id, children: id, onClick: () => { window.__clicks[id] = (window.__clicks[id] ?? 0) + 1; },
});
export default { setup(ctx) {
  ctx.element("footer-button", button("harness-footer-button"));
  ctx.element("row-button", button("harness-row-button"));
  ctx.element("field", () => jsx("input", { id: "harness-row-input" }));
} };`,
      };
      const booted = await boot({ plugins: [formy] });
      const { page } = booted;
      const prompts = async (): Promise<number> =>
        (await booted.sent()).filter((m) => m.type === "io_message").length;
      try {
        await page.waitForSelector("#harness-row-input");
        await page.click('[aria-label="Message input"]');
        await page.keyboard.type("typed prompt");
        const before = await prompts();

        await page.click("#harness-footer-button");
        await page.click("#harness-row-button");
        await page.click("#harness-row-input");
        await page.keyboard.press("Enter");
        await page.waitForTimeout(300);
        expect(
          await page.evaluate(() => (window as unknown as { __clicks: unknown }).__clicks),
        ).toEqual({ "harness-footer-button": 1, "harness-row-button": 1 });
        expect(await prompts()).toBe(before);

        // The guard is about what Rigline placed: the composer's own Enter still sends.
        await page.click('[aria-label="Message input"]');
        await page.keyboard.press("Enter");
        await page.waitForFunction(
          (n) =>
            (
              (window as unknown as { __harness: { sent: { type: string }[] } }).__harness.sent ??
              []
            ).filter((m) => m.type === "io_message").length > n,
          before,
        );
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 30000);

    it("places nothing with nowhere to go, says why, and leaves the rest of the plugin working", async () => {
      const partial: FixturePlugin = {
        name: "partial",
        manifest: {
          uses: { menu: true },
          elements: {
            off: { title: "Off", placements: ["rigRow"], default: null },
            gone: { title: "Gone", placements: [SPACER], default: SPACER },
            lonely: { title: "Lonely", placements: ["rigRow"], default: "rigRow" },
          },
        },
        source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) {
  ctx.element("off", () => jsx("span", { className: "harness-off", children: "off" }));
  ctx.element("gone", () => jsx("span", { className: "harness-gone", children: "gone" }));
  ctx.menu(() => jsx("span", { className: "harness-partial-entry", children: "still here" }));
} };`,
      };
      const booted = await boot({
        plugins: [partial],
        remove: { anchors: ["footerSpacer"] },
        layout: RIGLINE_OFF,
      });
      const { page } = booted;
      try {
        await page.waitForSelector(".rigline-pill");
        await page.click(".rigline-pill");
        await page.waitForSelector(".harness-partial-entry");
        expect(
          await page.$$("[data-rigline-slot], [data-rigline-element], [data-rigline-zone]"),
        ).toHaveLength(0);
        expect(await page.$$(".harness-off, .harness-gone")).toHaveLength(0);

        const line = await coreCheck(page, "elements are placed");
        expect(line?.verdict).toBe("fail");
        expect(line?.detail).toContain("partial/gone");
        expect(line?.detail).toContain("partial/lonely: declared, and setup never bound it");
        expect(line?.detail).not.toContain("partial/off");

        const d = await booted.diagnostics();
        const status = d.plugins.find((p) => p.name === "partial");
        expect(status?.status).toBe("loaded");
        expect(status?.missingOptional).toContainEqual(
          expect.stringContaining('element "gone" cannot go before footerSpacer'),
        );
      } finally {
        await booted.close();
      }
    }, 20000);

    it("disables only the plugin whose element throws, binds an undeclared id, or throws on click", async () => {
      const element = (name: string, setup: string): FixturePlugin => ({
        name,
        manifest: {
          elements: { item: { title: "Item", placements: ["rigRow"], default: "rigRow" } },
        },
        source: `import { jsx } from "react/jsx-runtime";
import { Pill } from "@rigline/plugin-api/ui";
export default { setup(ctx) { ${setup} } };`,
      });
      const booted = await boot({
        plugins: [
          element(
            "thrower",
            'ctx.element("item", () => { throw new Error("no element for you"); });',
          ),
          element("stranger", 'ctx.element("nope", () => null);'),
          element(
            "clicky",
            'ctx.element("item", () => jsx(Pill, { onClick: () => { throw new Error("click boom"); }, children: "click me" }));',
          ),
          element(
            "steady",
            'ctx.element("item", () => jsx("span", { className: "harness-steady", children: "ok" }));',
          ),
        ],
      });
      const { page } = booted;
      try {
        await page.waitForSelector('[data-rigline-zone="rigRow"] .harness-steady');
        await page.click("text=click me");
        await page.waitForSelector("text=click me", { state: "detached" });

        const d = await booted.diagnostics();
        const reason = (name: string) => d.plugins.find((p) => p.name === name)?.reason ?? "";
        expect(reason("thrower")).toContain('its element "item" threw: no element for you');
        expect(reason("stranger")).toContain(
          `element("nope") needs "nope" under elements in this plugin's rigline.json`,
        );
        expect(reason("clicky")).toContain("its pill's click handler threw: click boom");
        expect(d.plugins.find((p) => p.name === "steady")?.status).toBe("loaded");
        expect(await page.isVisible(".harness-steady")).toBe(true);
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("puts elements where the layout says, listed ones first in its order, the rest after", async () => {
      // Two plugins, so "listed first" is shown to beat registry order and not merely follow it.
      const item = (name: string) =>
        `ctx.element("${name}", () => jsx("span", { className: "harness-item", children: "${name}" }));`;
      const early: FixturePlugin = {
        name: "early",
        manifest: {
          elements: {
            e: { title: "E", placements: ["rigRow"], default: "rigRow" },
            f: { title: "F", placements: [SPACER], default: SPACER },
          },
        },
        source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) { ${item("e")} ${item("f")} } };`,
      };
      const laid: FixturePlugin = {
        name: "laid",
        manifest: {
          elements: {
            a: { title: "A", placements: [SPACER, "rigRow"], default: SPACER },
            b: { title: "B", placements: ["rigRow"], default: "rigRow" },
            c: { title: "C", placements: ["rigRow"], default: null },
            d: { title: "D", placements: [SPACER], default: SPACER },
            g: { title: "G", placements: [SPACER], default: SPACER },
          },
        },
        source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) { ${["a", "b", "c", "d", "g"].map(item).join(" ")} } };`,
      };
      const booted = await boot({
        plugins: [early, laid],
        layout: {
          rigRow: ["laid/c", "laid/a"],
          "before footerSpacer": ["laid/g"],
          off: ["laid/d", "rigline/editor"],
        },
      });
      const { page } = booted;
      try {
        await page.waitForSelector('[data-rigline-zone="rigRow"] .harness-item');
        await page.waitForSelector('[data-rigline-slot="laid/g"] .harness-item');
        const seen = await page.evaluate(() => {
          const zone = document.querySelector('[data-rigline-zone="rigRow"]');
          const slot = document.querySelector('[data-rigline-slot="laid/g"]');
          return {
            row: [...(zone?.querySelectorAll(".harness-item") ?? [])].map((e) => e.textContent),
            footer: [slot, slot?.nextElementSibling, slot?.nextElementSibling?.nextElementSibling]
              .map((e) =>
                e?.classList.contains("spacer_gGYT1w")
                  ? "spacer"
                  : e?.getAttribute("data-rigline-slot"),
              )
              .join(" "),
            d: document.querySelector('[data-rigline-slot="laid/d"]') !== null,
          };
        });
        expect(seen).toEqual({
          row: ["c", "a", "e", "b"],
          footer: "laid/g early/f spacer",
          d: false,
        });
        expect(await coreCheck(page, "elements are placed")).toMatchObject({
          verdict: "pass",
          detail: "6 placed, 1 off",
        });
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);
  },
);
