/**
 * The prompt-cache service against a fake panel session: what it reads off the panel's own record,
 * and when it calls a setting changed since the cache was written (D152 as amended). The harness
 * reads the real record in the real bundle.
 */
import type { FiberLike, PromptCache } from "@rigline/plugin-api/internal";
import { describe, expect, it } from "vitest";
import { createCacheService } from "../src/kernel/cache.ts";

const T0 = Date.parse("2026-12-09T10:00:00.000Z");
const HOUR = 60 * 60_000;

/** A signal as the panel's library makes one: `subscribe` calls back at once and on every change. */
function signal(initial: unknown) {
  let value = initial;
  const listeners = new Set<(value: unknown) => void>();
  return {
    get value() {
      return value;
    },
    set value(next: unknown) {
      value = next;
      for (const listener of [...listeners]) listener(next);
    },
    subscribe(fn: (value: unknown) => void) {
      listeners.add(fn);
      fn(value);
      return () => void listeners.delete(fn);
    },
  };
}

const MODELS = [
  {
    value: "opus",
    resolvedModel: "claude-opus-5-5",
    supportsEffort: true,
    supportedEffortLevels: ["low", "high", "xhigh"],
  },
  {
    value: "sonnet",
    resolvedModel: "claude-sonnet-5-5",
    supportsEffort: true,
    supportedEffortLevels: ["low", "high", "xhigh"],
  },
  { value: "haiku", resolvedModel: "claude-haiku-4-5", supportsEffort: false },
  { value: "opus46", resolvedModel: "claude-opus-4-6", supportsEffort: true },
  { value: "opus46[1m]", resolvedModel: "claude-opus-4-6", supportsEffort: true },
];

function fakeSession() {
  return {
    modelSelection: signal("opus"),
    effortLevel: signal("high"),
    claudeConfig: signal({ models: MODELS }),
    promptCacheRecord: signal(undefined),
    fastModeState: signal("off"),
    thinkingLevelOverride: signal(undefined),
    setModel: async () => {},
    setEffortLevel: async () => {},
    setThinkingLevel: async () => {},
  };
}

type Session = ReturnType<typeof fakeSession>;

function follow(session: Session | null) {
  let fiber: FiberLike | null =
    session === null ? null : { memoizedProps: {}, return: { memoizedProps: { session } } };
  const commits: (() => void)[] = [];
  const service = createCacheService({
    react: {
      onCommit: (handler) => {
        commits.push(handler);
        return () => {};
      },
      fiberFor: () => fiber,
    },
    spacer: () => ({}) as Element,
    fail: () => {},
  });
  const seen: PromptCache[] = [];
  service.subscribe((cache) => seen.push(cache));
  return {
    service,
    last: () => seen.at(-1),
    /** Let the panel's change settle, as the service waits for it to. */
    settle: () => Promise.resolve(),
    reopen(next: Session) {
      fiber = { memoizedProps: {}, return: { memoizedProps: { session: next } } };
      for (const commit of commits) commit();
    },
  };
}

const reply = (messageId: string, anchorAt = T0) => ({
  messageId,
  anchorAt,
  ttl: "1h",
  recacheTokens: 9000,
});

describe("the prompt-cache service", () => {
  it("is unknown without a session or a record, then reads the panel's own", async () => {
    expect(follow(null).last()).toEqual({
      expiresAt: null,
      ttl: null,
      compacted: false,
      changed: [],
    });

    const session = fakeSession();
    const { last, settle, service } = follow(session);
    expect(last()?.expiresAt).toBeNull();
    session.promptCacheRecord.value = reply("m1");
    await settle();
    expect(last()).toEqual({ expiresAt: T0 + HOUR, ttl: "1h", compacted: false, changed: [] });
    expect(service.stats).toEqual({ sessions: 1, replies: 1 });
  });

  it("follows the panel's anchor when it moves, and its compaction", async () => {
    const session = fakeSession();
    const { last, settle } = follow(session);
    session.promptCacheRecord.value = reply("m1");
    await settle();
    session.promptCacheRecord.value = reply("m1", T0 + 10 * 60_000);
    await settle();
    expect(last()?.expiresAt).toBe(T0 + 70 * 60_000);
    session.promptCacheRecord.value = { ...reply("m1"), compactedAt: T0 + 1 };
    await settle();
    expect(last()?.compacted).toBe(true);
  });

  it("calls a setting changed until it is switched back", async () => {
    const session = fakeSession();
    const { last, settle } = follow(session);
    session.promptCacheRecord.value = reply("m1");
    await settle();

    session.modelSelection.value = "sonnet";
    session.effortLevel.value = "low";
    session.fastModeState.value = "on";
    await settle();
    expect(last()?.changed).toEqual(["model", "effort", "fastMode"]);

    session.modelSelection.value = "opus";
    session.effortLevel.value = "high";
    session.fastModeState.value = "off";
    await settle();
    expect(last()?.changed).toEqual([]);
  });

  it("takes the settings of each new reply as the ones its cache was written under", async () => {
    const session = fakeSession();
    const { last, settle } = follow(session);
    session.promptCacheRecord.value = reply("m1");
    await settle();
    session.effortLevel.value = "xhigh";
    await settle();
    expect(last()?.changed).toEqual(["effort"]);
    session.promptCacheRecord.value = reply("m2", T0 + 60_000);
    await settle();
    expect(last()?.changed).toEqual([]);
  });

  it("compares thinking where the model takes no effort, and claims nothing it cannot know", async () => {
    const session = fakeSession();
    session.modelSelection.value = "haiku";
    const { last, settle } = follow(session);
    session.promptCacheRecord.value = reply("m1");
    await settle();
    session.thinkingLevelOverride.value = "high";
    await settle();
    // Unset when the cache was written: the panel's default, which this cannot read.
    expect(last()?.changed).toEqual([]);
    session.promptCacheRecord.value = reply("m2");
    await settle();
    session.thinkingLevelOverride.value = "low";
    await settle();
    expect(last()?.changed).toEqual(["thinking"]);
  });

  it("counts the 1M variant as another model where the alias still carries it", async () => {
    const session = fakeSession();
    session.modelSelection.value = "opus46";
    const { last, settle } = follow(session);
    session.promptCacheRecord.value = reply("m1");
    await settle();
    session.modelSelection.value = "opus46[1m]";
    await settle();
    expect(last()?.changed).toEqual(["model"]);
  });

  it("starts over on another session, taking its settings at the moment it is found", async () => {
    const first = fakeSession();
    const { last, settle, reopen, service } = follow(first);
    first.promptCacheRecord.value = reply("m1");
    await settle();

    const second = fakeSession();
    second.modelSelection.value = "sonnet";
    second.promptCacheRecord.value = reply("x1", T0 - HOUR);
    reopen(second);
    expect(last()).toEqual({ expiresAt: T0, ttl: "1h", compacted: false, changed: [] });
    expect(service.stats.sessions).toBe(2);
  });
});
