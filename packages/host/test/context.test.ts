/**
 * The context service against a fake bus: which channel it follows, what it asks and when, and
 * which of an answer and a live reading wins (D121). The harness runs it against the real bundle.
 */
import type { ContextUsage } from "@rigline/plugin-api";
import { describe, expect, it } from "vitest";
import type { Bus } from "../src/kernel/bridge.ts";
import { createContextService } from "../src/kernel/context.ts";

const MESSAGE_TYPES = [
  "io_message",
  "launch_claude",
  "get_context_usage",
  "get_context_usage_response",
];

/** A version whose panel asks for a summary, as 2.1.336's does. */
const SUMMARY = { messageTypes: MESSAGE_TYPES, outboundFields: { get_context_usage: ["detail"] } };
/** A version whose panel sends the bare request, so every ask counts tokens. */
const FULL = { messageTypes: MESSAGE_TYPES, outboundFields: { get_context_usage: [] } };

function fakeBus() {
  const handlers = new Map<string, ((payload: unknown) => void)[]>();
  const asks: {
    channelId: string;
    type: string;
    fields: unknown;
    answer: (reply: unknown) => void;
  }[] = [];
  const bus: Bus = {
    on(type, handler) {
      handlers.set(type, [...(handlers.get(type) ?? []), handler]);
      return () => {};
    },
    sealBuffer() {},
    rewriters: { add: () => () => {}, resend: () => false, outboundSeen: () => 0 },
    ask(channelId, type, fields) {
      return new Promise((resolve) => asks.push({ channelId, type, fields, answer: resolve }));
    },
  };
  const emit = (type: string, payload: unknown) => {
    for (const handler of handlers.get(type) ?? []) handler(payload);
  };
  return {
    bus,
    asks,
    emit,
    launch: (channelId: string) => emit("launch_claude", { type: "launch_claude", channelId }),
    record: (message: unknown, channelId = "ch-1") =>
      emit("io_message", { type: "io_message", channelId, done: false, message }),
  };
}

const start = (id: string, input: number, output = 1) => ({
  type: "stream_event",
  event: {
    type: "message_start",
    message: { id, model: "opus", usage: { input_tokens: input, output_tokens: output } },
  },
});

const result = {
  type: "result",
  modelUsage: { opus: { contextWindow: 200_000, maxOutputTokens: 64_000 } },
};

const answer = (totalTokens: number, autoCompactThreshold = 160_000, window = 200_000) => ({
  type: "get_context_usage_response",
  usage: {
    totalTokens,
    maxTokens: window,
    rawMaxTokens: window,
    autoCompactThreshold,
    isAutoCompactEnabled: true,
  },
});

/** What a session on auto answers until a request has gone out, and may go on answering. */
const unlowered = (totalTokens: number, source = "model-default") => {
  const reply = answer(totalTokens, 967_000, 1_000_000);
  return { ...reply, usage: { ...reply.usage, autocompactSource: source } };
};

/** The same answer, naming the model it is for. */
const about = <T extends { usage: object }>(model: string, reply: T) => ({
  ...reply,
  usage: { ...reply.usage, model },
});

/** Past the answer's promise. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function follow(
  fake: ReturnType<typeof fakeBus>,
  tables: Parameters<typeof createContextService>[1] = SUMMARY,
) {
  const service = createContextService(fake.bus, tables);
  const seen: ContextUsage[] = [];
  service.subscribe((usage) => seen.push(usage));
  return { service, seen, last: () => seen.at(-1) };
}

describe("the context service", () => {
  it("asks when a channel starts, and takes Claude Code's count, limit and window", async () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    expect(fake.asks).toMatchObject([{ channelId: "ch-1", type: "get_context_usage" }]);

    fake.asks[0]?.answer(answer(21_000));
    await settle();
    expect(last()).toEqual({
      used: 21_000,
      limit: 160_000,
      autoCompact: true,
      stale: false,
      window: 200_000,
    });
  });

  it("falls back to the panel's formula when nothing has been answered", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.record({ type: "system", subtype: "init", model: "opus" });
    fake.record(start("msg_1", 50_100));
    fake.record(result);
    expect(last()).toEqual({
      used: 50_101,
      limit: 167_000,
      autoCompact: true,
      stale: false,
      window: null,
    });
  });

  it("keeps Claude Code's limit over the formula, and a live reading over a late answer", async () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.record(start("msg_1", 50_000));
    fake.record(result);
    fake.asks[0]?.answer(answer(21_000));
    await settle();
    expect(last()).toMatchObject({ used: 50_001, limit: 160_000 });
  });

  it("goes stale at a compaction, asks again, and freshens on the answer", async () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.asks[0]?.answer(answer(120_000));
    await settle();

    fake.record({ type: "system", subtype: "compact_boundary" });
    expect(last()).toMatchObject({ used: 120_000, stale: true });
    expect(fake.asks).toHaveLength(2);

    fake.asks[1]?.answer(answer(18_000));
    await settle();
    expect(last()).toMatchObject({ used: 18_000, stale: false });
  });

  it("asks again when the main model changes, and not when init repeats it", async () => {
    const fake = fakeBus();
    follow(fake, FULL);
    fake.launch("ch-1");
    fake.asks[0]?.answer(null);
    fake.record({ type: "system", subtype: "init", model: "opus" });
    fake.record({ type: "system", subtype: "init", model: "opus" });
    await settle();
    expect(fake.asks).toHaveLength(1);
    fake.record({ type: "system", subtype: "init", model: "opus[1m]" });
    expect(fake.asks).toHaveLength(2);
  });

  it("caps the new model's formula with the old answer until the re-ask lands", async () => {
    const fake = fakeBus();
    const { last } = follow(fake, FULL);
    fake.launch("ch-1");
    fake.record({ type: "system", subtype: "init", model: "opus[1m]" });
    fake.record({
      type: "result",
      modelUsage: {
        "opus[1m]": { contextWindow: 1_000_000, maxOutputTokens: 64_000 },
        small: { contextWindow: 200_000, maxOutputTokens: 64_000 },
      },
    });
    fake.asks[0]?.answer(answer(90_000, 367_000, 400_000));
    await settle();
    expect(last()).toMatchObject({ limit: 367_000, window: 400_000 });

    fake.record({ type: "system", subtype: "init", model: "small" });
    expect(last()).toMatchObject({ limit: 167_000, window: 400_000 });
    fake.asks[1]?.answer(answer(90_000, 160_000));
    await settle();
    expect(last()).toMatchObject({ limit: 160_000, window: 200_000 });
  });

  it("asks one at a time", () => {
    const fake = fakeBus();
    follow(fake);
    fake.launch("ch-1");
    fake.record({ type: "system", subtype: "compact_boundary" });
    expect(fake.asks).toHaveLength(1);
  });

  it("follows the newest channel from nothing, and ignores the old one's records", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.record(start("msg_1", 90_000));
    fake.launch("ch-2");
    expect(last()).toMatchObject({ used: null, limit: null, window: null });
    fake.record(start("msg_2", 70_000), "ch-1");
    expect(last()).toMatchObject({ used: null });
  });

  it("takes the first io_message channel when no launch was seen", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.record(start("msg_1", 30_000), "ch-9");
    expect(last()).toMatchObject({ used: 30_001 });
    expect(fake.asks).toMatchObject([{ channelId: "ch-9" }]);
  });

  it("never asks a version that has not got the request", () => {
    const fake = fakeBus();
    const { service } = follow(fake, {
      messageTypes: ["io_message", "launch_claude"],
      outboundFields: {},
    });
    fake.launch("ch-1");
    expect(fake.asks).toHaveLength(0);
    expect(service.stats.canAsk).toBe(false);
  });

  it("drops an answer for a channel it has left", async () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.launch("ch-2");
    fake.asks[0]?.answer(answer(99_000));
    await settle();
    expect(last()).toMatchObject({ used: null });
  });
});

describe("a window the first reply may lower", () => {
  it("is not given, nor a limit, until an answer asked for after that reply", async () => {
    const fake = fakeBus();
    const { last, service } = follow(fake);
    fake.launch("ch-1");
    fake.asks[0]?.answer(unlowered(140_000));
    await settle();
    expect(last()).toMatchObject({ used: 140_000, limit: null, window: null });
    expect(service.stats.limitFrom).toBeNull();

    fake.record(start("msg_1", 141_000));
    fake.asks[1]?.answer(answer(141_000, 367_000, 400_000));
    await settle();
    expect(last()).toMatchObject({ limit: 367_000, window: 400_000 });
  });

  it("is given as it stands when the reply did not lower it", async () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.asks[0]?.answer(unlowered(20_000));
    await settle();
    fake.record(start("msg_1", 21_000));
    fake.asks[1]?.answer(unlowered(21_000));
    await settle();
    expect(last()).toMatchObject({ limit: 967_000, window: 1_000_000 });
  });

  it("is given at once when a person saved it", async () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.asks[0]?.answer(unlowered(20_000, "settings"));
    await settle();
    expect(last()).toMatchObject({ limit: 967_000, window: 1_000_000 });
  });

  it("goes by when the ask went out, not when its answer landed", async () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.record(start("msg_1", 21_000));
    fake.record(result);
    fake.asks[0]?.answer(unlowered(20_000));
    await settle();
    expect(last()).toMatchObject({ used: 21_001, limit: null, window: null });
    fake.asks[1]?.answer(answer(21_000, 367_000, 400_000));
    await settle();
    expect(last()).toMatchObject({ limit: 367_000, window: 400_000 });
  });

  it("waits again after a model change and on a new channel", async () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.asks[0]?.answer(null);
    await settle();
    fake.record({ type: "system", subtype: "init", model: "opus" });
    fake.record(start("msg_1", 21_000));
    fake.asks[1]?.answer(unlowered(21_000, "settings"));
    await settle();
    expect(last()).toMatchObject({ window: 1_000_000 });

    fake.record({ type: "system", subtype: "init", model: "sonnet" });
    fake.asks[2]?.answer(unlowered(21_000));
    await settle();
    expect(last()).toMatchObject({ limit: null, window: null });

    fake.launch("ch-2");
    fake.asks[3]?.answer(unlowered(9_000));
    await settle();
    expect(last()).toMatchObject({ used: 9_000, limit: null, window: null });
  });

  it("is not taken from the panel's own ask before the reply either", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.emit("get_context_usage", { type: "get_context_usage", detail: "summary" });
    fake.record(start("msg_1", 21_000));
    fake.emit("get_context_usage_response", unlowered(20_000));
    expect(last()).toMatchObject({ limit: null, window: null });

    fake.emit("get_context_usage", { type: "get_context_usage", detail: "summary" });
    fake.emit("get_context_usage_response", unlowered(21_000));
    expect(last()).toMatchObject({ limit: 967_000, window: 1_000_000 });
  });
});

describe("a model picked mid-session", () => {
  const picked = (fake: ReturnType<typeof fakeBus>) =>
    fake.emit("set_model_response", { type: "set_model_response" });

  /** On Opus with a saved 1M window, after a turn, with nothing left waiting. */
  async function onOpus(tables = SUMMARY) {
    const fake = fakeBus();
    const followed = follow(fake, tables);
    fake.launch("ch-1");
    fake.record({ type: "system", subtype: "init", model: "opus-id" });
    fake.record(start("msg_1", 50_000));
    fake.record(result);
    for (let i = 0; i < fake.asks.length; i++) {
      fake.asks[i]?.answer(about("opus-id", unlowered(50_000, "settings")));
      await settle();
    }
    expect(followed.last()).toMatchObject({ window: 1_000_000 });
    const before = fake.asks.length;
    return { fake, ...followed, next: (n = 0) => fake.asks[before + n], before };
  }

  it("shows the new model's window before any turn, and does not ask again at its init", async () => {
    const { fake, last, next, before } = await onOpus();
    picked(fake);
    expect(fake.asks).toHaveLength(before + 1);
    next()?.answer(about("small-id", answer(50_000, 167_000, 200_000)));
    await settle();
    expect(last()).toMatchObject({ limit: 167_000, window: 200_000 });

    fake.record({ type: "system", subtype: "init", model: "small-id" });
    expect(fake.asks).toHaveLength(before + 1);
    expect(last()).toMatchObject({ limit: 167_000, window: 200_000 });
  });

  it("gives no window for a model that may be lowered until that model has replied", async () => {
    const { fake, last, next } = await onOpus();
    picked(fake);
    next()?.answer(about("sonnet-id", unlowered(50_000)));
    await settle();
    expect(last()).toMatchObject({ limit: null, window: null });

    fake.record({ type: "system", subtype: "init", model: "sonnet-id" });
    fake.record(start("msg_2", 51_000));
    next(1)?.answer(about("sonnet-id", answer(51_000, 367_000, 400_000)));
    await settle();
    expect(last()).toMatchObject({ limit: 367_000, window: 400_000 });
  });

  it("does not take the rest of the old model's message for the new one's reply", async () => {
    const { fake, last, next, before } = await onOpus();
    picked(fake);
    next()?.answer(about("sonnet-id", unlowered(50_000)));
    await settle();
    fake.record({
      type: "assistant",
      message: { id: "msg_1", model: "opus-id", usage: { input_tokens: 50_000, output_tokens: 9 } },
    });
    expect(fake.asks).toHaveLength(before + 1);
    expect(last()).toMatchObject({ limit: null, window: null });

    fake.record(start("msg_2", 51_000));
    next(1)?.answer(about("sonnet-id", answer(51_000, 367_000, 400_000)));
    await settle();
    expect(last()).toMatchObject({ limit: 367_000, window: 400_000 });
  });

  it("settles when the new model replied while its first answer was on its way", async () => {
    const { fake, last, next } = await onOpus();
    picked(fake);
    fake.record(start("msg_2", 51_000));
    next()?.answer(about("sonnet-id", unlowered(50_000)));
    await settle();
    expect(last()).toMatchObject({ limit: null, window: null });
    next(1)?.answer(about("sonnet-id", unlowered(51_000)));
    await settle();
    expect(last()).toMatchObject({ limit: 967_000, window: 1_000_000 });
  });

  it("notices a change no pick was seen for, by the model the next answer names", async () => {
    const { fake, last, next } = await onOpus();
    fake.record(result);
    next()?.answer(about("sonnet-id", unlowered(50_000)));
    await settle();
    expect(last()).toMatchObject({ limit: null, window: null });
  });

  it("asks once for a pick where every ask counts tokens", async () => {
    const { fake, last, next, before } = await onOpus(FULL);
    picked(fake);
    next()?.answer(about("small-id", answer(50_000, 167_000, 200_000)));
    await settle();
    fake.record({ type: "system", subtype: "init", model: "small-id" });
    fake.record(start("msg_2", 51_000));
    fake.record(result);
    expect(fake.asks).toHaveLength(before + 1);
    expect(last()).toMatchObject({ limit: 167_000 });
  });
});

describe("how often it asks", () => {
  /** Answer every ask, including those an answer lets go, until none is waiting. */
  async function answerAll(fake: ReturnType<typeof fakeBus>): Promise<void> {
    let answered = 0;
    while (answered < fake.asks.length) {
      for (const pending of fake.asks.slice(answered)) pending.answer(answer(10_000));
      answered = fake.asks.length;
      await settle();
    }
  }

  it("asks for a summary after the first reading and at every turn's end, where the panel does", async () => {
    const fake = fakeBus();
    follow(fake, SUMMARY);
    fake.launch("ch-1");
    await answerAll(fake);
    expect(fake.asks.map((a) => a.fields)).toEqual([{ detail: "summary" }]);

    fake.record(start("msg_1", 50_000));
    expect(fake.asks).toHaveLength(2);
    await answerAll(fake);
    fake.record(start("msg_2", 60_000));
    expect(fake.asks).toHaveLength(2);

    fake.record(result);
    expect(fake.asks).toHaveLength(3);
    expect(fake.asks[2]?.fields).toEqual({ detail: "summary" });
  });

  it("asks after the first reading that follows a compaction or a model change", async () => {
    const fake = fakeBus();
    follow(fake, SUMMARY);
    fake.launch("ch-1");
    fake.record({ type: "system", subtype: "init", model: "opus" });
    fake.record(start("msg_1", 50_000));
    await answerAll(fake);
    const before = fake.asks.length;

    fake.record({ type: "system", subtype: "compact_boundary" });
    await answerAll(fake);
    fake.record(start("msg_2", 20_000));
    expect(fake.asks).toHaveLength(before + 2);
  });

  it("asks only at a start, a compaction and a model change where every ask counts tokens", async () => {
    const fake = fakeBus();
    follow(fake, FULL);
    fake.launch("ch-1");
    await answerAll(fake);
    fake.record(start("msg_1", 50_000));
    fake.record(result);
    expect(fake.asks).toHaveLength(1);
    expect(fake.asks[0]?.fields).toBeUndefined();
  });
});

describe("the panel's own asks", () => {
  const panelAsks = (fake: ReturnType<typeof fakeBus>) =>
    fake.emit("get_context_usage", { type: "get_context_usage", detail: "summary" });

  it("take the limit and window from its answer, and leave the count to the live readings", async () => {
    const fake = fakeBus();
    const { last, service } = follow(fake);
    fake.launch("ch-1");
    fake.asks[0]?.answer(answer(10_000, 967_000, 1_000_000));
    await settle();
    fake.record(start("msg_1", 50_000));

    panelAsks(fake);
    fake.emit("get_context_usage_response", answer(12_345, 367_000, 400_000));
    expect(last()).toMatchObject({ used: 50_001, limit: 367_000, window: 400_000 });
    expect(service.stats.heard).toBe(1);
  });

  it("drop an answer to an ask made on the channel before", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    panelAsks(fake);
    fake.launch("ch-2");
    fake.emit("get_context_usage_response", answer(12_345, 367_000, 400_000));
    expect(last()).toMatchObject({ limit: null, window: null });
  });

  it("ignore a reply no ask of the panel's is waiting for", () => {
    const fake = fakeBus();
    const { last } = follow(fake);
    fake.launch("ch-1");
    fake.emit("get_context_usage_response", answer(12_345, 367_000, 400_000));
    expect(last()).toMatchObject({ limit: null });
  });
});
