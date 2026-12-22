/**
 * User-key auth adapter (Epic E14).
 * POST /user-keys/session { key } → { jwt } (sessionType "UserKey", ~24 h).
 *
 * A long-lived user key (issued out-of-band, ~12 months) is exchanged for a
 * short-lived session JWT. Refresh = re-exchange the key (no interactive step).
 * The AuthSession wrapper handles caching, proactive refresh, and 401 retry.
 */
import { CredentialRejectedError, HumanActionRequiredError } from "./errors.js";
import type { AuthAdapter, AuthContext } from "./session.js";

export interface UserKeyConfig {
  baseUrl: string;
  userKey: string;
  /**
   * How errors name the key's origin (#139). Default `MCP_AUTH_USER_KEY` (the server's own key, stdio and
   * local HTTP). The remote-mode sessions pass the caller's header instead, so a refused key is never
   * blamed on a server variable the caller cannot see.
   */
  keyLabel?: string;
}

/** Upper bound on an auth exchange. Without it a hung endpoint blocks every caller. */
const AUTH_TIMEOUT_MS = 15_000;

export class UserKeyAdapter implements AuthAdapter {
  private readonly keyLabel: string;

  constructor(private readonly config: UserKeyConfig) {
    this.keyLabel = config.keyLabel ?? "MCP_AUTH_USER_KEY";
  }

  async login(): Promise<AuthContext> {
    const baseUrl = this.config.baseUrl.replace(/\/+$/, "");
    const res = await fetch(`${baseUrl}/user-keys/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The key goes in the BODY (not a Bearer header). 307/308 preserve method AND
      // body, and cross-origin redirect protection only strips headers — so a
      // redirect here would replay the long-lived key to another origin.
      redirect: "manual",
      signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
      body: JSON.stringify({ key: this.config.userKey }),
    });

    // With redirect:"manual" a 3xx is no longer followed, so name it for what it is
    // instead of blaming the credential.
    if (res.status === 0 || (res.status >= 300 && res.status < 400)) {
      throw new Error(
        "MCP_API_BASE_URL redirected the credential exchange (HTTP " +
          `${res.status}). Point MCP_API_BASE_URL at the API root directly — a redirect ` +
          "would replay the user key to another origin, so it is never followed.",
      );
    }

    if (!res.ok) {
      // 409 RequiredToAcceptNewLegalTexts (g-certius-back): the key is fine, but the account must accept new
      // legal texts in the web app first. No retry and no other key will help — only a person can.
      if (res.status === 409) {
        const body = (await res.json().catch(() => undefined)) as
          | { code?: string; info?: { pendingLegalTextCodes?: unknown } }
          | undefined;
        const err = legalTextsError(body, `the account behind ${this.keyLabel}`);
        if (err) throw err;
      }
      // g-certius-back (origin/pro, user-key.strategy.ts) answers 401 to every bad, expired or revoked key.
      // A refusal is final for this key: CredentialRejectedError tells AuthSession not to retry it.
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw new CredentialRejectedError(
          `${this.keyLabel} rejected by /user-keys/session: HTTP ${res.status}`,
          res.status,
        );
      }
      throw new Error(
        `${this.keyLabel} could not be exchanged at /user-keys/session: HTTP ${res.status}`,
      );
    }

    // Never let the parser's own error escape: on this endpoint the input it would
    // quote is the token payload.
    let body: { jwt?: string; token?: string };
    try {
      body = (await res.json()) as { jwt?: string; token?: string };
    } catch {
      throw new Error("/user-keys/session returned a body that is not valid JSON");
    }

    const token = body.jwt ?? body.token;
    if (!token) throw new Error("/user-keys/session response missing jwt field");

    return { token, expiresAt: jwtExpiryMs(token) };
  }

  async refresh(_current: AuthContext): Promise<AuthContext> {
    // The user key is long-lived; refresh = exchange it again for a fresh session JWT.
    return this.login();
  }
}

/** The platform's 409 RequiredToAcceptNewLegalTexts as what a person has to do; undefined for any other answer. */
export function legalTextsError(
  body: { code?: unknown; info?: unknown } | undefined,
  who: string,
): HumanActionRequiredError | undefined {
  if (body?.code !== "RequiredToAcceptNewLegalTexts") return undefined;
  const pending = (body.info as { pendingLegalTextCodes?: unknown } | undefined)
    ?.pendingLegalTextCodes;
  const codes = Array.isArray(pending)
    ? pending.filter((c): c is string => typeof c === "string")
    : [];
  const which = codes.length ? ` (${codes.join(", ")})` : "";
  return new HumanActionRequiredError(
    `The platform requires ${who} to accept new legal texts${which} before any session can open.`,
    "Only a person can do this: sign in to the platform's web app with that account and accept the new legal texts, then call again. Retrying, or changing the key, will not help — tell your user.",
  );
}

const FALLBACK_TTL_MS = 23 * 3600_000;
/** Anything claiming to outlive this is not a session token — treat it as unparseable. */
const MAX_TTL_MS = 7 * 24 * 3600_000;

/**
 * Read the JWT `exp` (seconds) as epoch ms; fall back to now + 23 h if absent,
 * unparseable, or outside a plausible range.
 *
 * The range check is not paranoia (retro review 2026-09-02): the value was
 * previously returned verbatim, so a container clock ahead of the issuer made
 * every freshly minted token look already-expired — one key exchange per tool
 * call, silently, until the key got rate-limited — and an `exp` emitted in
 * milliseconds landed in the year 56000, so the token was never refreshed and
 * `new Date(expiresAt)` threw RangeError downstream.
 */
export function jwtExpiryMs(jwt: string): number {
  const now = Date.now();
  const fallback = now + FALLBACK_TTL_MS;
  const parts = jwt.split(".");
  if (parts.length < 2 || !parts[1]) return fallback;

  let exp: unknown;
  try {
    ({ exp } = JSON.parse(Buffer.from(parts[1], "base64").toString("utf-8")) as { exp?: unknown });
  } catch {
    return fallback;
  }
  if (typeof exp !== "number" || !Number.isFinite(exp)) return fallback;

  const expiresAt = exp * 1000;
  // A token cannot genuinely be expired at the moment it was issued: that is clock
  // skew, and our own assumption is the better bet.
  if (expiresAt <= now) return fallback;
  if (expiresAt > now + MAX_TTL_MS) return fallback;
  return expiresAt;
}
