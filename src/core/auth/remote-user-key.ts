/**
 * Remote-mode User Key sessions (#139 — GoCertius and EAD Enterprise Suite only; EAD Factory has no user keys).
 *
 * In HTTP mode a caller may send its own User Key as `Authorization: Bearer <User Key>`. The platform accepts a
 * key in one place only — the BODY of `POST /user-keys/session` (g-certius-back, origin/pro,
 * user-key.strategy.ts); every other endpoint takes the session JWT that exchange returns. So the server
 * exchanges the key and runs the caller's request on that session.
 *
 * One `AuthSession` per key, shared by every request that carries it: the same machinery the server uses for
 * its own MCP_AUTH_USER_KEY, so the session is cached until it is about to expire, a burst of requests shares
 * one exchange (single-flight), and an upstream 401 re-exchanges once (`refreshAfter401`).
 *
 * Only keys the platform has ACCEPTED take a place in the cache (code review 2026-12-16): a key is verified
 * first and stored after, so a flood of made-up keys can neither evict real callers' sessions nor fill memory.
 * A refused key is forgotten at once, so its next request is exchanged again and gets its 401 from the
 * transport. Remote sessions try each exchange ONCE — the transport answers 503 and the client retries — so an
 * unknown key never costs the platform more than one call.
 *
 * Maps are keyed by a SHA-256 of the key, never the key itself; the key lives only inside its adapter, because
 * re-exchanging it is the whole point. Neither the key nor its hash is ever logged.
 */
import { createHash } from "node:crypto";
import { CredentialRejectedError, HumanActionRequiredError } from "./errors.js";
import { type AuthAdapter, AuthSession } from "./session.js";
import { UserKeyAdapter } from "./user-key.js";

/** How errors name a key that came from the caller's header rather than the server environment. */
export const HEADER_USER_KEY_LABEL = "The User Key in Authorization: Bearer";

/** Upper bound on accepted keys held at once (memory bound on a public server); least recently used goes first. */
const DEFAULT_MAX_KEYS = 1000;
/** An accepted key unused for this long is dropped; its next request simply exchanges it again. */
const DEFAULT_IDLE_MS = 24 * 3600_000;
/**
 * How long a 409 RequiredToAcceptNewLegalTexts is remembered: without it every request of such an account
 * (initialize, tools/list, each tools/call) cost two exchanges that could only answer 409 again.
 */
const HUMAN_ACTION_MEMORY_MS = 60_000;

/** SHA-256 of a credential — the only form in which the server keys, compares or scopes it. */
export function credentialHash(credential: string): string {
  return createHash("sha256").update(credential).digest("hex");
}

/** An AuthSession that tells its owner when the platform refuses its key. */
class RemoteKeySession extends AuthSession {
  constructor(
    adapter: AuthAdapter,
    private readonly onRejected: () => void,
  ) {
    super(adapter, { loginAttempts: 1 });
  }

  override async getToken(): Promise<string> {
    try {
      return await super.getToken();
    } catch (err) {
      if (err instanceof CredentialRejectedError) this.onRejected();
      throw err;
    }
  }

  override async refreshAfter401(): Promise<string> {
    try {
      return await super.refreshAfter401();
    } catch (err) {
      if (err instanceof CredentialRejectedError) this.onRejected();
      throw err;
    }
  }
}

/** A session that answers every call with the person-must-act error, without asking the platform again. */
function humanActionSession(err: HumanActionRequiredError): AuthSession {
  return new AuthSession({ login: () => Promise.reject(err), refresh: () => Promise.reject(err) });
}

interface Entry {
  session: AuthSession;
  lastUsed: number;
}

export interface RemoteUserKeySessionsOptions {
  maxKeys?: number;
  idleMs?: number;
  /** Test seam: builds the adapter for a key (default: UserKeyAdapter against `baseUrl`). */
  adapterFor?: (userKey: string) => AuthAdapter;
}

export class RemoteUserKeySessions {
  /** Accepted keys only. Insertion order = least recently used first (every use moves its entry to the end). */
  private readonly accepted = new Map<string, Entry>();
  /** First exchanges in flight, so a burst with a new key shares one. Bounded like `accepted`. */
  private readonly pending = new Map<string, AuthSession>();
  private readonly humanAction = new Map<
    string,
    { err: HumanActionRequiredError; until: number }
  >();
  private readonly maxKeys: number;
  private readonly idleMs: number;
  private readonly adapterFor: (userKey: string) => AuthAdapter;

  constructor(baseUrl: string, opts: RemoteUserKeySessionsOptions = {}) {
    this.maxKeys = opts.maxKeys ?? DEFAULT_MAX_KEYS;
    this.idleMs = opts.idleMs ?? DEFAULT_IDLE_MS;
    this.adapterFor =
      opts.adapterFor ??
      ((userKey) => new UserKeyAdapter({ baseUrl, userKey, keyLabel: HEADER_USER_KEY_LABEL }));
  }

  /**
   * The verified session for this key. Throws CredentialRejectedError when the platform refuses the key, and
   * any other error when it could not be asked. A key whose account must first accept new legal texts gets a
   * session that reports exactly that on every call (the platform checks legal texts only after it has
   * accepted the key, so the caller is who it says).
   */
  async open(userKey: string): Promise<AuthSession> {
    const id = credentialHash(userKey);
    const now = Date.now();
    this.dropIdle(now);

    const known = this.accepted.get(id);
    if (known) {
      this.accepted.delete(id);
      known.lastUsed = now;
      this.accepted.set(id, known);
      // Cached: no call. Near expiry: renews. Refused (key revoked since): forgotten, and this throws.
      try {
        await known.session.getToken();
        return known.session;
      } catch (err) {
        // New legal texts published since the key was accepted (review of 1343c13): the renewal answers
        // 409. Same as for a new key — the person must act — not "platform unavailable" on every request.
        if (err instanceof HumanActionRequiredError) {
          if (this.accepted.get(id) === known) this.accepted.delete(id);
          return this.rememberHumanAction(id, err, now);
        }
        throw err;
      }
    }

    const blocked = this.humanAction.get(id);
    if (blocked && blocked.until > now) return humanActionSession(blocked.err);
    if (blocked) this.humanAction.delete(id);

    let session = this.pending.get(id);
    if (!session) {
      session = this.newSession(id, userKey);
      if (this.pending.size < this.maxKeys) this.pending.set(id, session);
    }
    try {
      await session.getToken();
    } catch (err) {
      if (err instanceof HumanActionRequiredError) return this.rememberHumanAction(id, err, now);
      throw err;
    } finally {
      if (this.pending.get(id) === session) this.pending.delete(id);
    }

    // Accepted: only now does the key take a place in the cache. Concurrent openers of the same new key
    // shared one session above; the first to get here stores it and the others find it stored.
    const stored = this.accepted.get(id);
    if (stored) return stored.session;
    this.accepted.set(id, { session, lastUsed: now });
    for (const oldest of this.accepted.keys()) {
      if (this.accepted.size <= this.maxKeys) break;
      this.accepted.delete(oldest);
    }
    return session;
  }

  /** Number of accepted keys held (tests and diagnostics). */
  get size(): number {
    return this.accepted.size;
  }

  private rememberHumanAction(id: string, err: HumanActionRequiredError, now: number): AuthSession {
    this.humanAction.delete(id);
    this.humanAction.set(id, { err, until: now + HUMAN_ACTION_MEMORY_MS });
    for (const oldest of this.humanAction.keys()) {
      if (this.humanAction.size <= this.maxKeys) break;
      this.humanAction.delete(oldest);
    }
    return humanActionSession(err);
  }

  private newSession(id: string, userKey: string): AuthSession {
    const session: AuthSession = new RemoteKeySession(this.adapterFor(userKey), () => {
      // Only this session: a newer one for the same key may already have replaced it.
      if (this.accepted.get(id)?.session === session) this.accepted.delete(id);
    });
    return session;
  }

  private dropIdle(now: number): void {
    for (const [id, entry] of this.accepted) {
      if (now - entry.lastUsed <= this.idleMs) break;
      this.accepted.delete(id);
    }
  }
}
