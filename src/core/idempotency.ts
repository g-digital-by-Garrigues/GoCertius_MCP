/**
 * Idempotency LRU with per-tool windows (E3-06, FR-E-008, NFR-R-004).
 *
 * - Default 60s window for sync tools.
 * - Tools can declare idempotencyWindowSeconds: 86400 for 24h (pollable).
 * - LRU bounded at MAX_ENTRIES entries.
 * - Idempotency key auto-generated from (toolName, normalizedInput).
 * - Replay within window returns cached result without calling upstream.
 * - A write drops its caller's earlier results of the short window (noteWrite): they may no longer be true.
 */

import { createHash } from "node:crypto";
import { LRUCache } from "lru-cache";

export const DEFAULT_WINDOW_SECONDS = 60;

/**
 * Deterministic JSON for keys: object keys sorted at EVERY level, array order kept.
 *
 * The keys used to be built with `JSON.stringify(input, Object.keys(input).sort())`. A replacer ARRAY
 * filters keys at every nesting level, so a nested field whose name was not also a top-level key
 * vanished: `{ page: { number: 2 } }` normalised to `{"page":{}}`, the same as page 1. Different calls
 * then shared one cache entry (code review of E22 PR 3, 2026-11-26). For a flat input this produces
 * exactly the string the old code did, so existing flat keys do not change.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value)) ?? "undefined";
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    // Plain objects only: Dates, Buffers and the like serialise through their own toJSON.
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(value).sort()) {
        out[k] = sortKeysDeep((value as Record<string, unknown>)[k]);
      }
      return out;
    }
  }
  return value;
}
export const MAX_ENTRIES = 10_000;

interface CacheEntry<T> {
  result: T;
  savedAt: number;
  expiresAt: number;
  /** Set on results a later write of the same caller makes out of date. */
  caller?: string;
  order: number;
}

export class IdempotencyCache<T = unknown> {
  private readonly lru: LRUCache<string, CacheEntry<T>>;
  /** Per caller, when its latest finished write began, in the order of everything stored here. */
  private readonly lastWrite: LRUCache<string, number>;
  private order = 0;

  constructor(maxEntries = MAX_ENTRIES) {
    this.lru = new LRUCache({ max: maxEntries });
    this.lastWrite = new LRUCache({ max: maxEntries });
  }

  /** Call it when a write begins, and give noteWrite what it returns. */
  beginWrite(): number {
    return ++this.order;
  }

  /**
   * A write of this caller, begun at `began`, has changed something, or may have: its results of the short window (up to
   * DEFAULT_WINDOW_SECONDS) no longer answer anything. Renaming to A, to B and to A again has to run three
   * times. Longer windows are not touched: they are there so that a sending or a seal never runs twice.
   * Nor is a result saved after the write began: the two ran at once, and a write that takes minutes in the
   * background must not make the retry of a call that has just been answered run again.
   */
  noteWrite(caller: string, began: number): void {
    this.lastWrite.set(caller, Math.max(began, this.lastWrite.get(caller) ?? 0));
  }

  /** AC3: Compute idempotency key from tool name + normalized input */
  static computeKey(toolName: string, input: unknown): string {
    const normalized = canonicalJson(input);
    return createHash("sha256").update(`${toolName}:${normalized}`).digest("hex").slice(0, 32);
  }

  /** AC4: Return cached result if still within window */
  get(toolName: string, key: string): T | undefined {
    return this.find(toolName, key)?.result;
  }

  /** As `get`, with the time the result was stored. */
  find(toolName: string, key: string): { result: T; savedAt: number } | undefined {
    const cacheKey = `${toolName}:${key}`;
    const entry = this.lru.get(cacheKey);
    if (!entry) return undefined;
    const outOfDate =
      entry.caller !== undefined && entry.order < (this.lastWrite.get(entry.caller) ?? 0);
    if (outOfDate || Date.now() > entry.expiresAt) {
      this.lru.delete(cacheKey);
      return undefined;
    }
    return entry;
  }

  /** Store result with window-specific TTL. `caller`: whose later writes make it out of date (see noteWrite). */
  set(
    toolName: string,
    key: string,
    result: T,
    windowSeconds = DEFAULT_WINDOW_SECONDS,
    caller?: string,
  ): void {
    // A zero (or negative) window means "never cache": storing it would still answer a call that arrives
    // in the same millisecond, because get() only expires entries strictly after expiresAt.
    if (windowSeconds <= 0) return;
    const cacheKey = `${toolName}:${key}`;
    this.lru.set(cacheKey, {
      result,
      savedAt: Date.now(),
      expiresAt: Date.now() + windowSeconds * 1000,
      order: ++this.order,
      ...(caller !== undefined && windowSeconds <= DEFAULT_WINDOW_SECONDS ? { caller } : {}),
    });
  }

  /** Forget an entry, so the next identical call runs again instead of being answered from here. */
  delete(toolName: string, key: string): void {
    this.lru.delete(`${toolName}:${key}`);
  }

  get size(): number {
    return this.lru.size;
  }
}

/**
 * ADR-A4-shaped idempotency key: `<pkg>/<version>/<tool>/<sha256(input)>`.
 * Exposed to tools via ToolContext.getIdempotencyKey() (Story 4.5) — distinct from the
 * internal LRU cache key above (IdempotencyCache.computeKey), which stays unchanged for
 * cache-dedup correctness. This is a full (untruncated) sha256 hex digest, matching the
 * ADR's documented format literally.
 */
export function buildIdempotencyKeyHeader(
  pkg: string,
  version: string,
  toolName: string,
  input: unknown,
): string {
  const normalized = canonicalJson(input);
  const hash = createHash("sha256").update(normalized).digest("hex");
  return `${pkg}/${version}/${toolName}/${hash}`;
}

export const idempotencyCache = new IdempotencyCache();
