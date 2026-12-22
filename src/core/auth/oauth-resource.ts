/**
 * Sign-in with EADTrust ID on a hosted server (#143 — GoCertius and EAD Enterprise Suite, HTTP mode, opt-in).
 *
 * With the MCP_OAUTH_* variables set, the server is an OAuth 2.1 protected resource: a caller may send an
 * EADTrust ID access token instead of its User Key. Unset, none of this runs.
 *
 *   1. The token is verified here: signature (EADTrust ID's JWKS), issuer, expiry, and audience = this
 *      server's own public URL. A token issued for anything else is refused.
 *   2. It is never sent on to the platform (the MCP specification forbids it). The server exchanges it at
 *      EADTrust ID (RFC 8693), with its own client secret, for a token meant for the platform's application.
 *      Only a deployment that holds that secret can do this, so somebody else's copy of the server cannot.
 *   3. That second token opens a platform session at `POST /eadtrust-id/session` (g-certius-back, origin/pro).
 *
 * The session belongs to the PERSON (`iss` + `sub`), not to the token: EADTrust ID's access tokens last five
 * minutes, and a caller must keep its tasks and its session when its client renews one.
 *
 * No token, received or exchanged, is ever logged or quoted in an error.
 */
import {
  constants,
  createHash,
  createPublicKey,
  type JsonWebKeyInput,
  type KeyObject,
  verify,
} from "node:crypto";
import { createLogger } from "../logger.js";
import { AuthConfigError, type AuthEnv } from "./detect.js";
import { CredentialRejectedError, HumanActionRequiredError } from "./errors.js";
import { RemoteSessions, type RemoteSessionsOptions } from "./remote-sessions.js";
import type { AuthAdapter, AuthContext, AuthSession } from "./session.js";
import { jwtExpiryMs, legalTextsError } from "./user-key.js";

const log = createLogger();

/** How errors name the caller's credential. */
const TOKEN_LABEL = "The EADTrust ID access token in Authorization: Bearer";
const TIMEOUT_MS = 15_000;
/** Tolerated clock difference with EADTrust ID. */
const CLOCK_SKEW_S = 30;
/** Signing keys older than this are read again, while requests go on with the ones held. */
const JWKS_MAX_AGE_MS = 10 * 60_000;
/** Older than this they are not used any more: a retired key stops being accepted, whatever happens. */
const JWKS_HARD_LIMIT_MS = 60 * 60_000;
/** While EADTrust ID does not answer, how long until the keys are asked for again. */
const JWKS_RETRY_MS = 30_000;
/** An unknown key id makes the server read the keys again, at most this often. */
const JWKS_MIN_REFRESH_MS = 5_000;

export interface OAuthResourceConfig {
  /** EADTrust ID's issuer, exactly as its tokens carry it in `iss`. */
  issuer: string;
  /** This server's public MCP URL: the `resource` it announces and the audience it requires. */
  resourceUrl: string;
  /** This server's own confidential client at EADTrust ID, for the exchange. */
  clientId: string;
  clientSecret: string;
  /** The client id of the platform's application: the audience asked for in the exchange. */
  platformAudience: string;
}

const VARIABLES = {
  issuer: "MCP_OAUTH_ISSUER",
  resourceUrl: "MCP_OAUTH_RESOURCE_URL",
  clientId: "MCP_OAUTH_CLIENT_ID",
  clientSecret: "MCP_OAUTH_CLIENT_SECRET",
  platformAudience: "MCP_OAUTH_PLATFORM_AUDIENCE",
} as const;

/** https, or http on the machine itself (tests, local trials). */
function assertSecureUrl(value: string, name: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AuthConfigError(`${name} is not a valid URL.`);
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new AuthConfigError(`${name} must be an https URL.`);
  }
  return url;
}

/**
 * The configuration, or null when none of the variables is set. A partial one refuses to start: half of it
 * would come up as a User-Key-only server, and nobody would know why sign-in does not work.
 */
export function readOAuthResourceConfig(
  env: AuthEnv = process.env as AuthEnv,
): OAuthResourceConfig | null {
  const read = (name: string) => (env as Record<string, string | undefined>)[name]?.trim() ?? "";
  const entries = Object.entries(VARIABLES).map(([key, name]) => [key, name, read(name)] as const);
  if (entries.every(([, , value]) => value === "")) return null;
  const missing = entries.filter(([, , value]) => value === "").map(([, name]) => name);
  if (missing.length > 0) {
    throw new AuthConfigError(
      `Sign-in with EADTrust ID is only partly configured: ${missing.join(", ")} not set. ` +
        "Set all the MCP_OAUTH_* variables, or none of them (User Key only).",
    );
  }
  const config = Object.fromEntries(
    entries.map(([key, , value]) => [key, value]),
  ) as unknown as OAuthResourceConfig;
  assertSecureUrl(config.issuer, VARIABLES.issuer);
  const resource = assertSecureUrl(config.resourceUrl, VARIABLES.resourceUrl);
  if (resource.hash || resource.search) {
    throw new AuthConfigError(`${VARIABLES.resourceUrl} must have no query and no fragment.`);
  }
  return config;
}

const WELL_KNOWN = "/.well-known/oauth-protected-resource";

/** The protected-resource metadata (RFC 9728): its document, its URL and the paths it is served on. */
export function protectedResourceMetadata(config: OAuthResourceConfig): {
  url: string;
  paths: string[];
  document: object;
} {
  const resource = new URL(config.resourceUrl);
  // RFC 9728 §3.1: the resource's own path goes after the well-known one.
  const suffixed = `${WELL_KNOWN}${resource.pathname === "/" ? "" : resource.pathname}`;
  return {
    url: `${resource.origin}${suffixed}`,
    paths: [...new Set([suffixed, WELL_KNOWN])],
    document: {
      resource: config.resourceUrl,
      authorization_servers: [config.issuer],
      bearer_methods_supported: ["header"],
    },
  };
}

// ── EADTrust ID's endpoints and keys ──────────────────────────────────────────

async function getJson(url: string, what: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`EADTrust ID ${what} could not be read: HTTP ${res.status}`);
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    throw new Error(`EADTrust ID ${what} is not valid JSON`);
  }
}

interface SigningKey {
  key: KeyObject;
  kty: string;
}

/** EADTrust ID as its discovery document describes it. Read on first use, not at start. */
class IdentityProvider {
  private endpoints: Promise<{ jwksUri: string; tokenEndpoint: string }> | null = null;
  private keys = new Map<string, SigningKey>();
  private keysReadAt = 0;
  private lastAttemptAt = 0;
  private reading: Promise<void> | null = null;

  constructor(private readonly issuer: string) {}

  async tokenEndpoint(): Promise<string> {
    return (await this.discover()).tokenEndpoint;
  }

  /** The endpoints may have moved: the next use reads the discovery document again. */
  forgetEndpoints(): void {
    this.endpoints = null;
  }

  async signingKey(kid: string): Promise<SigningKey | undefined> {
    const now = Date.now();
    const age = now - this.keysReadAt;
    const known = this.keys.get(kid);
    if (known && age <= JWKS_HARD_LIMIT_MS) {
      // Nobody waits for the re-read: with EADTrust ID down, everyone signed in would stop with it.
      if (age > JWKS_MAX_AGE_MS && now - this.lastAttemptAt > JWKS_RETRY_MS) {
        this.refresh().catch((err: unknown) => {
          log.warn(
            { err },
            "EADTrust ID signing keys could not be read; going on with the last ones",
          );
        });
      }
      return known;
    }
    if (!known && !this.reading && age <= JWKS_MIN_REFRESH_MS) return undefined;
    await this.refresh();
    return this.keys.get(kid);
  }

  /** Reads the keys, once for everybody who asks meanwhile. */
  private refresh(): Promise<void> {
    if (!this.reading) {
      this.lastAttemptAt = Date.now();
      this.reading = this.readKeys()
        .catch((err: unknown) => {
          this.forgetEndpoints();
          throw err;
        })
        .finally(() => {
          this.reading = null;
        });
    }
    return this.reading;
  }

  private async discover(): Promise<{ jwksUri: string; tokenEndpoint: string }> {
    this.endpoints ??= (async () => {
      const doc = await getJson(
        `${this.issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`,
        "discovery document",
      );
      if (doc.issuer !== this.issuer) {
        throw new Error(
          `${VARIABLES.issuer} does not match the issuer its discovery document declares`,
        );
      }
      const { jwks_uri: jwksUri, token_endpoint: tokenEndpoint } = doc;
      if (typeof jwksUri !== "string" || typeof tokenEndpoint !== "string") {
        throw new Error("EADTrust ID discovery document has no jwks_uri or no token_endpoint");
      }
      assertSecureUrl(jwksUri, "EADTrust ID jwks_uri");
      assertSecureUrl(tokenEndpoint, "EADTrust ID token_endpoint");
      return { jwksUri, tokenEndpoint };
    })().catch((err: unknown) => {
      this.endpoints = null; // the next request tries again
      throw err;
    });
    return this.endpoints;
  }

  private async readKeys(): Promise<void> {
    const { jwksUri } = await this.discover();
    const { keys } = await getJson(jwksUri, "signing keys");
    const fresh = new Map<string, SigningKey>();
    for (const jwk of Array.isArray(keys)
      ? (keys as (JsonWebKeyInput["key"] & { kid?: string; use?: string })[])
      : []) {
      if (typeof jwk.kid !== "string" || typeof jwk.kty !== "string" || jwk.use === "enc") continue;
      // "oct" would be a shared secret: never a key to verify somebody else's signature with.
      if (jwk.kty !== "RSA" && jwk.kty !== "EC") continue;
      try {
        fresh.set(jwk.kid, { key: createPublicKey({ key: jwk, format: "jwk" }), kty: jwk.kty });
      } catch {
        // A key this runtime cannot read is one it cannot verify with.
      }
    }
    if (fresh.size === 0) throw new Error("EADTrust ID published no usable signing key");
    this.keys = fresh;
    this.keysReadAt = Date.now();
  }
}

// ── Verifying the received token ──────────────────────────────────────────────

const ALGORITHMS: Record<string, { kty: string; options: object }> = {
  RS256: { kty: "RSA", options: { padding: constants.RSA_PKCS1_PADDING } },
  PS256: {
    kty: "RSA",
    options: { padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 },
  },
  ES256: { kty: "EC", options: { dsaEncoding: "ieee-p1363" } },
};

function decodePart(part: string | undefined): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

interface VerifiedToken {
  /** The person: a hash of issuer and subject. */
  callerId: string;
  expiresAtS: number;
}

/** Throws CredentialRejectedError when the token is not good for this server. */
async function verifyAccessToken(
  token: string,
  provider: IdentityProvider,
  config: OAuthResourceConfig,
): Promise<VerifiedToken> {
  const refuse = (why: string) => new CredentialRejectedError(`${TOKEN_LABEL} ${why}`, 401);
  const [head, body, signature] = token.split(".");
  const header = decodePart(head);
  const claims = decodePart(body);
  if (!header || !claims || !signature) throw refuse("is malformed");

  // Cheap checks first: a token from another issuer costs no key lookup.
  if (claims.iss !== config.issuer) throw refuse("was not issued by EADTrust ID");
  const alg = typeof header.alg === "string" ? header.alg : "";
  const algorithm = Object.hasOwn(ALGORITHMS, alg) ? ALGORITHMS[alg] : undefined;
  if (!algorithm || typeof header.kid !== "string") throw refuse("is not signed as expected");
  const signing = await provider.signingKey(header.kid);
  if (!signing || signing.kty !== algorithm.kty) throw refuse("is not signed with a known key");
  const valid = verify(
    "sha256",
    Buffer.from(`${head}.${body}`),
    { key: signing.key, ...algorithm.options },
    Buffer.from(signature, "base64url"),
  );
  if (!valid) throw refuse("has an invalid signature");

  const now = Date.now() / 1000;
  if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_S <= now)
    throw refuse("has expired");
  if (typeof claims.nbf === "number" && claims.nbf - CLOCK_SKEW_S > now)
    throw refuse("is not valid yet");
  // EADTrust ID (Keycloak) writes the token's kind here. An ID token, or one bound to a key this server does
  // not check (DPoP), is not what a client may present.
  if (claims.typ !== undefined && claims.typ !== "Bearer") throw refuse("is not an access token");
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(config.resourceUrl)) throw refuse("was not issued for this server");
  if (typeof claims.sub !== "string" || claims.sub === "") throw refuse("names no user");

  const callerId = createHash("sha256")
    .update(JSON.stringify(["eadtrust-id", claims.iss, claims.sub]))
    .digest("hex");
  return { callerId, expiresAtS: claims.exp };
}

// ── From the received token to a platform session ─────────────────────────────

const REGISTRATION_CODES = new Set([
  "RegistrationRequired",
  "CorporateRegistrationRequired",
  "StripeRegistrationRequired",
]);
const ACCOUNT_CODES: Record<string, string> = {
  UserDisabled: "disabled",
  UserBanned: "banned",
  UserNotActive: "not active",
};

/** What a person must do, for each answer of the platform that no retry can change; undefined for the rest. */
function personMustAct(
  status: number,
  body: { code?: unknown; info?: unknown } | undefined,
): HumanActionRequiredError | undefined {
  // EadtrustIdEnabledGuard: `eadtrustIdStage` is Disabled in that environment.
  if (status === 404) {
    return new HumanActionRequiredError(
      "Sign-in with EADTrust ID is not enabled on this environment of the platform.",
      "Use your User Key in Authorization: Bearer instead, or ask support when EADTrust ID will be available. Retrying will not help — tell your user.",
    );
  }
  if (status !== 409 || typeof body?.code !== "string") return undefined;
  if (REGISTRATION_CODES.has(body.code)) {
    return new HumanActionRequiredError(
      `This EADTrust ID user has no account on the platform (${body.code}).`,
      "Only a person can do this: sign up in the platform's web app with the same email, then call again. Retrying will not help — tell your user.",
    );
  }
  const state = Object.hasOwn(ACCOUNT_CODES, body.code) ? ACCOUNT_CODES[body.code] : undefined;
  if (state) {
    return new HumanActionRequiredError(
      `The platform account of this EADTrust ID user is ${state} (${body.code}).`,
      "Only the account's administrator or support can change this. Retrying will not help — tell your user.",
    );
  }
  return legalTextsError(body, "this EADTrust ID user");
}

/** A JWT, wherever a text may carry one. */
const JWT_LIKE = /[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g;

class EadTrustIdAdapter implements AuthAdapter {
  /** The token EADTrust ID last refused to exchange: the one that was sent, whatever this adapter holds now. */
  refusedToken: string | undefined;

  constructor(
    /** What the next exchange starts from. */
    private accessToken: string,
    private expiresAtS: number,
    private readonly provider: IdentityProvider,
    private readonly config: OAuthResourceConfig,
    private readonly platformBaseUrl: string,
  ) {}

  /**
   * Hands over a verified token of the same person; the one that lasts longer stays (a person may have two
   * clients, each with its own token).
   */
  offer(accessToken: string, expiresAtS: number): void {
    if (expiresAtS <= this.expiresAtS) return;
    this.accessToken = accessToken;
    this.expiresAtS = expiresAtS;
  }

  async login(): Promise<AuthContext> {
    return this.openPlatformSession(await this.exchange());
  }

  async refresh(_current: AuthContext): Promise<AuthContext> {
    return this.login();
  }

  /** RFC 8693, at EADTrust ID: this server's token for one meant for the platform's application. */
  private async exchange(): Promise<string> {
    const subjectToken = this.accessToken;
    const res = await fetch(await this.provider.tokenEndpoint(), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      redirect: "manual", // the body carries the client secret and the caller's token
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        subject_token: subjectToken,
        subject_token_type: "urn:ietf:params:oauth:token-type:access_token",
        requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
        audience: this.config.platformAudience,
      }),
    }).catch((err: unknown) => {
      this.provider.forgetEndpoints(); // it may have moved: the next exchange reads the address again
      throw err;
    });
    const body = (await res.json().catch(() => undefined)) as
      | { access_token?: unknown; error?: unknown; error_description?: unknown }
      | undefined;
    if (res.ok && typeof body?.access_token === "string") return body.access_token;

    const code = typeof body?.error === "string" ? body.error.slice(0, 60) : "no error code";
    const description =
      typeof body?.error_description === "string"
        ? `: ${body.error_description.replace(JWT_LIKE, "[token]").slice(0, 200)}`
        : "";
    // The token was good a moment ago: the person signed out, or it has just expired. Signing in again
    // helps. EADTrust ID says it as invalid_request + "Invalid token" (StandardTokenExchangeProvider).
    const tokenRefused =
      code === "invalid_grant" ||
      code === "invalid_token" ||
      (code === "invalid_request" && /invalid token/i.test(String(body?.error_description ?? "")));
    if (tokenRefused) {
      this.refusedToken = subjectToken;
      throw new CredentialRejectedError(`${TOKEN_LABEL} is no longer accepted by EADTrust ID`, 401);
    }
    this.provider.forgetEndpoints();
    // Anything else is this deployment's own configuration. Not the caller's fault: 503, and the log says it.
    throw new Error(
      `EADTrust ID refused the token exchange: HTTP ${res.status} (${code}${description}). Check ${VARIABLES.clientId}, ` +
        `${VARIABLES.clientSecret} and ${VARIABLES.platformAudience}, and that the client may exchange tokens.`,
    );
  }

  private async openPlatformSession(platformToken: string): Promise<AuthContext> {
    const res = await fetch(`${this.platformBaseUrl.replace(/\/+$/, "")}/eadtrust-id/session`, {
      method: "POST",
      headers: { Authorization: `Bearer ${platformToken}` },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => undefined)) as
      | { jwt?: unknown; code?: unknown; info?: unknown }
      | undefined;
    if (res.ok) {
      if (typeof body?.jwt !== "string") {
        throw new Error("/eadtrust-id/session response missing jwt field");
      }
      return { token: body.jwt, expiresAt: jwtExpiryMs(body.jwt) };
    }
    const forPerson = personMustAct(res.status, body);
    if (forPerson) throw forPerson;
    // A 401 here is about the EXCHANGED token (audience, email): signing in again would loop.
    throw new Error(`/eadtrust-id/session refused the exchanged token: HTTP ${res.status}`);
  }
}

/** How many exchanges of other tokens of the same person a request may find in its way before it gives up. */
const MAX_OPEN_ATTEMPTS = 5;

/** The platform sessions of the people who signed in with EADTrust ID, one per person. */
export class RemoteOAuthSessions extends RemoteSessions<EadTrustIdAdapter> {
  private readonly provider: IdentityProvider;

  constructor(
    readonly config: OAuthResourceConfig,
    private readonly platformBaseUrl: string,
    opts: RemoteSessionsOptions = {},
  ) {
    super(opts);
    this.provider = new IdentityProvider(config.issuer);
  }

  /**
   * Verifies the token on EVERY request, then returns its person's session (cached, or opened now).
   * Throws CredentialRejectedError when the token is refused, any other error when it could not be checked.
   */
  async open(accessToken: string): Promise<{ session: AuthSession; callerId: string }> {
    const { callerId, expiresAtS } = await verifyAccessToken(
      accessToken,
      this.provider,
      this.config,
    );
    let used: EadTrustIdAdapter | undefined;
    for (let attempt = 1; ; attempt++) {
      try {
        const session = await this.openFor(
          callerId,
          () => {
            used = new EadTrustIdAdapter(
              accessToken,
              expiresAtS,
              this.provider,
              this.config,
              this.platformBaseUrl,
            );
            return used;
          },
          (adapter) => {
            used = adapter;
            adapter.offer(accessToken, expiresAtS);
          },
        );
        return { session, callerId };
      } catch (err) {
        // Refused, but for another token of the same person (a client that has signed out), in an exchange that
        // was under way when this request came: this token has not been asked about yet.
        const another =
          err instanceof CredentialRejectedError && used?.refusedToken !== accessToken;
        if (!another || attempt >= MAX_OPEN_ATTEMPTS) throw err;
      }
    }
  }
}
