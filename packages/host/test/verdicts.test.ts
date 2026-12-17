/**
 * The verdict logic behind every line the host contributes under `rigline`.
 *
 * Pure functions over plain data, so a verdict is arguable without a browser and without the
 * kernel. What wires them to diagnostics and to the kernel's services is in checks.ts and in each
 * capability module, and is exercised by the harness against the real bundle.
 */
import { describe, expect, it } from "vitest";
import {
  acquireVerdict,
  anchorsResolveVerdict,
  anchorUniqueVerdict,
  bufferSealedVerdict,
  busTrafficVerdict,
  contextUsageVerdict,
  elementsVerdict,
  gateVerdict,
  hostErrorsVerdict,
  mountReplacementVerdict,
  mountsInPlaceVerdict,
  pluginStatusVerdict,
  preHookOrderVerdict,
  promptCacheVerdict,
  reactVerdict,
  sessionCostVerdict,
  sessionIdVerdict,
  shellVerdict,
  stylesheetsVerdict,
  tablesLoadedVerdict,
  toolCallsVerdict,
  transcriptVerdict,
  usageLimitsVerdict,
  watchesFoundVerdict,
} from "../src/kernel/verdicts.ts";

describe("preHookOrderVerdict", () => {
  it("is n/a while either child count is -1", () => {
    expect(preHookOrderVerdict(-1, 3).verdict).toBe("n/a");
    expect(preHookOrderVerdict(0, -1).verdict).toBe("n/a");
    expect(preHookOrderVerdict(0, null).verdict).toBe("n/a");
  });

  it("passes when the root was empty at pre and non-empty at post", () => {
    expect(preHookOrderVerdict(0, 1)).toEqual({ verdict: "pass", detail: "#root kids 0 -> 1" });
  });

  it("fails when the root already had children at pre", () => {
    expect(preHookOrderVerdict(2, 3).verdict).toBe("fail");
  });

  it("fails when the root is still empty at post", () => {
    expect(preHookOrderVerdict(0, 0).verdict).toBe("fail");
  });
});

describe("gateVerdict", () => {
  const running = {
    mode: "always",
    idle: null,
    elsewhere: null,
    missing: [],
    stats: { held: 2, overridden: 1 },
  };

  it("is n/a when nobody asked for it", () => {
    expect(gateVerdict({ ...running, mode: "off" })).toEqual({ verdict: "n/a", detail: "off" });
  });

  it("is n/a on a surface with no composer, whatever else it lacks", () => {
    const away = "the sessionList surface has no composer";
    expect(
      gateVerdict({ ...running, elsewhere: away, idle: "the composer is gone", missing: ["x"] }),
    ).toEqual({ verdict: "n/a", detail: away });
  });

  it("passes with its counts while it runs as asked", () => {
    expect(gateVerdict(running)).toEqual({
      verdict: "pass",
      detail: "always: 2 held, 1 sent anyway",
    });
  });

  it("fails where it was asked for and holds nothing, saying why", () => {
    expect(gateVerdict({ ...running, idle: "the composer is gone" })).toEqual({
      verdict: "fail",
      detail: "the composer is gone",
    });
  });

  it("fails naming a message type this extension no longer has", () => {
    expect(gateVerdict({ ...running, missing: ["set_model"] })).toEqual({
      verdict: "fail",
      detail: "always, without set_model in this extension: 2 held, 1 sent anyway",
    });
  });
});

describe("acquireVerdict", () => {
  it("passes only when both wrapped and called", () => {
    expect(acquireVerdict(true, true).verdict).toBe("pass");
    expect(acquireVerdict(true, false).verdict).toBe("fail");
    expect(acquireVerdict(false, true).verdict).toBe("fail");
  });
});

describe("busTrafficVerdict", () => {
  it("requires traffic in both directions", () => {
    expect(busTrafficVerdict(3, 4).verdict).toBe("pass");
    expect(busTrafficVerdict(0, 4).verdict).toBe("fail");
    expect(busTrafficVerdict(3, 0).verdict).toBe("fail");
  });
});

describe("bufferSealedVerdict", () => {
  it("passes when sealed", () => {
    expect(bufferSealedVerdict(true, 12)).toEqual({ verdict: "pass", detail: "buffered=12" });
    expect(bufferSealedVerdict(false, 12).verdict).toBe("fail");
  });
});

describe("tablesLoadedVerdict", () => {
  it("passes with a version string, fails on null", () => {
    expect(tablesLoadedVerdict("2.1.270")).toEqual({ verdict: "pass", detail: "2.1.270" });
    expect(tablesLoadedVerdict(null).verdict).toBe("fail");
  });
});

describe("pluginStatusVerdict", () => {
  it("passes when every plugin loaded or is inactive", () => {
    const result = pluginStatusVerdict([
      { name: "a", status: "loaded" },
      { name: "b", status: "inactive", reason: "not for the sidebar surface" },
    ]);
    expect(result.verdict).toBe("pass");
    expect(result.detail).toContain("2 plugin(s)");
  });

  it("fails and names every refused or error entry with its reason", () => {
    const result = pluginStatusVerdict([
      { name: "a", status: "loaded" },
      { name: "b", status: "refused", reason: "anchor gone" },
      { name: "c", status: "error", reason: "setup() threw" },
    ]);
    expect(result.verdict).toBe("fail");
    expect(result.detail).toContain("b refused: anchor gone");
    expect(result.detail).toContain("c error: setup() threw");
  });

  it("waits for a bundled plugin refused, and fails for one the person added (D153)", () => {
    const refused = { name: "b", status: "refused", reason: "anchor gone" } as const;
    expect(pluginStatusVerdict([refused])).toEqual({
      verdict: "waiting",
      detail: "b refused: anchor gone",
    });
    expect(pluginStatusVerdict([refused], new Set(["b"])).verdict).toBe("fail");
    // What broke while loading is news the install did not have, whoever's plugin it is.
    const broke = { name: "c", status: "error", reason: "setup() threw" } as const;
    expect(pluginStatusVerdict([refused, broke])).toEqual({
      verdict: "fail",
      detail: "b refused: anchor gone; c error: setup() threw",
    });
  });

  it("passes vacuously with no plugins", () => {
    expect(pluginStatusVerdict([]).verdict).toBe("pass");
  });

  // The silent case the panel had no line for: the plugin works, one of its decorations does not
  // appear, and going without is exactly what an optional declaration means (D41).
  it("names a loaded plugin going without an optional declaration, without failing it", () => {
    const result = pluginStatusVerdict([
      { name: "session-id", status: "loaded", missingOptional: ["anchor footerMenuItem is gone"] },
    ]);
    expect(result.verdict).toBe("pass");
    expect(result.detail).toContain("session-id without 1");
  });
});

describe("hostErrorsVerdict", () => {
  it("passes with no errors", () => {
    expect(hostErrorsVerdict([])).toEqual({ verdict: "pass", detail: "0" });
  });

  it("fails and lists up to three", () => {
    const result = hostErrorsVerdict(["a", "b", "c", "d"]);
    expect(result.verdict).toBe("fail");
    expect(result.detail).toBe("a; b; c");
  });
});

describe("shellVerdict", () => {
  it("fails with the reason the shell did not load", () => {
    expect(shellVerdict(false, "import failed", false)).toEqual({
      verdict: "fail",
      detail: "import failed",
    });
  });

  it("is n/a while loading, and while there is nowhere to place the pill", () => {
    expect(shellVerdict(false, null, false).verdict).toBe("n/a");
    expect(shellVerdict(true, null, false).verdict).toBe("n/a");
  });

  it("passes once loaded and placed", () => {
    expect(shellVerdict(true, null, true).verdict).toBe("pass");
  });
});

describe("reactVerdict", () => {
  it("passes only once a version is known", () => {
    const known = reactVerdict({
      hook: "installed",
      version: "19.1.0",
      commits: 4,
      notified: 2,
      foreign: 0,
    });
    expect(known.verdict).toBe("pass");
    expect(known.detail).toContain("19.1.0");
    expect(known.detail).not.toContain("ignored");
    const unknown = reactVerdict({
      hook: "chained",
      version: null,
      commits: 0,
      notified: 0,
      foreign: 0,
    });
    expect(unknown.verdict).toBe("fail");
    expect(unknown.detail).toContain("no version");
  });

  it("names renderers it ignored, without failing over them", () => {
    const result = reactVerdict({
      hook: "installed",
      version: "18.3.1",
      commits: 4,
      notified: 2,
      foreign: 1,
    });
    expect(result.verdict).toBe("pass");
    expect(result.detail).toContain("1 other renderer(s) ignored");
  });
});

describe("anchorsResolveVerdict", () => {
  it("passes when every entry in the table resolved", () => {
    const result = anchorsResolveVerdict({ modelPill: "modelPill_a", footerSpacer: "sp_b" }, {});
    expect(result).toEqual({ verdict: "pass", detail: "2 of 2" });
  });

  // The repair path starts at this line: an entry that stopped resolving is the shipped table
  // having expired for this version, and ~/.rigline/anchors.json fixes it without a release (D44).
  it("waits on a release, naming the anchors that did not, with the harvest's own reason", () => {
    const result = anchorsResolveVerdict(
      { modelPill: "modelPill_a", footerSpacer: null },
      { footerSpacer: "no module defines it" },
    );
    expect(result.verdict).toBe("waiting");
    expect(result.detail).toContain("1 of 2");
    expect(result.detail).toContain("footerSpacer (no module defines it)");
  });

  it("fails where the person's own anchors.json names one that does not resolve (D153)", () => {
    const gone = { modelPill: null, mine: null };
    expect(anchorsResolveVerdict(gone, {}, ["mine"]).verdict).toBe("fail");
    expect(anchorsResolveVerdict(gone, {}, ["composer"]).verdict).toBe("waiting");
  });

  it("caps the naming at three and counts the rest", () => {
    const result = anchorsResolveVerdict({ a: null, b: null, c: null, d: null, e: null }, {});
    expect(result.detail).toContain("and 2 more");
  });

  it("fails on an empty table rather than passing vacuously", () => {
    expect(anchorsResolveVerdict({}, {}).verdict).toBe("fail");
  });
});

describe("mountsInPlaceVerdict", () => {
  const live = { owner: "probe", anchorConnected: true, adriftMs: null, abandoned: false };

  it("is n/a when no mount has a live anchor, which is the app's business and not a fault", () => {
    expect(mountsInPlaceVerdict([{ ...live, anchorConnected: false }]).verdict).toBe("n/a");
    expect(mountsInPlaceVerdict([]).verdict).toBe("n/a");
  });

  it("passes when every live mount is where the service means it to be", () => {
    expect(mountsInPlaceVerdict([live, { ...live, owner: "time-marks" }])).toEqual({
      verdict: "pass",
      detail: "2 in place",
    });
  });

  it("fails and names the owners of anything out of position for a second", () => {
    const result = mountsInPlaceVerdict([live, { ...live, owner: "time-marks", adriftMs: 1000 }]);
    expect(result.verdict).toBe("fail");
    expect(result.detail).toContain("1 of 2 out of place: time-marks");
  });

  it("passes a node the pass is still putting back", () => {
    expect(mountsInPlaceVerdict([live, { ...live, owner: "rigline", adriftMs: 0 }])).toEqual({
      verdict: "pass",
      detail: "1 in place, 1 being put back",
    });
  });

  // An abandoned mount has already been reported by name through mountReplacementVerdict (D54).
  // Counting it here too would render one decision as two red lines.
  it("leaves an abandoned mount to the re-placement check", () => {
    expect(mountsInPlaceVerdict([{ ...live, adriftMs: 5000, abandoned: true }]).verdict).toBe(
      "n/a",
    );
  });
});

describe("watchesFoundVerdict", () => {
  const found = {
    owner: "session-id",
    anchor: "footerSpacer",
    found: true,
    abandoned: false,
    lookingMs: 30_000,
  };

  it("is n/a when nothing is watching", () => {
    expect(watchesFoundVerdict([]).verdict).toBe("n/a");
  });

  it("passes when every watch has an element", () => {
    expect(watchesFoundVerdict([found])).toEqual({ verdict: "pass", detail: "1 anchored" });
  });

  it("fails and names plugin and anchor, which is where somebody has to go and look", () => {
    const result = watchesFoundVerdict([found, { ...found, owner: "time-marks", found: false }]);
    expect(result.verdict).toBe("fail");
    expect(result.detail).toContain("time-marks/footerSpacer");
  });

  // The boot flash: at the first poll the host has not handed anybody an element yet, and a badge
  // that goes red and corrects itself a second later teaches the reader that red is noise.
  it("stays n/a while a watch that has found nothing is still settling", () => {
    const young = { ...found, found: false, lookingMs: 200 };
    const result = watchesFoundVerdict([young]);
    expect(result.verdict).toBe("n/a");
    expect(result.detail).toContain("still looking: session-id/footerSpacer");
  });

  it("fails once any empty watch is past the grace, not once all of them are", () => {
    const young = { ...found, owner: "a", found: false, lookingMs: 200 };
    const old = { ...found, owner: "b", found: false, lookingMs: 9000 };
    expect(watchesFoundVerdict([young, old]).verdict).toBe("fail");
  });
});

describe("stylesheetsVerdict", () => {
  it("is n/a when no plugin asked for one", () => {
    expect(stylesheetsVerdict([]).verdict).toBe("n/a");
  });

  it("passes when every sheet is still in the document", () => {
    expect(stylesheetsVerdict([{ owner: "probe", present: true }]).verdict).toBe("pass");
  });

  it("fails and names the owner of a sheet something removed", () => {
    const result = stylesheetsVerdict([
      { owner: "probe", present: true },
      { owner: "time-marks", present: false },
    ]);
    expect(result.verdict).toBe("fail");
    expect(result.detail).toContain("time-marks");
  });
});

describe("toolCallsVerdict", () => {
  it("says so when no plugin on this surface uses tool calls at all", () => {
    expect(toolCallsVerdict(false, 0, null).detail).toContain("no plugin here");
  });

  it("is n/a until a tool call has been seen", () => {
    expect(toolCallsVerdict(true, 0, null).verdict).toBe("n/a");
  });

  it("passes with the count and last name once seen", () => {
    const result = toolCallsVerdict(true, 3, "Read");
    expect(result.verdict).toBe("pass");
    expect(result.detail).toContain('last "Read"');
  });
});

describe("contextUsageVerdict", () => {
  const stats = {
    readings: 3,
    asked: 1,
    answered: 1,
    heard: 2,
    canAsk: true,
    limitFrom: "Claude Code",
  };

  it("is n/a until both a reading and a limit have arrived", () => {
    expect(contextUsageVerdict(false, { used: 1, limit: 2 }, stats).detail).toContain(
      "no plugin here",
    );
    expect(contextUsageVerdict(true, { used: null, limit: 160_000 }, stats)).toEqual({
      verdict: "n/a",
      detail: "no reading yet; 1 of 1 asks answered, 2 of the panel's heard",
    });
  });

  it("passes with the percentage and where the limit came from", () => {
    expect(contextUsageVerdict(true, { used: 40_000, limit: 160_000 }, stats)).toEqual({
      verdict: "pass",
      detail:
        "25%, limit from Claude Code; 3 readings, 1 of 1 asks answered, 2 of the panel's heard",
    });
  });

  it("says when this version cannot be asked", () => {
    const formula = { ...stats, canAsk: false, limitFrom: "the panel's formula" };
    expect(contextUsageVerdict(true, { used: 40_000, limit: 160_000 }, formula).detail).toContain(
      "cannot be asked",
    );
  });
});

describe("sessionCostVerdict", () => {
  it("is n/a until a result has said what the session cost", () => {
    expect(sessionCostVerdict(false, { usd: 1, metered: true }, { results: 1 }).detail).toContain(
      "no plugin here",
    );
    expect(sessionCostVerdict(true, { usd: null, metered: false }, { results: 0 })).toEqual({
      verdict: "n/a",
      detail: "no result on this channel yet",
    });
  });

  it("passes with the figure, the readings and whether it is billed", () => {
    expect(sessionCostVerdict(true, { usd: 1.234, metered: false }, { results: 4 })).toEqual({
      verdict: "pass",
      detail: "$1.23 from 4 results, on a plan",
    });
    expect(sessionCostVerdict(true, { usd: 0.5, metered: true }, { results: 1 }).detail).toBe(
      "$0.50 from 1 result, metered",
    );
    expect(sessionCostVerdict(true, { usd: 0.5, metered: null }, { results: 1 }).detail).toContain(
      "billing not known",
    );
  });
});

describe("promptCacheVerdict", () => {
  const NOW = 1_800_000_000_000;
  const stats = { sessions: 1, replies: 3 };
  const unknown = { expiresAt: null, ttl: null, compacted: false, changed: [] };

  it("is n/a until a session and a reply that cached, and where nothing here follows it", () => {
    expect(promptCacheVerdict(false, unknown, stats, NOW).detail).toContain("no plugin here");
    expect(promptCacheVerdict(true, unknown, { sessions: 0, replies: 0 }, NOW)).toEqual({
      verdict: "n/a",
      detail: "the panel's session not found yet",
    });
    expect(promptCacheVerdict(true, unknown, stats, NOW)).toEqual({
      verdict: "n/a",
      detail: "no reply that cached yet; 3 replies",
    });
  });

  it("passes with the lifetime, what is left of it, and any setting that moved", () => {
    const warm = { ...unknown, expiresAt: NOW + 41 * 60_000 + 1, ttl: "1h" };
    expect(promptCacheVerdict(true, warm, stats, NOW)).toEqual({
      verdict: "pass",
      detail: "1h cache, 42m left; 3 replies",
    });
    expect(
      promptCacheVerdict(true, { ...warm, changed: ["model", "effort"] }, stats, NOW).detail,
    ).toBe("1h cache, 42m left; model, effort changed; 3 replies");
    expect(promptCacheVerdict(true, { ...warm, expiresAt: NOW - 1 }, stats, NOW).detail).toContain(
      "lapsed",
    );
    expect(promptCacheVerdict(true, { ...warm, compacted: true }, stats, NOW).detail).toBe(
      "compacted; 3 replies",
    );
  });
});

describe("usageLimitsVerdict", () => {
  it("is n/a until a window has arrived, and says why one may never", () => {
    const none = { fiveHour: null, sevenDay: null };
    expect(usageLimitsVerdict(false, none, { updates: 0 }).detail).toContain("no plugin here");
    expect(usageLimitsVerdict(true, none, { updates: 2 })).toEqual({
      verdict: "n/a",
      detail: "no window from 2 updates; none come for an API key or a cloud provider",
    });
  });

  it("passes with each window it has", () => {
    expect(
      usageLimitsVerdict(
        true,
        { fiveHour: { used: 0.42 }, sevenDay: { used: 0.18 } },
        { updates: 1 },
      ),
    ).toEqual({ verdict: "pass", detail: "5h 42%, 7d 18%" });
    expect(
      usageLimitsVerdict(true, { fiveHour: null, sevenDay: { used: 0.18 } }, { updates: 1 }).detail,
    ).toBe("7d 18%");
  });
});

describe("sessionIdVerdict", () => {
  it("distinguishes nobody asking from nobody answering", () => {
    expect(sessionIdVerdict(false, null).detail).toContain("no plugin here");
    expect(sessionIdVerdict(true, null).detail).toBe("no session");
  });

  it("passes with the first 8 characters", () => {
    expect(sessionIdVerdict(true, "abcdefgh-1234")).toEqual({
      verdict: "pass",
      detail: "abcdefgh",
    });
  });
});

describe("transcriptVerdict", () => {
  it("is n/a with nobody decorating, or with no rows yet", () => {
    expect(transcriptVerdict(false, 0, 0, 0, null).detail).toContain("no plugin here");
    expect(transcriptVerdict(true, 0, 0, 0, null).verdict).toBe("n/a");
  });

  it("passes once anything is timed", () => {
    expect(transcriptVerdict(true, 14, 12, 9, null).verdict).toBe("pass");
  });

  it("stays n/a while untimed rows are still young", () => {
    expect(transcriptVerdict(true, 14, 12, 0, 1200).verdict).toBe("n/a");
  });

  it("fails only past the five-second mark with nothing timed", () => {
    const result = transcriptVerdict(true, 14, 12, 0, 9000);
    expect(result.verdict).toBe("fail");
    expect(result.detail).toContain("9000ms");
  });

  it("prints the candidates it could not identify in every detail it has one for", () => {
    // The gap is not a verdict, so the number being on screen is the whole mechanism (D134).
    for (const stuck of [null, 1200, 9000]) {
      expect(transcriptVerdict(true, 182, 114, 0, stuck).detail).toContain("rows=182 entries=114");
    }
    expect(transcriptVerdict(true, 182, 114, 113, null).detail).toContain("rows=182 entries=114");
  });
});

describe("mountReplacementVerdict", () => {
  it("is n/a when nothing has had to be put back or moved", () => {
    expect(mountReplacementVerdict("commit", 4, 0, 0, 0)).toEqual({
      verdict: "n/a",
      detail: "nothing detached or moved yet, 4 active, on commit",
    });
  });

  it("passes when a re-placement happened, because that is the mechanism working", () => {
    const result = mountReplacementVerdict("commit", 4, 2, 0, 0);
    expect(result.verdict).toBe("pass");
    expect(result.detail).toContain("2 re-placed");
  });

  it("reports drift separately from re-placement, since they answer different questions", () => {
    const result = mountReplacementVerdict("commit", 4, 0, 3, 0);
    expect(result.verdict).toBe("pass");
    expect(result.detail).toContain("3 moved");
    expect(result.detail).not.toContain("re-placed");
  });

  it("fails on a mount left detached from an anchor that is still there", () => {
    expect(mountReplacementVerdict("commit", 4, 1, 0, 2).verdict).toBe("fail");
  });

  // D54: the name, not a count. A count says how bad; the name says which plugin and which anchor.
  it("outranks everything else with an abandoned mount, by name", () => {
    const result = mountReplacementVerdict("commit", 4, 9, 0, 2, ["time-marks: the mount before"]);
    expect(result.verdict).toBe("fail");
    expect(result.detail).toContain("gave up on time-marks: the mount before");
  });

  it("names the driver, so the observer fallback is never silent", () => {
    expect(mountReplacementVerdict("observer", 1, 0, 0, 0).detail).toContain("on observer");
  });
});

describe("anchorUniqueVerdict", () => {
  it("passes on an empty record, because that is a measurement and not an absence of one", () => {
    expect(anchorUniqueVerdict({})).toEqual({ verdict: "pass", detail: "one element each" });
  });

  it("fails and names the anchor and the count, which is where somebody has to go and look", () => {
    const result = anchorUniqueVerdict({ modelPill: 2 });
    expect(result.verdict).toBe("fail");
    expect(result.detail).toBe("modelPill matched 2");
  });

  it("names every offender, sorted, rather than only the first", () => {
    expect(anchorUniqueVerdict({ zed: 3, modelPill: 2 }).detail).toBe(
      "modelPill matched 2, zed matched 3",
    );
  });
});

describe("elementsVerdict", () => {
  const placed = { name: "p/a", state: "placed", detail: "before footerSpacer" } as const;

  it("has nothing to say where no plugin declares an element, or before plugins have loaded", () => {
    expect(elementsVerdict(true, []).verdict).toBe("n/a");
    expect(
      elementsVerdict(false, [{ name: "p/a", state: "unbound", detail: "never bound" }]).verdict,
    ).toBe("n/a");
  });

  it("fails on an element never bound or with nowhere to go, naming each", () => {
    expect(
      elementsVerdict(true, [
        placed,
        { name: "p/b", state: "unbound", detail: "declared, and setup never bound it" },
        { name: "q/c", state: "unavailable", detail: 'anchor "x" is not in this extension' },
      ]),
    ).toEqual({
      verdict: "fail",
      detail: 'p/b: declared, and setup never bound it; q/c: anchor "x" is not in this extension',
    });
  });

  it("waits for one with nowhere to go in this version, which its plugin loads without", () => {
    const gone = { name: "q/c", state: "unavailable", detail: "anchor gone" } as const;
    expect(elementsVerdict(true, [placed, gone])).toEqual({
      verdict: "waiting",
      detail: "q/c: anchor gone",
    });
  });

  it("passes with a count, where a surface lacking a placement is not a fault", () => {
    expect(
      elementsVerdict(true, [
        placed,
        { name: "p/b", state: "off", detail: "off by default" },
        {
          name: "p/c",
          state: "elsewhere",
          detail: "composerBox is not on the sessionList surface",
        },
      ]),
    ).toEqual({ verdict: "pass", detail: "1 placed, 1 off, 1 not on this surface" });
  });
});
