/**
 * Sessions the HTTP server opens from what its callers send: one per caller, shared by every request of that
 * caller. The machinery of #139 (User Keys), used since #143 for EADTrust ID sign-in too; what identifies a
 * caller and how its session is opened are the subclass's.
 *
 * Only callers the platform has ACCEPTED take a place in the cache (code review 2026-12-16): the credential is
 * verified first and stored after, so a flood of made-up ones can neither evict real callers' sessions nor fill
 * memory. Maps are keyed by a hash, never by a credential.
 */
import { CredentialRejectedError, HumanActionRequiredError } from "./errors.js";
import { type AuthAdapter, AuthSession } from "./session.js";

/** Upper bound on accepted keys held at once (memory bound on a public server); least recently used goes first. */
const DEFAULT_MAX_KEYS = 1000;
/** An accepted key unused for this long is dropped; its next request simply exchanges it again. */
const DEFAULT_IDLE_MS = 24 * 3600_000;
/**
 * How long a 409 RequiredToAcceptNewLegalTexts is remembered: without it every request of such an account
 * (initialize, tools/list, each tools/call) cost two exchanges that could only answer 409 again.
 */
const HUMAN_ACTION_MEMORY_MS = 60_000;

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

interface Opened<A extends AuthAdapter> {
  session: AuthSession;
  adapter: A;
}

interface Entry<A extends AuthAdapter> extends Opened<A> {
  lastUsed: number;
}

export interface RemoteSessionsOptions {
  maxKeys?: number;
  idleMs?: number;
}

export class RemoteSessions<A extends AuthAdapter = AuthAdapter> {
  /** Accepted keys only. Insertion order = least recently used first (every use moves its entry to the end). */
  private readonly accepted = new Map<string, Entry<A>>();
  /** First exchanges in flight, so a burst with a new key shares one. Bounded like `accepted`. */
  private readonly pending = new Map<string, Opened<A>>();
  private readonly humanAction = new Map<
    string,
    { err: HumanActionRequiredError; until: number }
  >();
  private readonly maxKeys: number;
  private readonly idleMs: number;

  constructor(opts: RemoteSessionsOptions = {}) {
    this.maxKeys = opts.maxKeys ?? DEFAULT_MAX_KEYS;
    this.idleMs = opts.idleMs ?? DEFAULT_IDLE_MS;
  }

  /**
   * The verified session for this caller. Throws CredentialRejectedError when the platform refuses the key, and
   * any other error when it could not be asked. A key whose account must first accept new legal texts gets a
   * session that reports exactly that on every call (the platform checks legal texts only after it has
   * accepted the key, so the caller is who it says).
   */
  protected async openFor(
    id: string,
    makeAdapter: () => A,
    /** Hands a caller's existing adapter what this request brought (a renewed token). */
    update?: (adapter: A) => void,
  ): Promise<AuthSession> {
    const now = Date.now();
    this.dropIdle(now);

    const known = this.accepted.get(id);
    if (known) {
      update?.(known.adapter);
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

    let opened = this.pending.get(id);
    if (opened) {
      update?.(opened.adapter);
    } else {
      const adapter = makeAdapter();
      opened = { adapter, session: this.newSession(id, adapter) };
      if (this.pending.size < this.maxKeys) this.pending.set(id, opened);
    }
    const { session, adapter } = opened;
    try {
      await session.getToken();
    } catch (err) {
      if (err instanceof HumanActionRequiredError) return this.rememberHumanAction(id, err, now);
      throw err;
    } finally {
      if (this.pending.get(id) === opened) this.pending.delete(id);
    }

    // Accepted: only now does the key take a place in the cache. Concurrent openers of the same new key
    // shared one session above; the first to get here stores it and the others find it stored.
    const stored = this.accepted.get(id);
    if (stored) return stored.session;
    this.accepted.set(id, { session, adapter, lastUsed: now });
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

  private newSession(id: string, adapter: A): AuthSession {
    const session: AuthSession = new RemoteKeySession(adapter, () => {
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
