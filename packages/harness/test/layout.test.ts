/**
 * The Layout submenu against the real bundle (D93): moves re-place live, Save is a link carrying the
 * copy, the guard cancels a click VS Code would never see, no token means a Save that is off and
 * says why, and Reload picks up a layout saved elsewhere. `registry.js` is rewritten mid-run where a test stands
 * in for the engine, since the panel learns what the file holds only by reading it again. Then
 * editing in place over the same copy (D95).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type BakedPreset,
  type Layout,
  type SaveRecord,
  SHIPPED_LAYOUT,
} from "@rigline/plugin-api/internal";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { FixturePlugin } from "../src/payload.ts";
import {
  harnessSkipReason,
  RIGLINE_OFF,
  register,
  runLook,
  tipOf,
  HARNESS_VERSION as VERSION,
} from "../src/suite.ts";

const SPACER = { anchor: "footerSpacer", at: "before" } as const;
const AFTER_SPACER = { anchor: "footerSpacer", at: "after" } as const;
/** At stage 2 the old look moves the model pill into a row of its own, and the new look squeezes. */
const OLD_LOOK = runLook() === "old";
const TOKEN = "ABCDEFGHIJKLMNOPQRSTUV";
const COMPANION: SaveRecord = { token: TOKEN, scheme: "vscode" };

const deck: FixturePlugin = {
  name: "deck",
  manifest: {
    elements: {
      one: { title: "One", placements: [SPACER, "rigRow"], default: SPACER },
      two: { title: "Two", placements: [SPACER, "rigRow"], default: SPACER },
      three: { title: "Three", placements: ["rigRow"], default: null },
    },
  },
  source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) {
  ctx.element("one", () => jsx("span", { className: "deck-one", children: "1" }));
  ctx.element("two", () => jsx("span", { className: "deck-two", children: "2" }));
  ctx.element("three", () => jsx("span", { className: "deck-three", children: "3" }));
} };`,
};

/** An element with nothing to say, as worktree's pills are outside a worktree. */
const blank: FixturePlugin = {
  name: "blank",
  manifest: {
    elements: { none: { title: "Nothing yet", placements: ["rigRow"], default: "rigRow" } },
  },
  source: `export default { setup(ctx) { ctx.element("none", () => null); } };`,
};

/** Stands in for the engine: what a re-inject would leave in `registry.js`. */
function saveToRegistry(payloadDir: string, layout: Layout): void {
  const path = join(payloadDir, "registry.js");
  const source = readFileSync(path, "utf8").replace(
    /^export const layout = .*;$/m,
    `export const layout = ${JSON.stringify(layout)};`,
  );
  writeFileSync(path, source);
}

async function openLayout(page: Page): Promise<void> {
  await page.waitForSelector(".rigline-pill");
  await page.click(".rigline-pill");
  await page.getByRole("menuitem", { name: /^Layout/ }).click();
}

async function enterEditing(page: Page): Promise<void> {
  await openLayout(page);
  await page.getByRole("menuitemcheckbox", { name: /^Edit in place/ }).click();
  await page.waitForSelector(".rigline-edit-handle");
}

/** The `data-rigline-item` of what has focus: a handle or a chip names its element. */
function focusedItem(page: Page): Promise<string | null | undefined> {
  return page.evaluate(() => document.activeElement?.getAttribute("data-rigline-item"));
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * What `selector` covers, read once the handles and zones have stood still for a few frames: a
 * handle follows its element a frame late, so a box read straight after a drop can be one a press
 * then misses.
 */
async function box(page: Page, selector: string): Promise<Box> {
  await page.locator(selector).waitFor();
  const still = await page.evaluate(async (selector) => {
    const read = () =>
      JSON.stringify(
        [...document.querySelectorAll(`${selector}, [data-rigline-item], [data-rigline-zone]`)].map(
          (e) => {
            const r = e.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height];
          },
        ),
      );
    let last = read();
    let same = 0;
    for (let frame = 0; frame < 120 && same < 3; frame++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const now = read();
      same = now === last ? same + 1 : 0;
      last = now;
    }
    return same >= 3;
  }, selector);
  if (!still) throw new Error(`the layout around ${selector} never stood still`);
  const found = await page.locator(selector).boundingBox();
  if (!found) throw new Error(`nothing is at ${selector}`);
  return found;
}

/** The middle of what `selector` finds. */
async function middle(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const { x, y, width, height } = await box(page, selector);
  return { x: x + width / 2, y: y + height / 2 };
}

/** Presses on what `selector` finds and moves to `to`, still holding the button. */
async function pickUp(page: Page, selector: string, to: { x: number; y: number }): Promise<void> {
  const from = await middle(page, selector);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
}

function targets(page: Page): Promise<(string | null)[]> {
  return page
    .locator(".rigline-edit-target")
    .evaluateAll((all) => all.map((t) => t.getAttribute("data-rigline-place")).sort());
}

async function choose(page: Page, element: string, move: string): Promise<void> {
  await page.getByRole("menuitem", { name: new RegExp(`^${element}`) }).click();
  await page.getByRole("menuitem", { name: move }).click();
}

/** Escape closes one level of the menu at a time. */
async function closeMenu(page: Page): Promise<void> {
  for (let level = 0; level < 3 && (await page.locator(".rigline-menu").count()) > 0; level++) {
    await page.keyboard.press("Escape");
  }
  await page.locator(".rigline-menu").first().waitFor({ state: "detached" });
}

/** The layout a Save from the edit bar would write. */
async function saving(page: Page): Promise<Layout> {
  const href =
    (await page
      .locator('.rigline-edit-bar a[href^="vscode://rigline.rigline/layout?p="]')
      .getAttribute("href")) ?? "";
  const p = new URL(href).searchParams.get("p") ?? "";
  return JSON.parse(Buffer.from(p, "base64url").toString("utf8")).to;
}

const skip = await harnessSkipReason(VERSION);

describe.skipIf(skip !== null)(`the Layout submenu${skip ? ` (${skip})` : ""}`, () => {
  const boot = register(VERSION);

  it("moves an element live, and saves through a link that carries the copy", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION, layout: RIGLINE_OFF });
    const { page } = booted;
    try {
      await openLayout(page);
      const pillTop = () =>
        page.evaluate(() => document.querySelector(".rigline-pill")?.getBoundingClientRect().top);
      const opened = await pillTop();
      await choose(page, "Three", "Move to Rigline row");
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-three');
      // The new row grows the composer and lifts the pill; the open menu follows it off the pill.
      expect(await pillTop()).toBeLessThan(opened ?? 0);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const pill = document.querySelector(".rigline-pill")?.getBoundingClientRect();
            const menu = document.querySelector(".rigline-menu")?.getBoundingClientRect();
            return !!pill && !!menu && menu.bottom <= pill.top;
          }),
        )
        .toBe(true);

      const link = page.locator('a.rigline-menu-item[href^="vscode://rigline.rigline/layout?p="]');
      const href = (await link.getAttribute("href")) ?? "";
      const payload = JSON.parse(
        Buffer.from(new URL(href).searchParams.get("p") ?? "", "base64url").toString("utf8"),
      );
      expect(payload).toEqual({
        v: 1,
        token: TOKEN,
        from: RIGLINE_OFF,
        to: { ...RIGLINE_OFF, rigRow: ["deck/three"] },
      });

      // A scripted click is one VS Code never routes: without the guard it would navigate the
      // panel away. It still starts the confirmation, which the rewritten registry then settles.
      const outcome = await page.evaluate(() => {
        let prevented: boolean | null = null;
        addEventListener("click", (e) => (prevented = e.defaultPrevented), { once: true });
        (document.querySelector('a[href^="vscode:"]') as HTMLAnchorElement).click();
        return { prevented, href: location.href };
      });
      expect(outcome.prevented).toBe(true);
      expect(outcome.href).toBe(page.url());
      await page.getByText("Saving through the Rigline companion").waitFor();
      saveToRegistry(booted.payloadDir, { ...RIGLINE_OFF, rigRow: ["deck/three"] });
      await page.getByText("Saved.").waitFor({ timeout: 5000 });
      await expect(link.count()).resolves.toBe(0);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("reorders the footer live without moving its fit stage", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION });
    const { page } = booted;
    try {
      await openLayout(page);
      const order = () =>
        page.evaluate(() => {
          const one = document.querySelector('[data-rigline-slot="deck/one"]');
          const two = document.querySelector('[data-rigline-slot="deck/two"]');
          if (!one || !two) return null;
          return one.compareDocumentPosition(two) & Node.DOCUMENT_POSITION_FOLLOWING ? "12" : "21";
        });
      expect(await order()).toBe("12");
      await page.evaluate(() => {
        const footer = document.querySelector(".inputFooter_gGYT1w") as Element;
        const w = window as unknown as { __stages: number };
        w.__stages = 0;
        new MutationObserver((records) => {
          w.__stages += records.length;
        }).observe(footer, { attributes: true, attributeFilter: ["data-fit-stage"] });
      });
      await choose(page, "One", "Move after Two");
      await expect.poll(order).toBe("21");
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => (window as unknown as { __stages: number }).__stages)).toBe(
        0,
      );
    } finally {
      await booted.close();
    }
  }, 30000);

  // Nothing about a companion is baked any more: Save is a link wherever there is a token (D143).
  it("turns Save off, saying why, where there is no token", async () => {
    const booted = await boot({ plugins: [deck], save: { ...COMPANION, token: null } });
    const { page } = booted;
    try {
      await openLayout(page);
      await choose(page, "Three", "Move to Rigline row");
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-three');
      expect(await page.locator('a[href^="vscode:"]').count()).toBe(0);
      const save = page.getByRole("menuitem", { name: /^Save/ });
      expect(await save.isDisabled()).toBe(true);
      expect(await tipOf(save)).toMatch(/no token for this machine/);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("shows a layout saved elsewhere when it looks, and behind unsaved changes says one is saved", async () => {
    const booted = await boot({ plugins: [deck] });
    const { page } = booted;
    try {
      await page.waitForSelector(".deck-one");
      saveToRegistry(booted.payloadDir, { off: ["deck/one"] });
      await openLayout(page);
      await page.waitForSelector(".deck-one", { state: "detached" });

      await choose(page, "Two", "Switch off");
      await page.waitForSelector(".deck-two", { state: "detached" });
      await closeMenu(page);
      saveToRegistry(booted.payloadDir, { off: ["deck/one"], rigRow: ["deck/three"] });
      await page.click(".rigline-pill");
      await page
        .getByRole("menuitem", { name: /^Layout.*unsaved changes, and a newer layout is saved/ })
        .waitFor();
      expect(await page.locator(".deck-three").count()).toBe(0);
      await page.getByRole("menuitem", { name: /^Layout/ }).click();
      await page.getByRole("menuitem", { name: /^Revert changes/ }).click();
      await page.waitForSelector(".deck-two");
      await page.waitForSelector(".deck-three");
    } finally {
      await booted.close();
    }
  }, 30000);
});

describe.skipIf(skip !== null)(`editing in place${skip ? ` (${skip})` : ""}`, () => {
  const boot = register(VERSION);

  it("covers each element with a handle, holds rigRow open, and trays the rest", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION, layout: RIGLINE_OFF });
    const { page } = booted;
    try {
      await enterEditing(page);
      await page.locator(".rigline-edit-handle").nth(1).waitFor();
      const covered = await page.evaluate(() =>
        ["one", "two"].map((id) => {
          const element = document.querySelector(`.deck-${id}`)?.getBoundingClientRect();
          const handle = document
            .querySelector(`[data-rigline-item="deck/${id}"]`)
            ?.getBoundingClientRect();
          if (!element || !handle) return false;
          return (
            handle.left <= element.left &&
            handle.right >= element.right &&
            handle.top <= element.top &&
            handle.bottom >= element.bottom
          );
        }),
      );
      expect(covered).toEqual([true, true]);
      const zone = await page.locator('[data-rigline-zone="rigRow"]').boundingBox();
      expect(zone?.height ?? 0).toBeGreaterThan(0);
      const three = page.locator('.rigline-edit-chip[data-rigline-item="deck/three"]');
      await expect(three.locator(".rigline-edit-why").textContent()).resolves.toBe("off");
      // Entered with the pointer, focus still lands on the first handle for the keyboard to take up.
      expect(await focusedItem(page)).toBe("deck/one");

      await page.locator(".rigline-edit-bar").getByRole("button", { name: "Done" }).click();
      await page.waitForSelector(".rigline-edit-handle", { state: "detached" });
      await page.waitForSelector('[data-rigline-zone="rigRow"]', { state: "detached" });
      expect(
        await page.evaluate(
          () => document.activeElement === document.querySelector(".rigline-pill button"),
        ),
      ).toBe(true);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("stands an element's title in at its place while it draws nothing", async () => {
    const booted = await boot({ plugins: [deck, blank], save: COMPANION, layout: RIGLINE_OFF });
    const { page } = booted;
    const standin = (name: string) =>
      page.locator(`[data-rigline-element="${name}"] > .rigline-standin`);
    try {
      await page.waitForSelector(".deck-one");
      expect(await page.locator(".rigline-standin").count()).toBe(0);
      expect(await page.locator('[data-rigline-zone="rigRow"]').isVisible()).toBe(false);

      await enterEditing(page);
      await expect(standin("blank/none").textContent()).resolves.toBe("Nothing yet");
      expect(await standin("blank/none").isVisible()).toBe(true);
      expect(await standin("deck/one").isVisible()).toBe(false);
      await page.locator('.rigline-edit-handle[data-rigline-item="blank/none"]').waitFor();
      expect(await page.locator('.rigline-edit-chip[data-rigline-item="blank/none"]').count()).toBe(
        0,
      );
      const covered = await page.evaluate(() => {
        const box = document
          .querySelector('[data-rigline-element="blank/none"] > .rigline-standin')
          ?.getBoundingClientRect();
        const handle = document
          .querySelector('[data-rigline-item="blank/none"]')
          ?.getBoundingClientRect();
        if (!box || !handle) return false;
        return (
          handle.left <= box.left &&
          handle.right >= box.right &&
          handle.top <= box.top &&
          handle.bottom >= box.bottom
        );
      });
      expect(covered).toBe(true);

      await page.locator(".rigline-edit-bar").getByRole("button", { name: "Done" }).click();
      await page.waitForSelector(".rigline-standin", { state: "detached" });
      await page.waitForSelector('[data-rigline-zone="rigRow"]', { state: "hidden" });
    } finally {
      await booted.close();
    }
  }, 30000);

  it("opens an element's moves from its handle, and never reaches the element", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION });
    const { page } = booted;
    try {
      await enterEditing(page);
      await page.evaluate(() => {
        const w = window as unknown as { __clicks: number };
        w.__clicks = 0;
        document.querySelector(".deck-one")?.addEventListener("click", () => w.__clicks++);
      });
      await page.locator('[data-rigline-item="deck/one"]').click();
      expect(await page.evaluate(() => (window as unknown as { __clicks: number }).__clicks)).toBe(
        0,
      );
      await page.getByText("One — Footer").waitFor();
      await page.getByRole("menuitem", { name: "Move to Rigline row" }).click();
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-one');
      await page.getByText("One — Rigline row").waitFor();
      // Off takes the handle away, so the pop-over closes onto the element's chip.
      await page.getByRole("menuitem", { name: "Switch off" }).click();
      await page.waitForSelector(".rigline-menu", { state: "detached" });
      expect(await focusedItem(page)).toBe("deck/one");
      expect(await page.evaluate(() => document.activeElement?.className)).toBe(
        "rigline-edit-chip",
      );

      const href =
        (await page
          .locator('.rigline-edit-bar a[href^="vscode://rigline.rigline/layout?p="]')
          .getAttribute("href")) ?? "";
      const payload = JSON.parse(
        Buffer.from(new URL(href).searchParams.get("p") ?? "", "base64url").toString("utf8"),
      );
      expect(payload.to).toEqual({ off: ["deck/one"] });

      await page.locator(".rigline-edit-bar").getByRole("button", { name: "Done" }).click();
      await page.click(".rigline-pill");
      await page.getByRole("menuitem", { name: /^Layout.*unsaved changes/ }).waitFor();
    } finally {
      await booted.close();
    }
  }, 30000);

  it("edits from the keyboard through the same moves", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION });
    const { page } = booted;
    try {
      await enterEditing(page);
      const activeText = () => page.evaluate(() => document.activeElement?.textContent ?? "");
      const order = () =>
        page.evaluate(() => {
          const one = document.querySelector('[data-rigline-slot="deck/one"]');
          const two = document.querySelector('[data-rigline-slot="deck/two"]');
          if (!one || !two) return null;
          return one.compareDocumentPosition(two) & Node.DOCUMENT_POSITION_FOLLOWING ? "12" : "21";
        });
      await expect.poll(() => focusedItem(page)).toBe("deck/one");
      await page.keyboard.press("ArrowRight");
      expect(await focusedItem(page)).toBe("deck/two");
      await page.keyboard.press("Enter");
      await expect.poll(activeText).toBe("Move before One");
      await page.keyboard.press("Enter");
      await expect.poll(order).toBe("21");
      // The move took its own item away; the arrows still find the moves that are left.
      await page.keyboard.press("ArrowDown");
      expect(await activeText()).toBe("Move after One");
      await page.keyboard.press("Escape");
      expect(await focusedItem(page)).toBe("deck/two");
      await page.keyboard.press("Escape");
      await page.waitForSelector(".rigline-edit-handle", { state: "detached" });
      expect(
        await page.evaluate(
          () => document.activeElement === document.querySelector(".rigline-pill button"),
        ),
      ).toBe(true);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("drags an element into rigRow, re-placing it on the drop and not before", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION });
    const { page } = booted;
    try {
      await enterEditing(page);
      const zone = await middle(page, '[data-rigline-zone="rigRow"]');
      await pickUp(page, '[data-rigline-item="deck/one"]', zone);
      await page.locator(".rigline-edit-marker").waitFor();
      expect(await targets(page)).toEqual([
        "before footerSpacer",
        "rigRow",
        "rigRow 2",
        "rigRow 2 right",
        "rigRow right",
      ]);
      expect(await page.locator('[data-rigline-slot="deck/one"] .deck-one').count()).toBe(1);
      await page.mouse.up();
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-one');
      await page.waitForSelector(".rigline-edit-target", { state: "detached" });
      // The click that ends a drag opens nothing.
      expect(await page.locator(".rigline-menu").count()).toBe(0);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("reorders the footer by drag without moving its fit stage", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION });
    const { page } = booted;
    try {
      await enterEditing(page);
      const order = () =>
        page.evaluate(() => {
          const one = document.querySelector('[data-rigline-slot="deck/one"]');
          const two = document.querySelector('[data-rigline-slot="deck/two"]');
          if (!one || !two) return null;
          return one.compareDocumentPosition(two) & Node.DOCUMENT_POSITION_FOLLOWING ? "12" : "21";
        });
      await page.evaluate(() => {
        const footer = document.querySelector(".inputFooter_gGYT1w") as Element;
        const w = window as unknown as { __stages: number };
        w.__stages = 0;
        new MutationObserver((records) => {
          w.__stages += records.length;
        }).observe(footer, { attributes: true, attributeFilter: ["data-fit-stage"] });
      });
      const two = await box(page, '[data-rigline-item="deck/two"]');
      await pickUp(page, '[data-rigline-item="deck/one"]', {
        x: two.x + two.width - 2,
        y: two.y + two.height / 2,
      });
      await page.mouse.up();
      await expect.poll(order).toBe("21");
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => (window as unknown as { __stages: number }).__stages)).toBe(
        0,
      );
    } finally {
      await booted.close();
    }
  }, 30000);

  it("drops after the footer spacer, ahead of the RIG pill, and marks it there", async () => {
    const tail: FixturePlugin = {
      name: "tail",
      manifest: {
        elements: {
          end: { title: "End", placements: ["rigRow", AFTER_SPACER], default: "rigRow" },
        },
      },
      source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) { ctx.element("end", () => jsx("span", { children: "end" })); } };`,
    };
    const booted = await boot({ plugins: [tail], save: COMPANION, layout: RIGLINE_OFF });
    const { page } = booted;
    try {
      await enterEditing(page);
      const pill = await box(page, ".rigline-pill");
      // The spacer has no height, which Playwright reads as not visible.
      const spacerRight = await page.evaluate(
        () => document.querySelector(".spacer_gGYT1w")?.getBoundingClientRect().right ?? 0,
      );
      await pickUp(page, '[data-rigline-item="tail/end"]', {
        x: spacerRight + 4,
        y: pill.y + pill.height / 2,
      });
      const marker = await box(page, ".rigline-edit-marker");
      expect(marker.x).toBeLessThanOrEqual(pill.x);
      expect(marker.height).toBeGreaterThan(pill.height / 2);
      await page.mouse.up();
      await page.waitForSelector('.inputFooter_gGYT1w [data-rigline-slot="tail/end"]');
      expect(
        await page.evaluate(() => {
          const slot = document.querySelector('[data-rigline-slot="tail/end"]');
          return [
            slot?.previousElementSibling?.classList.contains("spacer_gGYT1w"),
            slot?.nextElementSibling?.querySelector(".rigline-pill") !== null,
          ];
        }),
      ).toEqual([true, true]);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("switches off by a drop on the bar, and on again from the tray", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION });
    const { page } = booted;
    try {
      await enterEditing(page);
      const bar = await box(page, ".rigline-edit-bar");
      await pickUp(page, '[data-rigline-item="deck/two"]', { x: bar.x + 8, y: bar.y + 8 });
      await page.locator(".rigline-edit-bar-over").waitFor();
      await page.mouse.up();
      await page.waitForSelector(".deck-two", { state: "detached" });
      await page.locator('.rigline-edit-chip[data-rigline-item="deck/two"]').waitFor();

      // Three offers rigRow alone, and is off already, so the rows are its only targets.
      const zone = await middle(page, '[data-rigline-zone="rigRow"]');
      await pickUp(page, '.rigline-edit-chip[data-rigline-item="deck/three"]', zone);
      await page.locator(".rigline-edit-marker").waitFor();
      expect(await targets(page)).toEqual(["rigRow", "rigRow 2", "rigRow 2 right", "rigRow right"]);
      expect(await page.locator(".rigline-edit-bar-target").count()).toBe(0);
      await page.mouse.up();
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-three');
    } finally {
      await booted.close();
    }
  }, 30000);

  it("changes nothing when Escape ends a drag", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION, layout: RIGLINE_OFF });
    const { page } = booted;
    try {
      await enterEditing(page);
      await pickUp(
        page,
        '[data-rigline-item="deck/one"]',
        await middle(page, '[data-rigline-zone="rigRow"]'),
      );
      await page.locator(".rigline-edit-marker").waitFor();
      await page.keyboard.press("Escape");
      await page.waitForSelector(".rigline-edit-target", { state: "detached" });
      await page.mouse.up();
      await page.waitForTimeout(100);
      expect(await page.locator('[data-rigline-slot="deck/one"] .deck-one').count()).toBe(1);
      expect(await page.locator(".rigline-edit-handle").count()).toBe(2);
      expect(await page.locator(".rigline-menu").count()).toBe(0);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("shows a layout saved elsewhere on entering, then resets and saves from the bar, saying Saved. only as it leaves", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION, layout: RIGLINE_OFF });
    const { page } = booted;
    const bar = page.locator(".rigline-edit-bar");
    try {
      await page.waitForSelector(".deck-one");
      saveToRegistry(booted.payloadDir, { off: ["rigline/edit", "rigline/reload", "deck/one"] });
      await enterEditing(page);
      // Nothing was unsaved, so the layout entering the mode read is the one it shows.
      await page.waitForSelector(".deck-one", { state: "detached" });
      expect(await bar.getByText("a newer layout is saved").count()).toBe(0);
      expect(await page.locator(".rigline-edit-handle").count()).toBeGreaterThan(0);

      await bar.getByRole("button", { name: "Reset to defaults" }).click();
      await page.waitForSelector(".deck-one");
      await bar.getByRole("button", { name: "Revert changes" }).click();
      await page.waitForSelector(".deck-one", { state: "detached" });

      await bar.getByRole("button", { name: "Reset to defaults" }).click();
      await page.evaluate(() =>
        (
          document.querySelector('.rigline-edit-bar a[href^="vscode:"]') as HTMLAnchorElement
        ).click(),
      );
      // The shipped layout, less the second row, which nothing in this panel shows (D122).
      const { rigRow, "rigRow right": right } = SHIPPED_LAYOUT;
      saveToRegistry(booted.payloadDir, { rigRow, "rigRow right": right });
      await bar.getByText("Saved.").waitFor({ timeout: 5000 });
      await page.waitForSelector(".rigline-edit-bar", { state: "detached" });

      await enterEditing(page);
      await bar.waitFor();
      expect(await bar.getByText("Saved.").count()).toBe(0);
    } finally {
      await booted.close();
    }
  }, 30000);
});

describe.skipIf(skip !== null)(`rows${skip ? ` (${skip})` : ""}`, () => {
  const boot = register(VERSION);

  /** The rows in the composer box, in document order, and whether they are its last children. */
  function rows(page: Page): Promise<{ readonly zones: string[]; readonly last: boolean }> {
    return page.evaluate(() => {
      const box = document.querySelector(".inputContainer_cKsPxg");
      const children = [...(box?.children ?? [])];
      const zones = children.filter((c) => c.hasAttribute("data-rigline-zone"));
      return {
        zones: zones.map((z) => z.getAttribute("data-rigline-zone") ?? ""),
        last: zones.every((z, i) => children[children.length - zones.length + i] === z),
      };
    });
  }

  it("keeps the rows last in the composer box, in order, through fit stage 2", async () => {
    const layout = {
      ...RIGLINE_OFF,
      rigRow: ["deck/three"],
      "rigRow 2": ["deck/one"],
      "rigRow 3": ["deck/two"],
    };
    const booted = await boot({ plugins: [deck], layout });
    const { page } = booted;
    try {
      await page.setViewportSize({ width: 720, height: 800 });
      await page.waitForSelector('[data-rigline-zone="rigRow 3"] .deck-two');
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-three');
      expect(await rows(page)).toEqual({ zones: ["rigRow", "rigRow 2", "rigRow 3"], last: true });

      // The old look's React appends the model pill's row after whatever is last; all three rows go
      // back below it.
      await page.addStyleTag({ content: ".inputFooter_gGYT1w .modelPill_gGYT1w{min-width:240px}" });
      await page.setViewportSize({ width: 400, height: 800 });
      await page.waitForSelector('.inputFooter_gGYT1w[data-fit-stage="2"]');
      await expect
        .poll(() => rows(page))
        .toEqual({ zones: ["rigRow", "rigRow 2", "rigRow 3"], last: true });
      expect(
        await page.evaluate(
          () =>
            document
              .querySelector('[data-rigline-zone="rigRow"]')
              ?.previousElementSibling?.classList.contains("modelPillRow_gGYT1w") ?? false,
        ),
      ).toBe(OLD_LOOK);
      await page.waitForTimeout(500);
      expect(await rows(page)).toEqual({ zones: ["rigRow", "rigRow 2", "rigRow 3"], last: true });
      const d = await booted.diagnostics();
      expect(d.mounts.abandoned).toEqual([]);
      expect(d.errors).toEqual([]);
      expect(booted.consoleErrors).toEqual([]);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("makes a row of a drop on the new one, and takes away a row a move empties", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION });
    const { page } = booted;
    try {
      await enterEditing(page);
      const fresh = '[data-rigline-zone="rigRow 2"]';
      await expect(page.locator(fresh).getAttribute("data-rigline-title")).resolves.toBe("New row");
      await pickUp(page, '[data-rigline-item="deck/one"]', await middle(page, fresh));
      await page.locator(".rigline-edit-marker").waitFor();
      await page.mouse.up();
      await page.waitForSelector('[data-rigline-zone="rigRow 2"] .deck-one');
      await page.waitForSelector('[data-rigline-zone="rigRow 3"][data-rigline-title="New row"]');
      expect(await saving(page)).toEqual({ "rigRow 2": ["deck/one"] });

      // The same from the keyboard's route: an element's moves offer a new row.
      await page.locator('[data-rigline-item="deck/two"]').click();
      await page.getByRole("menuitem", { name: "Move to a new row" }).click();
      await page.waitForSelector('[data-rigline-zone="rigRow 3"] .deck-two');
      await page.keyboard.press("Escape");

      // Emptying the middle row takes it away, and the last one moves up.
      await page.locator('[data-rigline-item="deck/one"]').click();
      await page.getByRole("menuitem", { name: "Move to Footer" }).click();
      await page.waitForSelector('[data-rigline-zone="rigRow 2"] .deck-two');
      await page.waitForSelector('[data-rigline-zone="rigRow 4"]', { state: "detached" });
      expect(await saving(page)).toEqual({
        "rigRow 2": ["deck/two"],
        "before footerSpacer": ["deck/one"],
      });
    } finally {
      await booted.close();
    }
  }, 30000);

  it("moves a row from its handle, by its moves and by drag", async () => {
    const layout = { ...RIGLINE_OFF, rigRow: ["deck/one"], "rigRow 2": ["deck/two"] };
    const booted = await boot({ plugins: [deck], save: COMPANION, layout });
    const { page } = booted;
    try {
      await enterEditing(page);
      const handle = (place: string) =>
        page.locator(`.rigline-edit-row[data-rigline-item="${place}"]`);
      await handle("rigRow 2").waitFor();
      const inside = await page.evaluate(() => {
        const zone = document
          .querySelector('[data-rigline-zone="rigRow 2"]')
          ?.getBoundingClientRect();
        const grip = document
          .querySelector('.rigline-edit-row[data-rigline-item="rigRow 2"]')
          ?.getBoundingClientRect();
        const two = document.querySelector(".deck-two")?.getBoundingClientRect();
        if (!zone || !grip || !two) return null;
        return {
          inZone: grip.left >= zone.left && grip.right <= zone.right,
          clearOfElement: grip.left >= two.right,
        };
      });
      expect(inside).toEqual({ inZone: true, clearOfElement: true });

      await handle("rigRow 2").click();
      await page.getByRole("menuitem", { name: "Move row up" }).click();
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-two');
      await page.waitForSelector('[data-rigline-zone="rigRow 2"] .deck-one');
      await expect.poll(() => focusedItem(page)).toBe("rigRow");

      const below = await box(page, '[data-rigline-zone="rigRow 2"]');
      await pickUp(page, '.rigline-edit-row[data-rigline-item="rigRow"]', {
        x: below.x + below.width / 2,
        y: below.y + below.height + 4,
      });
      await page.locator(".rigline-edit-marker").waitFor();
      await page.mouse.up();
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-one');
      await page.waitForSelector('[data-rigline-zone="rigRow 2"] .deck-two');
      // Back where it started, so there is nothing to save.
      await expect.poll(() => page.locator('.rigline-edit-bar a[href^="vscode:"]').count()).toBe(0);
      expect(await page.locator(".rigline-menu").count()).toBe(0);
    } finally {
      await booted.close();
    }
  }, 30000);
});

describe.skipIf(skip !== null)(`a row's two sides${skip ? ` (${skip})` : ""}`, () => {
  const boot = register(VERSION);

  /** `.deck-${id}` and the content box of `row`, which is what its sides share. */
  function measure(page: Page, row: string, ids: readonly string[]) {
    return page.evaluate(
      ({ row, ids }) => {
        const zone = document.querySelector(`[data-rigline-zone="${row}"]`) as Element;
        const r = zone.getBoundingClientRect();
        const cs = getComputedStyle(zone);
        const box = {
          left: r.left + parseFloat(cs.paddingLeft),
          right: r.right - parseFloat(cs.paddingRight),
        };
        const at = Object.fromEntries(
          ids.map((id) => [
            id,
            (document.querySelector(`.deck-${id}`) as Element).getBoundingClientRect().toJSON(),
          ]),
        ) as Record<string, DOMRect>;
        return { box, at };
      },
      { row, ids },
    );
  }

  it("puts the right side at the row's right edge, and keeps a row that has only that", async () => {
    const layout = {
      ...RIGLINE_OFF,
      rigRow: ["deck/one"],
      "rigRow right": ["deck/two"],
      "rigRow 2 right": ["deck/three"],
    };
    const booted = await boot({ plugins: [deck], layout });
    const { page } = booted;
    try {
      await page.waitForSelector(
        '[data-rigline-zone="rigRow"] [data-rigline-side="right"] .deck-two',
      );
      await page.waitForSelector(
        '[data-rigline-zone="rigRow 2"] [data-rigline-side="right"] .deck-three',
      );
      const first = await measure(page, "rigRow", ["one", "two"]);
      const { one, two } = first.at as Record<"one" | "two", DOMRect>;
      expect(one.left).toBeCloseTo(first.box.left, 0);
      expect(two.right).toBeCloseTo(first.box.right, 0);
      // Everything the row has to spare is between them.
      expect(two.left - one.right).toBeCloseTo(
        first.box.right - first.box.left - one.width - two.width,
        0,
      );
      expect(two.top + two.height / 2).toBeCloseTo(one.top + one.height / 2, 0);
      const second = await measure(page, "rigRow 2", ["three"]);
      expect(second.at.three?.right).toBeCloseTo(second.box.right, 0);
      const d = await booted.diagnostics();
      expect(d.errors).toEqual([]);
      expect(booted.consoleErrors).toEqual([]);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("wraps the left side first, and drops the right a line only when both no longer fit", async () => {
    const layout = {
      ...RIGLINE_OFF,
      rigRow: ["deck/one", "deck/two"],
      "rigRow right": ["deck/three"],
    };
    const booted = await boot({ plugins: [deck], layout });
    const { page } = booted;
    try {
      await page.waitForSelector('[data-rigline-side="right"] .deck-three');
      const { box } = await measure(page, "rigRow", []);
      const width = (share: number) =>
        page.addStyleTag({
          content: `.deck-one,.deck-two,.deck-three{width:${Math.floor((box.right - box.left) * share)}px}`,
        });

      // Two of them overfill the row, but the widest on the left and the right together fit.
      await width(0.35);
      const tight = (await measure(page, "rigRow", ["one", "two", "three"])).at;
      expect(tight.two?.top).toBeGreaterThan(tight.one?.top ?? 0);
      expect(tight.three?.left).toBeGreaterThan(tight.one?.right ?? 0);
      expect(tight.three?.top).toBeLessThan((tight.two?.top ?? 0) + (tight.two?.height ?? 0));
      expect(tight.three?.right).toBeCloseTo(box.right, 0);

      // Now they do not, so the right side has a line of its own, still at the edge.
      await width(0.55);
      const narrow = (await measure(page, "rigRow", ["one", "two", "three"])).at;
      expect(narrow.three?.top).toBeGreaterThanOrEqual(
        (narrow.two?.top ?? 0) + (narrow.two?.height ?? 0),
      );
      expect(narrow.three?.right).toBeCloseTo(box.right, 0);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("moves to the right from an element's moves, drops on an empty right side, and moves a row whole", async () => {
    const booted = await boot({ plugins: [deck], save: COMPANION });
    const { page } = booted;
    const at = (row: string, side: string, what: string) =>
      page.waitForSelector(`[data-rigline-zone="${row}"] [data-rigline-side="${side}"] ${what}`);
    try {
      await enterEditing(page);
      await page.locator('[data-rigline-item="rigline/edit"]').click();
      await page.getByRole("menuitem", { name: "Move to the right" }).click();
      await at("rigRow", "right", '[data-rigline-element="rigline/edit"]');
      await page.keyboard.press("Escape");

      // Onto the row's left side, which holds nothing now.
      const row = await box(page, '[data-rigline-zone="rigRow"]');
      await pickUp(page, '[data-rigline-item="deck/one"]', {
        x: row.x + 24,
        y: row.y + row.height / 2,
      });
      await page.locator(".rigline-edit-marker").waitFor();
      await page.mouse.up();
      await at("rigRow", "left", ".deck-one");

      // Onto the new row's right side, which makes a row that has only that.
      const fresh = '[data-rigline-zone="rigRow 2"] [data-rigline-side="right"]';
      await pickUp(page, '[data-rigline-item="deck/two"]', await middle(page, fresh));
      await page.locator(".rigline-edit-marker").waitFor();
      await page.mouse.up();
      await at("rigRow 2", "right", ".deck-two");
      expect(await saving(page)).toEqual({
        rigRow: ["deck/one"],
        "rigRow right": ["rigline/edit"],
        "rigRow 2 right": ["deck/two"],
      });

      await page.locator('.rigline-edit-row[data-rigline-item="rigRow 2"]').click();
      await page.getByRole("menuitem", { name: "Move row up" }).click();
      await at("rigRow", "right", ".deck-two");
      await at("rigRow 2", "left", ".deck-one");
      await at("rigRow 2", "right", '[data-rigline-element="rigline/edit"]');
      expect(await saving(page)).toEqual({
        "rigRow right": ["deck/two"],
        "rigRow 2": ["deck/one"],
        "rigRow 2 right": ["rigline/edit"],
      });
    } finally {
      await booted.close();
    }
  }, 30000);
});

describe.skipIf(skip !== null)(`Rigline's own elements${skip ? ` (${skip})` : ""}`, () => {
  const boot = register(VERSION);

  it("put Edit alone in rigRow by default, which reloads on a Ctrl-click", async () => {
    const booted = await boot({ plugins: [deck] });
    const { page } = booted;
    try {
      const own = '[data-rigline-zone="rigRow"] [data-rigline-element^="rigline/"]';
      await page.locator(own).first().waitFor();
      expect(
        await page
          .locator(own)
          .evaluateAll((all) => all.map((e) => e.getAttribute("data-rigline-element"))),
      ).toEqual(["rigline/edit"]);

      const edit = '[data-rigline-element="rigline/edit"] button';
      await page.click(edit);
      await page.waitForSelector(".rigline-edit-handle");
      await page.locator(".rigline-edit-bar").getByRole("button", { name: "Done" }).click();
      await page.waitForSelector(".rigline-edit-handle", { state: "detached" });

      saveToRegistry(booted.payloadDir, { off: ["deck/one"] });
      await page.click(edit, { modifiers: ["ControlOrMeta"] });
      await page.waitForSelector(".deck-one", { state: "detached" });
      expect(await page.locator(".rigline-edit-handle").count()).toBe(0);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("turn yellow when focus comes back to a panel whose saved layout moved behind unsaved changes", async () => {
    const layout = { rigRow: ["rigline/reload"] };
    const booted = await boot({ plugins: [deck], layout, clock: new Date("2026-10-17T09:00:00Z") });
    const { page } = booted;
    try {
      const newer = page.locator(".rigline-own-newer");
      await page.waitForSelector('[data-rigline-element="rigline/reload"]');
      await openLayout(page);
      await choose(page, "Two", "Switch off");
      await page.waitForSelector(".deck-two", { state: "detached" });
      await closeMenu(page);
      saveToRegistry(booted.payloadDir, { ...layout, off: ["deck/one"] });
      expect(await newer.count()).toBe(0);
      // Past the gap the pointer entering for those clicks began (D126).
      await page.clock.fastForward(31_000);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await expect.poll(() => newer.count()).toBe(2);
      await expect(
        page.locator('[data-rigline-element="rigline/edit"] button').getAttribute("title"),
      ).resolves.toMatch(/^Edit in place\nA newer layout is saved\n/);

      // Unsaved, so Reload reverts to it.
      await page.click('[data-rigline-element="rigline/reload"] button');
      await page.waitForSelector(".deck-one", { state: "detached" });
      await page.waitForSelector(".deck-two");
      expect(await newer.count()).toBe(0);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("put Reload where a layout asks, which edits in place on a Ctrl-click", async () => {
    const layout = { rigRow: ["rigline/reload"], off: ["rigline/edit"] };
    const booted = await boot({ plugins: [deck], layout });
    const { page } = booted;
    try {
      const reload = '[data-rigline-element="rigline/reload"] button';
      await page.click(reload, { modifiers: ["ControlOrMeta"] });
      await page.waitForSelector(".rigline-edit-handle");
      await page.locator(".rigline-edit-bar").getByRole("button", { name: "Done" }).click();
      await page.waitForSelector(".rigline-edit-handle", { state: "detached" });

      saveToRegistry(booted.payloadDir, { ...layout, off: ["rigline/edit", "deck/one"] });
      await page.click(reload);
      await page.waitForSelector(".deck-one", { state: "detached" });
      expect(await page.locator(".rigline-edit-handle").count()).toBe(0);
    } finally {
      await booted.close();
    }
  }, 30000);
});

describe.skipIf(skip !== null)(`presets in the panel${skip ? ` (${skip})` : ""}`, () => {
  const boot = register(VERSION);

  const twoRows: BakedPreset = {
    name: "two-rows",
    origin: "shipped",
    description: "Two rows.",
    problem: null,
    layout: { rigRow: ["deck/one"], "rigRow 2": ["deck/three"] },
  };
  const mine: BakedPreset = {
    name: "mine",
    origin: "yours",
    description: "Mine.",
    problem: null,
    layout: { off: ["deck/one", "deck/two"] },
  };

  it("applies one as an unsaved change that Revert drops, against the real bundle", async () => {
    const booted = await boot({ plugins: [deck], presets: [twoRows, mine], save: COMPANION });
    const { page } = booted;
    try {
      await enterEditing(page);
      const bar = page.locator(".rigline-edit-bar");
      // Before: deck/one is in the footer slot, where the fixture's manifest puts it.
      await page.waitForSelector('[data-rigline-slot="deck/one"] .deck-one');

      await bar.getByRole("button", { name: "Presets" }).click();
      await page.getByRole("button", { name: /^two-rows/ }).click();

      // The pills moved, and a second row exists for the one the preset put there.
      await page.waitForSelector('[data-rigline-zone="rigRow"] .deck-one');
      await page.waitForSelector('[data-rigline-zone="rigRow 2"] .deck-three');
      // Save appears, because the copy now differs from the baseline.
      await bar.getByRole("link", { name: "Save" }).waitFor();

      await bar.getByRole("button", { name: "Revert changes" }).click();
      await page.waitForSelector('[data-rigline-slot="deck/one"] .deck-one');
      // deck/three is off by default, so Revert switching it back off is the claim; an empty
      // trailing row stays on screen in edit mode as the next row to drop into.
      await page.waitForSelector(".deck-three", { state: "detached" });
    } finally {
      await booted.close();
    }
  }, 30000);

  it("groups yours above shipped, and says what a preset would forget here", async () => {
    // `gone` is in no fixture, so nothing on this panel answers its entry.
    const borrowed: BakedPreset = {
      name: "borrowed",
      origin: "yours",
      description: "From a stranger.",
      problem: null,
      layout: { rigRow: ["deck/one"], "rigRow 2": ["gone/pill"] },
    };
    const broken: BakedPreset = {
      name: "broken",
      origin: "yours",
      description: null,
      problem: 'has no "layout", so it is not a preset',
      layout: {},
    };
    const booted = await boot({
      plugins: [deck],
      presets: [twoRows, borrowed, broken],
      presetsOmitted: 4,
      save: COMPANION,
    });
    const { page } = booted;
    try {
      await enterEditing(page);
      const bar = page.locator(".rigline-edit-bar");
      await bar.getByRole("button", { name: "Presets" }).click();

      const groups = page.locator(".rigline-edit-preset-group");
      expect(await groups.first().textContent()).toBe("yours");
      // The bound's overflow is a line in the list, not a note in a log nobody opens.
      expect(await groups.last().textContent()).toContain("4 more");

      // The consequence, not the fact: on this surface a save drops the row.
      const row = page.getByRole("button", { name: /^borrowed/ });
      expect(await row.textContent()).toContain("gone is not on this panel");
      expect(await row.textContent()).toContain("saving here forgets");

      // An unreadable file is a row saying so, and cannot be picked.
      const bad = page.getByRole("button", { name: /^broken/ });
      expect(await bad.textContent()).toContain("cannot be read");
      expect(await bad.isDisabled()).toBe(true);
    } finally {
      await booted.close();
    }
  }, 30000);

  it("turns the bar's Save off too, saying why, where nothing can be saved", async () => {
    const booted = await boot({ plugins: [deck], presets: [mine], save: null });
    const { page } = booted;
    try {
      await enterEditing(page);
      const bar = page.locator(".rigline-edit-bar");
      await bar.getByRole("button", { name: "Presets" }).click();
      await page.getByRole("button", { name: /^mine/ }).click();
      const save = bar.getByRole("button", { name: "Save" });
      expect(await save.isDisabled()).toBe(true);
      expect(await tipOf(save)).toMatch(/no token for this machine/);
    } finally {
      await booted.close();
    }
  }, 30000);
});
