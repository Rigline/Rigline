/**
 * When the panel's session's prompt cache lapses, as the panel's own record says, and whether the
 * settings a request is sent with have moved since it was written (D152 as amended).
 *
 * The session is found above the footer spacer on each commit, as the models service finds it, and
 * followed through its signals. Every member read is asserted at harvest by the panel-session layer
 * (P1). Tapped on first use, as the other services are.
 */
import {
  type CacheSettings,
  changedSettings,
  type FiberLike,
  type ModelEntry,
  modelStateOf,
  panelCacheRecord,
  type PromptCache,
  sameCache,
  UNKNOWN_CACHE,
} from "@rigline/plugin-api/internal";
import type { ReactBridge } from "./bridge.ts";
import {
  configOf,
  findSession,
  isSignal,
  type PanelSession,
  type Signal,
  sessionOfProps,
} from "./models.ts";

/** The members of the panel's session this reads beyond the model capabilities'. */
interface CacheSession extends PanelSession {
  readonly promptCacheRecord: Signal;
  readonly fastModeState: Signal;
  readonly thinkingLevelOverride: Signal;
}

function cacheSessionOfProps(props: unknown): CacheSession | null {
  const session = sessionOfProps(props) as Partial<CacheSession> | null;
  return session !== null &&
    isSignal(session.promptCacheRecord) &&
    isSignal(session.fastModeState) &&
    isSignal(session.thinkingLevelOverride)
    ? (session as CacheSession)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

const ONE_MILLION = "[1m]";

/** The model a request goes to, with the 1M suffix where the alias still carries it. */
function modelOf(entry: ModelEntry | null): string | null {
  if (entry === null) return null;
  const model = entry.resolvedModel ?? entry.value;
  return entry.value.endsWith(ONE_MILLION) && !model.endsWith(ONE_MILLION)
    ? model + ONE_MILLION
    : model;
}

/** The settings the next request will be sent with, as the panel's own controls hold them. */
function settingsOf(session: CacheSession): CacheSettings {
  const state = modelStateOf(
    configOf(session),
    text(session.modelSelection.value),
    text(session.effortLevel.value),
  );
  const takesThinking = state.current !== null && !state.current.supportsEffort;
  return {
    model: modelOf(state.current),
    effort: state.effort,
    thinking: takesThinking ? text(session.thinkingLevelOverride.value) : null,
    fastMode: text(session.fastModeState.value),
  };
}

export interface CacheStats {
  /** Sessions found, counting each new one. */
  readonly sessions: number;
  /** Replies the panel's record has moved to. */
  readonly replies: number;
}

export interface CacheService {
  /** Call `handler` now with the current cache and again on every change. Returns the removal. */
  subscribe(handler: (cache: PromptCache) => void): () => void;
  readonly current: PromptCache;
  readonly stats: CacheStats;
}

export interface CacheOptions {
  readonly react: Pick<ReactBridge, "onCommit" | "fiberFor">;
  /** The composer footer's spacer, which the session is found above, or null where it is not. */
  readonly spacer: () => Element | null;
  /** A fault in a handler, which must never reach the panel's own signals. */
  readonly fail: (reason: string) => void;
}

export function createCacheService(options: CacheOptions): CacheService {
  const { react, spacer, fail } = options;
  const handlers = new Set<(cache: PromptCache) => void>();
  let tapped = false;
  let session: CacheSession | null = null;
  let unfollow: (() => void)[] = [];
  /** The reply the record rests on, and the settings live when it arrived. */
  let written: { readonly messageId: string | null; readonly settings: CacheSettings } | null =
    null;
  let sessions = 0;
  let replies = 0;
  let cache = UNKNOWN_CACHE;
  let scheduled = false;

  function read(from: CacheSession): PromptCache {
    // Our own derivation from the conversation records, before this read the panel's: 1ac7f01.
    const record = panelCacheRecord(from.promptCacheRecord.value);
    if (record === null) {
      written = null;
      return UNKNOWN_CACHE;
    }
    const live = settingsOf(from);
    const at =
      written !== null && written.messageId === record.messageId
        ? written
        : { messageId: record.messageId, settings: live };
    if (at !== written) {
      replies++;
      written = at;
    }
    return {
      expiresAt: record.expiresAt,
      ttl: record.ttl,
      compacted: record.compacted,
      changed: changedSettings(at.settings, live),
    };
  }

  function publish(): void {
    const next = session === null ? UNKNOWN_CACHE : read(session);
    if (sameCache(next, cache)) return;
    cache = next;
    // A copy: a handler may unsubscribe itself, which is what being disabled does.
    for (const handler of [...handlers]) {
      try {
        handler(next);
      } catch (e) {
        fail(`a prompt cache handler threw: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** Publish once the panel's own update has finished, as the models service does. */
  function schedule(): void {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      publish();
    });
  }

  function adopt(next: CacheSession): void {
    if (next === session) return;
    for (const stop of unfollow) stop();
    session = next;
    sessions++;
    written = null;
    const config = isSignal(next.drawnClaudeConfig) ? next.drawnClaudeConfig : next.claudeConfig;
    unfollow = [
      next.promptCacheRecord,
      next.modelSelection,
      next.effortLevel,
      config,
      next.fastModeState,
      next.thinkingLevelOverride,
    ].map((signal) => signal.subscribe(schedule));
    publish();
  }

  function find(): void {
    const element = spacer();
    if (element === null) return;
    const found = findSession(react.fiberFor(element) as FiberLike | null, cacheSessionOfProps);
    // None found keeps the last: the footer comes and goes with the views, the session does not.
    if (found !== null) adopt(found);
  }

  function tap(): void {
    if (tapped) return;
    tapped = true;
    react.onCommit(find);
    find();
  }

  return {
    subscribe(handler) {
      tap();
      handlers.add(handler);
      handler(cache);
      return () => void handlers.delete(handler);
    },
    get current() {
      return cache;
    },
    get stats(): CacheStats {
      return { sessions, replies };
    },
  };
}
