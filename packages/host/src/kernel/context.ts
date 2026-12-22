/**
 * How full the panel's session's context is, derived once for every plugin that asks (D121).
 *
 * Follows the panel's channel (`channel.ts`); a new one starts from nothing. Tapped on first use,
 * as the session and tool services are.
 *
 * The limit and the window are Claude Code's own answer to `get_context_usage`, to our ask or to
 * the panel's, where it has given one, and the panel's formula over the main model's window
 * otherwise. Where this version asks for a summary, which counts nothing with Anthropic's API, it
 * asks after every turn; otherwise only when a channel starts, after a compaction and when the
 * main model changes.
 *
 * An answer from before the model's first reply can state a window that reply will lower, so
 * neither is given until an ask made after it. A model picked in the panel is asked about as soon
 * as Claude Code has taken it, without waiting for a turn.
 */
import {
  type ContextAnswer,
  type ContextUsage,
  contextAnswer,
  contextReading,
  formulaLimit,
  type IdentifierTables,
  type MessageTokens,
  type ModelWindow,
  mergeTokens,
  UNKNOWN_USAGE,
} from "@rigline/plugin-api/internal";
import type { Bus } from "./bridge.ts";
import { followChannel } from "./channel.ts";

/** The one request the host asks, and its reply, both of which must be harvested (D120). */
const ASK = "get_context_usage";
const ASK_REPLY = "get_context_usage_response";
/** Sent once Claude Code has applied a model picked in the panel, and so can answer for it. */
const MODEL_PICKED = "set_model_response";
/** The panel's own asks awaiting a reply; each is answered within moments. */
const PANEL_ASKS_HELD = 8;

export interface ContextStats {
  readonly readings: number;
  readonly asked: number;
  readonly answered: number;
  /** Answers to the panel's own asks that a limit was taken from. */
  readonly heard: number;
  readonly canAsk: boolean;
  readonly limitFrom: "Claude Code" | "the panel's formula" | null;
}

export interface ContextService {
  /** Call `handler` now with the current usage and again on every change. Returns the removal. */
  subscribe(handler: (usage: ContextUsage) => void): () => void;
  readonly current: ContextUsage;
  readonly stats: ContextStats;
}

export function createContextService(
  bus: Bus,
  tables: Pick<IdentifierTables, "messageTypes" | "outboundFields">,
): ContextService {
  const canAsk = tables.messageTypes.includes(ASK) && tables.messageTypes.includes(ASK_REPLY);
  const summary = canAsk && (tables.outboundFields[ASK]?.includes("detail") ?? false);
  const handlers = new Set<(usage: ContextUsage) => void>();
  let tapped = false;

  let channel: string | null = null;
  let tokens: MessageTokens | null = null;
  let answeredUsed: number | null = null;
  let answered: Omit<ContextAnswer, "used" | "model"> | null = null;
  /** The main model has changed since the answer, which until the next one only caps the formula. */
  let superseded = false;
  let mainModel: string | null = null;
  let servedModel: string | null = null;
  let windows: Readonly<Record<string, ModelWindow>> = {};
  let stale = false;
  let wanted = false;
  /** Ask when the next message begins, since the request behind it may have moved the window. */
  let askOnReading = false;
  /** Messages begun on this channel, and how many had when the model last changed. */
  let messages = 0;
  let modelSince = 0;
  let lastMessage: string | null = null;
  let answeredModel: string | null = null;
  let asking = false;
  /** Where each of the panel's own asks went out, and after how many messages, oldest first. */
  const panelAsks: { readonly on: string | null; readonly after: number }[] = [];
  let readings = 0;
  let asked = 0;
  let answers = 0;
  let heard = 0;
  let usage = UNKNOWN_USAGE;

  function formula(): number | null {
    const window =
      (mainModel !== null ? windows[mainModel] : undefined) ??
      (servedModel !== null ? windows[servedModel] : undefined);
    return window ? formulaLimit(window) : null;
  }

  function limit(): number | null {
    // Nor the formula, which is over the same unlowered window.
    if (answered?.provisional) return null;
    const fallback = formula();
    if (answered === null || answered.limit === null) return fallback;
    if (!superseded || !answered.autoCompact || fallback === null) return answered.limit;
    return Math.min(fallback, answered.limit);
  }

  function publish(): void {
    const next: ContextUsage = {
      used: tokens !== null ? tokens.input + tokens.output : answeredUsed,
      limit: limit(),
      autoCompact: answered?.autoCompact ?? true,
      stale,
      window: answered === null || answered.provisional ? null : answered.window,
    };
    if (
      next.used === usage.used &&
      next.limit === usage.limit &&
      next.autoCompact === usage.autoCompact &&
      next.stale === usage.stale &&
      next.window === usage.window
    ) {
      return;
    }
    usage = next;
    // A copy: a handler may unsubscribe itself, which is what being disabled does.
    for (const handler of [...handlers]) handler(next);
  }

  /** `after` is how many messages had begun when the answer was asked for. */
  function take(answer: ContextAnswer, after: number): void {
    if (answer.model !== null) {
      if (answeredModel !== null && answer.model !== answeredModel) {
        modelSince = Math.max(modelSince, after);
        if (messages > modelSince) wanted ||= summary;
        else askOnReading = summary;
      }
      answeredModel = answer.model;
    }
    answered = {
      limit: answer.limit,
      autoCompact: answer.autoCompact,
      window: answer.window,
      provisional: answer.provisional && after <= modelSince,
    };
    superseded = false;
  }

  function ask(): void {
    if (!wanted || asking || !canAsk || channel === null) return;
    wanted = false;
    asking = true;
    asked++;
    const on = channel;
    const since = readings;
    const after = messages;
    void bus.ask(on, ASK, summary ? { detail: "summary" } : undefined).then((reply) => {
      asking = false;
      const answer = channel === on ? contextAnswer(reply) : null;
      if (answer !== null) {
        answers++;
        take(answer, after);
        // A reading that arrived while this was in flight is newer than the answer's count.
        if (readings === since && answer.used !== null) {
          tokens = null;
          answeredUsed = answer.used;
          stale = false;
        }
        publish();
      }
      ask();
    });
  }

  function start(next: string): void {
    channel = next;
    tokens = null;
    answeredUsed = null;
    answered = null;
    superseded = false;
    mainModel = null;
    servedModel = null;
    windows = {};
    stale = false;
    wanted = true;
    askOnReading = summary;
    messages = 0;
    modelSince = 0;
    lastMessage = null;
    answeredModel = null;
    publish();
    ask();
  }

  function record(payload: unknown): void {
    const reading = contextReading(payload);
    if (reading === null) return;
    switch (reading.kind) {
      case "tokens":
        readings++;
        tokens = mergeTokens(tokens, reading);
        if (reading.model !== null) servedModel = reading.model;
        stale = false;
        if (reading.messageId !== null && reading.messageId !== lastMessage) {
          lastMessage = reading.messageId;
          messages++;
          if (askOnReading) {
            askOnReading = false;
            wanted = true;
          }
        }
        break;
      case "result":
        if (Object.keys(reading.windows).length > 0) windows = reading.windows;
        if (summary) wanted = true;
        break;
      case "model":
        if (mainModel !== null && reading.model !== mainModel && reading.model !== answeredModel) {
          superseded = true;
          modelSince = messages;
          wanted = true;
          askOnReading = summary;
        }
        mainModel = reading.model;
        break;
      case "compacted":
        stale = true;
        wanted = true;
        askOnReading = summary;
        break;
    }
    publish();
    ask();
  }

  function modelPicked(): void {
    wanted = channel !== null;
    ask();
  }

  /**
   * The panel's ask and its reply, tapped as their own types: the envelopes would clone every
   * request and reply on the bus. Neither carries an id, so a reply belongs to the oldest ask.
   */
  function panelAsked(): void {
    panelAsks.push({ on: channel, after: messages });
    if (panelAsks.length > PANEL_ASKS_HELD) panelAsks.shift();
  }

  function panelAnswered(reply: unknown): void {
    const from = panelAsks.shift();
    if (from === undefined || channel === null || from.on !== channel) return;
    const answer = contextAnswer(reply);
    if (answer === null) return;
    heard++;
    // Only the limit: whether a live reading overtook the panel's ask cannot be told.
    take(answer, from.after);
    publish();
    ask();
  }

  function tap(): void {
    if (tapped) return;
    tapped = true;
    followChannel(bus, { start, record });
    bus.on(ASK, panelAsked);
    bus.on(ASK_REPLY, panelAnswered);
    bus.on(MODEL_PICKED, modelPicked);
  }

  return {
    subscribe(handler) {
      tap();
      handlers.add(handler);
      handler(usage);
      return () => void handlers.delete(handler);
    },
    get current() {
      return usage;
    },
    get stats(): ContextStats {
      return {
        readings,
        asked,
        answered: answers,
        heard,
        canAsk,
        limitFrom:
          limit() === null
            ? null
            : answered !== null && answered.limit !== null
              ? "Claude Code"
              : "the panel's formula",
      };
    },
  };
}
