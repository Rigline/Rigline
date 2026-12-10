/**
 * The clock's arithmetic and words. When the cache lapses is the host's (D152) and is tested there;
 * `packages/harness/test/cache-clock.test.ts` draws it against the real bundle.
 */
import type { PromptCache } from "@rigline/plugin-api";
import { describe, expect, it } from "vitest";
import {
  clockState,
  hideTheirs,
  minutesLeft,
  nextChange,
  settingsChanged,
  tooltip,
} from "./index.tsx";

const NOW = Date.parse("2026-12-09T10:00:00.000Z");
const MIN = 60_000;

const cache = (over: Partial<PromptCache>): PromptCache => ({
  expiresAt: NOW + 42 * MIN,
  ttl: "1h",
  compacted: false,
  changed: [],
  ...over,
});

describe("clockState", () => {
  it("is warm before the lapse, cold from it, and unknown without one", () => {
    expect(clockState(cache({}), NOW)).toBe("warm");
    expect(clockState(cache({ expiresAt: NOW }), NOW)).toBe("cold");
    expect(clockState(cache({ expiresAt: null, ttl: null }), NOW)).toBe("unknown");
  });

  it("is changed while warm with a setting moved, and cold once lapsed anyway", () => {
    expect(clockState(cache({ changed: ["effort"] }), NOW)).toBe("changed");
    expect(clockState(cache({ changed: ["effort"], expiresAt: NOW - 1 }), NOW)).toBe("cold");
  });

  it("is cold through a compaction, whatever the clock says", () => {
    expect(clockState(cache({ compacted: true }), NOW)).toBe("cold");
    expect(clockState(cache({ compacted: true, expiresAt: null }), NOW)).toBe("cold");
  });
});

describe("minutesLeft", () => {
  it("rounds up, as the panel does, so the last minute reads 1m", () => {
    expect(minutesLeft(cache({}), NOW)).toBe(42);
    expect(minutesLeft(cache({ expiresAt: NOW + 41 * MIN + 1 }), NOW)).toBe(42);
    expect(minutesLeft(cache({ expiresAt: NOW + 5000 }), NOW)).toBe(1);
  });

  it("is null unless warm", () => {
    expect(minutesLeft(cache({ expiresAt: NOW - 1 }), NOW)).toBeNull();
    expect(minutesLeft(cache({ changed: ["model"] }), NOW)).toBeNull();
    expect(minutesLeft(cache({ compacted: true }), NOW)).toBeNull();
  });
});

describe("nextChange", () => {
  it("waits for the figure's next change, and a whole minute on the boundary", () => {
    expect(nextChange(cache({ expiresAt: NOW + 5 * MIN + 7000 }), NOW)).toBe(7000);
    expect(nextChange(cache({ expiresAt: NOW + 5 * MIN }), NOW)).toBe(MIN);
  });

  it("keeps waiting while a setting has moved, so switching back finds the figure right", () => {
    expect(nextChange(cache({ expiresAt: NOW + 5 * MIN + 7000, changed: ["model"] }), NOW)).toBe(
      7000,
    );
  });

  it("stops once nothing will change", () => {
    expect(nextChange(cache({ expiresAt: NOW - 1 }), NOW)).toBeNull();
    expect(nextChange(cache({ expiresAt: null }), NOW)).toBeNull();
  });
});

describe("tooltip", () => {
  it("says when the cache expires, or expired", () => {
    expect(tooltip(cache({}), NOW)).toMatch(/^Prompt cache expires at \S/);
    expect(tooltip(cache({ expiresAt: NOW - MIN }), NOW)).toMatch(/^Prompt cache expired at \S/);
  });

  it("says what changed, and until when switching back keeps the cache", () => {
    expect(tooltip(cache({ changed: ["fastMode"] }), NOW)).toMatch(
      /^Fast mode changed, so the next message re-caches\nSwitch back before \S.* to keep the cache$/,
    );
  });

  it("names a compaction, and the wait for a first reading", () => {
    expect(tooltip(cache({ compacted: true }), NOW)).toBe(
      "Prompt cache: compacted, so the next message re-caches",
    );
    expect(tooltip(cache({ expiresAt: null }), NOW)).toBe("Prompt cache: no reading yet");
  });
});

describe("settingsChanged", () => {
  it("names the settings as a phrase", () => {
    expect(settingsChanged(["model"])).toBe("Model");
    expect(settingsChanged(["model", "effort"])).toBe("Model and effort");
    expect(settingsChanged(["effort", "thinking", "fastMode"])).toBe(
      "Effort, thinking level and fast mode",
    );
  });
});

describe("hideTheirs", () => {
  it("hides Claude Code's indicator only while our clock is on the page", () => {
    expect(hideTheirs("host_a_iRsA")).toBe(
      "body:has(.rigline-cache-clock) .host_a_iRsA { display: none !important; }",
    );
  });
});
