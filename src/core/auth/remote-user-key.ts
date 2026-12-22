/**
 * Remote-mode User Key sessions (#139 — GoCertius and EAD Enterprise Suite only; EAD Factory has no user keys).
 *
 * In HTTP mode a caller may send its own User Key as `Authorization: Bearer <User Key>`, or alone there or in
 * `X-API-Key` (#146); from here on it makes no difference how it came. The platform accepts a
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
import { RemoteSessions, type RemoteSessionsOptions } from "./remote-sessions.js";
import type { AuthAdapter, AuthSession } from "./session.js";
import { UserKeyAdapter } from "./user-key.js";

/** How errors name a key that came from the caller's header rather than the server environment. */
export const HEADER_USER_KEY_LABEL = "The User Key your MCP client sends";

/** SHA-256 of a credential — the only form in which the server keys, compares or scopes it. */
export function credentialHash(credential: string): string {
  return createHash("sha256").update(credential).digest("hex");
}

export interface RemoteUserKeySessionsOptions extends RemoteSessionsOptions {
  /** Test seam: builds the adapter for a key (default: UserKeyAdapter against `baseUrl`). */
  adapterFor?: (userKey: string) => AuthAdapter;
}

export class RemoteUserKeySessions extends RemoteSessions {
  private readonly adapterFor: (userKey: string) => AuthAdapter;

  constructor(baseUrl: string, opts: RemoteUserKeySessionsOptions = {}) {
    super(opts);
    this.adapterFor =
      opts.adapterFor ??
      ((userKey) => new UserKeyAdapter({ baseUrl, userKey, keyLabel: HEADER_USER_KEY_LABEL }));
  }

  /** The verified session for this key (see `openFor`). Throws CredentialRejectedError when it is refused. */
  open(userKey: string): Promise<AuthSession> {
    return this.openFor(credentialHash(userKey), () => this.adapterFor(userKey));
  }
}
