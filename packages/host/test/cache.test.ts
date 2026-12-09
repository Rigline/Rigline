/**
 * The prompt-cache service against a fake bus: live readings on the followed channel, a session
 * load seeding it in either order against the launch, and when a launch starts it over (D152). The
 * reading rule itself is pinned in plugin-api's `cache.test.ts`.
 */
import type { PromptCache } from "@rigline/plugin-api";
import { describe, expect, it } from "vitest";
import type { Bus } from "../src/kernel/bridge.ts";
import { createCacheService } from "../src/kernel/cache.ts";

const T0 = Date.parse("2026-12-09T10:00:00.000Z");
const MIN = 60_000;
const HOUR = 60 * MIN;

function fakeBus() {
  const handlers = new Map<string, ((payload: unknown) => void)[]>();
  const bus: Bus = {
    on(type, handler) {
      handlers.set(type, [...(handlers.get(type) ?? []), handler]);
      return () => {};
    },
    sealBuffer() {},
    rewriters: { add: () => () => {}, resend: () => false, outboundSeen: () => 0 },
    ask: () => Promise.resolve(null),
  };
  const emit = (type: string, payload: unknown) => {
    for (const handler of handlers.get(type) ?? []) handler(payload);
  };
  return {
    emit,
    bus,
    launch: (channelId: string, resume?: string) =>
      emit("launch_claude", { type: "launch_claude", channelId, ...(resume ? { resume } : {}) }),
    record: (message: unknown, hostForwardedAt: number, channelId = "ch-1") =>
      emit("io_message", { type: "io_message", channelId, done: false, message, hostForwardedAt }),
    load: (messages: unknown[]) =>
      emit("get_session_response", { type: "get_session_response", messages }),
  };
}

const reply = (id: string, write1h: number, extra: Record<string, unknown> = {}) => ({
  type: "assistant",
  message: {
    id,
    model: "claude-opus-5-5",
    usage: {
      input_tokens: 3,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: write1h,
      cache_creation: { ephemeral_1h_input_tokens: write1h, ephemeral_5m_input_tokens: 0 },
      output_tokens: 9,
    },
  },
  parent_tool_use_id: null,
  ...extra,
});

const stamped = (t: number) => ({ timestamp: new Date(t).toISOString() });

function follow(fake: ReturnType<typeof fakeBus>) {
  const service = createCacheService(fake.bus);
  const seen: PromptCache[] = [];
  service.subscribe((cache) => seen.push(cache));
  return { service, seen, last: () => seen.at(-1) };
}

describe("the prompt-cache service", () => {
  it("is unknown until a reply that cached, then lapses a lifetime after it", () => {
    const fake = fakeBus();
    const { service, last } = follow(fake);
    expect(last()).toEqual({ expiresAt: null, ttl: null, compacted: false });

    fake.launch("ch-1");
    fake.record(reply("m1", 4000), T0);
    expect(last()).toEqual({ expiresAt: T0 + HOUR, ttl: "1h", compacted: false });
    expect(service.stats).toEqual({ replies: 1, loads: 0 });
  });

  it("publishes only on a change, not on every record of one message", () => {
    const fake = fakeBus();
    const { seen } = follow(fake);
    fake.launch("ch-1");
    fake.record(reply("m1", 4000), T0);
    fake.record(reply("m1", 4000), T0 + 5000);
    expect(seen).toHaveLength(2);
  });

  it("seeds from a session load, whether it comes before or after a resumed launch", () => {
    const history = [reply("m1", 4000, stamped(T0))];

    const before = fakeBus();
    const first = follow(before);
    before.load(history);
    before.launch("ch-1", "session-1");
    expect(first.last()?.expiresAt).toBe(T0 + HOUR);

    const after = fakeBus();
    const second = follow(after);
    after.launch("ch-1", "session-1");
    after.load(history);
    expect(second.last()?.expiresAt).toBe(T0 + HOUR);
  });

  it("keeps a page's first load through its first launch, however that launch was made", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.load([reply("m1", 4000, stamped(T0))]);
    fake.record({ type: "system", subtype: "init" }, T0 + MIN);
    expect(last()?.expiresAt).toBe(T0 + HOUR);
  });

  it("lays live replies over the loaded history", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1", "session-1");
    fake.load([reply("m1", 4000, stamped(T0))]);
    fake.record(
      { type: "user", message: { content: "again" }, parent_tool_use_id: null },
      T0 + 10 * MIN,
    );
    const read = reply("m2", 0);
    read.message.usage.cache_read_input_tokens = 4000;
    fake.record(read, T0 + 10 * MIN + 900);
    expect(last()).toEqual({ expiresAt: T0 + 70 * MIN, ttl: "1h", compacted: false });
  });

  it("starts over on a fresh launch after another conversation, but not on a resumed one", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.record(reply("m1", 4000), T0);

    fake.launch("ch-2", "session-1");
    expect(last()?.expiresAt).toBe(T0 + HOUR);

    fake.launch("ch-3");
    expect(last()).toEqual({ expiresAt: null, ttl: null, compacted: false });
  });

  it("replaces what it holds with a later load, which is the panel's own session", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.record(reply("m1", 4000), T0 + 2 * HOUR);
    fake.load([reply("x1", 4000, stamped(T0))]);
    expect(last()?.expiresAt).toBe(T0 + HOUR);
  });

  it("marks a compaction until the next reply", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.record(reply("m1", 4000), T0);
    fake.record({ type: "system", subtype: "compact_boundary" }, T0 + MIN);
    expect(last()?.compacted).toBe(true);
    fake.record(reply("m2", 4000), T0 + 2 * MIN);
    expect(last()).toEqual({ expiresAt: T0 + 2 * MIN + HOUR, ttl: "1h", compacted: false });
  });

  it("ignores another channel's records and a subagent's", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.record(reply("m1", 4000), T0, "ch-2");
    fake.record(reply("m2", 4000, { parent_tool_use_id: "toolu_1" }), T0);
    expect(last()?.expiresAt).toBeNull();
  });
});
