/**
 * Streamable HTTP transport — stateless-ready (E8, ADR-A8 amended 2026-07-01).
 * Per-request: a fresh McpServer + StreamableHTTPServerTransport are constructed for
 * every POST, matching the MCP SDK's own `simpleStatelessStreamableHttp` reference
 * pattern (`sessionIdGenerator: undefined`). No server-side Mcp-Session-Id map. Every request
 * stands on its own except for long-running tasks and cached results, which live in this process's
 * memory: run one replica, or route each caller to the same one (docs/runbooks/hosted-deployment.md).
 *
 * Routes:
 *   POST   /mcp   — client→server JSON-RPC (Streamable HTTP, stateless)
 *   GET    /mcp   — 405 (no session to stream server-initiated notifications to)
 *   DELETE /mcp   — 405 (no session to delete)
 *   GET  /healthz — health check (no auth required)
 *   GET  /.well-known/oauth-protected-resource — only with EADTrust ID sign-in configured (#143)
 *
 * Per-request credential from Authorization: Bearer — the caller's session JWT (STR-E8-01) or,
 * on GoCertius and EAD Enterprise Suite, the caller's User Key, exchanged by the server (#139), or its
 * EADTrust ID access token where the deployment configures that (#143). The User Key, and only it, also
 * comes without the word Bearer or in X-API-Key (#146).
 * Correlation ID: generated per request, forwarded in X-Correlation-Id (STR-E8-03).
 */

import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CredentialRejectedError } from "../auth/errors.js";
import type { IntrospectedBearer } from "../auth/introspect.js";
import { protectedResourceMetadata, type RemoteOAuthSessions } from "../auth/oauth-resource.js";
import { credentialHash, type RemoteUserKeySessions } from "../auth/remote-user-key.js";
import { createLogger } from "../logger.js";
import { packageVersion } from "../package-version.js";
import { type HttpRequestContext, httpRequestContext } from "./request-context.js";

const startedAt = Date.now();
const log = createLogger();

function extractBearer(req: IncomingMessage): { value: string } | null {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) return null;
  const value = auth.slice(7).trim();
  return value ? { value } : null;
}

/** What a request brought: a credential, or why it is refused as it stands. `null`: it brought none. */
type SentCredential = { value: string } | { status: 400 | 401; message: string } | null;

/**
 * GoCertius and EAD Enterprise Suite (#146). Some MCP clients send exactly what the person typed in the header,
 * without a scheme, so the User Key is also taken alone in `Authorization` or in `X-API-Key`. Only the key: a
 * token needs `Bearer`. Two different credentials are refused, never chosen between: the server cannot know
 * which of the two accounts was meant.
 */
function extractUserKeyOrToken(req: IncomingMessage): SentCredential {
  const authorization = req.headers.authorization?.trim() ?? "";
  // The scheme without a value is what a client sends when its key is still empty: nothing was sent.
  const bearer = /^bearer(?:\s+(.*))?$/i.exec(authorization);
  const authorized = bearer ? (bearer[1] ?? "") : authorization;
  if (!bearer && /\s/.test(authorized)) {
    return {
      status: 401,
      message: "Authorization takes a User Key: Bearer <User Key>, or the key alone",
    };
  }
  if (!bearer && looksLikeJwt(authorized)) {
    return {
      status: 401,
      message: "Only a User Key may come without the word Bearer, not a token",
    };
  }

  // Node joins a repeated header with ", ", so two of them do not pass for one key.
  const apiKey = req.headers["x-api-key"]?.toString().trim() ?? "";
  if (authorized) {
    if (!apiKey || apiKey === authorized) return { value: authorized };
    return {
      status: 400,
      message: "Authorization and X-API-Key carry different credentials — send only one of them",
    };
  }
  if (/\s/.test(apiKey) || looksLikeJwt(apiKey)) {
    return { status: 401, message: "X-API-Key takes one User Key, alone, and no token" };
  }
  return apiKey ? { value: apiKey } : null;
}

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  try {
    const b64 = jwt.split(".")[1];
    if (!b64) return null;
    return JSON.parse(Buffer.from(b64, "base64").toString()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * A JWT is three dot-separated segments. A User Key is `base64(uuid + separator + secret)` (g-certius-back,
 * UserKey.decodeKey) and the base64 alphabet has no dot, so the two never look alike.
 */
export function looksLikeJwt(token: string): boolean {
  return token.split(".").length === 3;
}

function isJwtExpired(jwt: string): boolean {
  const payload = decodeJwtPayload(jwt);
  if (!payload) return true;
  const exp = payload.exp;
  if (typeof exp === "number") return Date.now() / 1000 > exp;
  return false;
}

/**
 * Stable identity hash derived ONLY from a verified Bearer JWT — never from a
 * client-supplied field. Falls back to a hash of the whole token when the JWT
 * carries no `sub`. General-purpose utility (e.g. correlation/logging); no longer
 * used for session-affinity binding now the transport is stateless (ADR-A8 amended).
 */
export function jwtIdentity(jwt: string): string {
  const sub = decodeJwtPayload(jwt)?.sub;
  if (typeof sub === "string" && sub.length > 0) return sub;
  return createHash("sha256").update(jwt).digest("hex");
}

/** `challenge` is the WWW-Authenticate value (HttpTransport.challenge). */
function send401(
  res: ServerResponse,
  correlationId: string,
  message: string,
  challenge: string,
): void {
  const body = JSON.stringify({ error: "Unauthorized", message });
  res.writeHead(401, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "X-Correlation-Id": correlationId,
    "WWW-Authenticate": challenge,
  });
  res.end(body);
}

/** Not a question of who is calling: the request contradicts itself. */
function send400(res: ServerResponse, correlationId: string, message: string): void {
  const body = JSON.stringify({ error: "Bad Request", message });
  res.writeHead(400, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "X-Correlation-Id": correlationId,
  });
  res.end(body);
}

/** The platform could not be asked about a User Key (network, timeout, 5xx): not the caller's fault. */
function send503(res: ServerResponse, correlationId: string, message: string): void {
  const body = JSON.stringify({ error: "Service Unavailable", message });
  res.writeHead(503, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "X-Correlation-Id": correlationId,
  });
  res.end(body);
}

function send403(res: ServerResponse, correlationId: string, error: string): void {
  const body = JSON.stringify({ error });
  res.writeHead(403, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "X-Correlation-Id": correlationId,
  });
  res.end(body);
}

/**
 * Default POST /mcp body cap (Story 3.2, audit S2): 16 MiB. Sized so the
 * documented tool contracts keep working out of the box (code review
 * 2026-07-07, D1): evidence_upload's "~10 MB max" contentBase64 becomes
 * ~13.4 MiB of base64 plus JSON envelope — a 5 MiB cap broke it in HTTP mode.
 * The DoS vector stays closed; the ceiling is just contract-compatible.
 * Interacts with MCP_FILE_MAX_BYTES (files layer, default 1 GiB): base64
 * sources are ALWAYS additionally capped by this transport limit.
 */
const DEFAULT_MAX_BODY_BYTES = 16 * 1024 * 1024;

/** Body cap from MCP_HTTP_MAX_BODY_BYTES; invalid or non-positive values fall back to the default. Read per request (test-friendly, same style as the allow-list env reads). */
function maxBodyBytes(): number {
  const parsed = Number(process.env.MCP_HTTP_MAX_BODY_BYTES);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_BODY_BYTES;
}

/**
 * 413 with a JSON-RPC error body (Story 3.2): the request itself is
 * unacceptable → -32600 Invalid Request. `onFlushed` (code review 2026-07-07,
 * P1) runs once the response bytes are handed to the socket — the caller
 * destroys the request THERE, not before, so the queued 413 isn't lost to a
 * TCP RST when tearing down a socket with unread inbound data.
 */
function send413(
  res: ServerResponse,
  correlationId: string,
  limit: number,
  onFlushed?: () => void,
): void {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    error: {
      code: -32600,
      message: `Request body exceeds MCP_HTTP_MAX_BODY_BYTES (${limit} bytes)`,
    },
    id: null,
  });
  res.writeHead(413, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "X-Correlation-Id": correlationId,
  });
  res.end(body, onFlushed);
}

/** How long a refused caller that closes its connection may take to finish sending. */
const REFUSAL_WAIT_MS = 30_000;

/**
 * Answers a caller whose body has not been read. What it is still sending is dropped, never kept, and cut at
 * `limit`. On a connection that closes after the answer, the answer waits for the body to end: sent earlier,
 * Node closes the socket under a client that is still writing, which then sees a broken connection and not its
 * 401 (review of 52f11f3).
 */
function refuseUnread(
  req: IncomingMessage,
  res: ServerResponse,
  limit: number,
  answer: () => void,
): void {
  let received = 0;
  let answered = false;
  let over = false;
  const answerOnce = () => {
    if (answered) return;
    answered = true;
    clearTimeout(timer);
    if (!res.destroyed) answer();
  };
  const timer = setTimeout(answerOnce, REFUSAL_WAIT_MS);
  timer.unref();
  req.on("data", (chunk: Buffer) => {
    received += chunk.length;
    if (over || received <= limit) return;
    over = true;
    if (res.writableFinished) req.destroy();
    else {
      res.once("finish", () => req.destroy());
      answerOnce();
    }
  });
  req.on("end", answerOnce);
  req.on("close", () => clearTimeout(timer));
  if (res.shouldKeepAlive) answerOnce();
}

/** Stateless mode: GET/DELETE have no session to stream to or delete (matches the SDK's own reference example). */
function send405MethodNotAllowed(res: ServerResponse, correlationId: string): void {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed." },
    id: null,
  });
  res.writeHead(405, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "X-Correlation-Id": correlationId,
  });
  res.end(body);
}

const MAX_CORRELATION_ID_LENGTH = 128;

/**
 * The caller's X-Correlation-Id, or a new one. It goes into every log line and back in a response header, so
 * only an id made of plain characters is taken, cut to a length no real id reaches (E23, P9).
 */
export function correlationIdOf(req: IncomingMessage): string {
  const sent = req.headers["x-correlation-id"];
  if (typeof sent !== "string" || !/^[A-Za-z0-9._:+/=-]+$/.test(sent)) return randomUUID();
  return sent.slice(0, MAX_CORRELATION_ID_LENGTH);
}

function csvEnv(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * The platforms these servers are used from: each domain, and any subdomain of it, over HTTPS. Their requests
 * normally come from their own cloud without an Origin, but none of them says so in writing, and Anthropic's guide
 * for connectors names a strict Origin check as a reason a connection fails. Accepting them opens nothing: every
 * call still needs its own credential, sent in a header (no cookies), and the server gives browsers no CORS
 * permission. Whole domains, because the vendors do not list their hosts (regions, workspaces).
 */
export const PLATFORM_DOMAINS = [
  // Anthropic, OpenAI
  "claude.ai",
  "claude.com",
  "anthropic.com",
  "chatgpt.com",
  "openai.com",
  // Microsoft: Copilot, Copilot Studio, Teams, Microsoft 365, Power Platform, Azure AI Foundry, VS Code, GitHub
  "microsoft.com",
  "cloud.microsoft",
  "office.com",
  "powerapps.com",
  "powerautomate.com",
  "azure.com",
  "vscode.dev",
  "github.com",
  // Legal assistants
  "harvey.ai",
  "legora.com",
  "thomsonreuters.com",
  "lexisnexis.com",
  "lexis.com",
  "vlex.com",
  "luminance.com",
  "spellbook.com",
  // Other assistants
  "google.com",
  "mistral.ai",
  "perplexity.ai",
  "grok.com",
  "x.ai",
  "cursor.com",
  // Automation
  "n8n.cloud",
  "n8n.io",
  "make.com",
  "zapier.com",
  // Where the servers are published, and the sites that try them
  "modelcontextprotocol.io",
  "npmjs.com",
  "docker.com",
  "cline.bot",
  "mcp.so",
  "smithery.ai",
  "glama.ai",
  "pulsemcp.com",
  "playground.ai.cloudflare.com",
];

function isPlatformOrigin(origin: string): boolean {
  // An Origin is scheme and host, nothing more: anything else in it is not one.
  const host = /^https:\/\/([a-z0-9.-]+)$/.exec(origin)?.[1];
  return host !== undefined && PLATFORM_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

/** DNS-rebinding defense: reject browser Origins not on the allow-list. Non-browser clients send no Origin and are allowed. */
export function isOriginAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin as string | undefined;
  if (!origin) return true; // CLIs / SDKs do not send Origin
  const allowed = csvEnv("MCP_ALLOWED_ORIGINS");
  return allowed.includes("*") || allowed.includes(origin) || isPlatformOrigin(origin);
}

/** Option B (off by default): only enforced when MCP_ALLOWED_HOSTS is set or MCP_HTTP_PUBLIC=true. */
function isHostValidationActive(): boolean {
  return csvEnv("MCP_ALLOWED_HOSTS").length > 0 || process.env.MCP_HTTP_PUBLIC === "true";
}

export function isHostAllowed(req: IncomingMessage): boolean {
  if (!isHostValidationActive()) return true; // preserves pre-E13 behaviour
  const host = (req.headers.host ?? "").toLowerCase();
  const allowed = csvEnv("MCP_ALLOWED_HOSTS").map((h) => h.toLowerCase());
  return allowed.includes("*") || allowed.includes(host);
}

/** A handle the transport can close once the HTTP response for a request finishes. */
export interface RequestHandlerHandle {
  close(): Promise<void>;
}

/**
 * Constructs + connects a fresh McpServer to the given per-request transport. `context` is the request's
 * own (its caller's credential and id): the factory runs before the request enters `httpRequestContext`,
 * and what it builds for this caller — the task store above all — must not depend on which async
 * context a later callback happens to run in.
 */
export type RequestHandlerFactory = (
  transport: StreamableHTTPServerTransport,
  context: HttpRequestContext,
) => Promise<RequestHandlerHandle>;

/** `callerId`, when the verifier can tell, outlives the token (E23, P5). */
export type BearerVerifier = (jwt: string) => Promise<boolean | IntrospectedBearer>;

export class HttpTransport {
  private requestHandlerFactory: RequestHandlerFactory | null = null;
  private getSseStatus: (() => "connected" | "disconnected" | "unused") | null = null;
  private bearerVerifier: BearerVerifier | null = null;
  private oauth: {
    sessions: RemoteOAuthSessions;
    metadata: ReturnType<typeof protectedResourceMetadata>;
  } | null = null;
  private remoteUserKeys: RemoteUserKeySessions | null = null;
  private server: ReturnType<typeof createServer> | null = null;

  constructor(
    public readonly port = Number(process.env.PORT ?? process.env.HTTP_PORT ?? 8080),
    public readonly host: string = process.env.MCP_HTTP_HOST ?? "127.0.0.1",
  ) {}

  /** Actual bound port (differs from `port` when constructed with `0` — OS-assigned; used by tests). */
  get boundPort(): number {
    const addr = this.server?.address();
    return addr && typeof addr === "object" ? addr.port : this.port;
  }

  /** Wire SSE bridge status into /healthz (called from server.ts after bridge creation). */
  setSseStatusProvider(provider: () => "connected" | "disconnected" | "unused"): void {
    this.getSseStatus = provider;
  }

  /** Register the factory that constructs + connects a fresh McpServer for every POST request. */
  setRequestHandlerFactory(factory: RequestHandlerFactory): void {
    this.requestHandlerFactory = factory;
  }

  /**
   * Opt-in inbound-Bearer verifier (RFC 7662 introspection, Story 2.3).
   * CONTRACT: must be called BEFORE start() — the public-mode fail-closed gate
   * (Story 3.1) reads the effective verifier at start() time; wiring it later
   * would make a correctly-configured public deployment refuse to boot.
   * server.ts honors this order (verifier at ~:160, start at ~:211).
   */
  setBearerVerifier(verifier: BearerVerifier): void {
    this.bearerVerifier = verifier;
  }

  /**
   * #139 — GoCertius and EAD Enterprise Suite only (server.ts wires it from `ServerConfig.remoteUserKey`):
   * accept the caller's User Key in `Authorization: Bearer` and exchange it. Unset (EAD Factory) the
   * transport behaves exactly as before. CONTRACT: call before start() — the public-mode gate reads it.
   */
  setRemoteUserKeySessions(sessions: RemoteUserKeySessions): void {
    this.remoteUserKeys = sessions;
  }

  /**
   * #143 — accept EADTrust ID access tokens too. Every JWT is then verified as one: none is forwarded.
   * CONTRACT: call before start().
   */
  setOAuthSessions(sessions: RemoteOAuthSessions): void {
    this.oauth = { sessions, metadata: protectedResourceMetadata(sessions.config) };
  }

  /**
   * The WWW-Authenticate of a 401. `credentialsSent` separates "nothing sent" from "sent and refused"
   * (RFC 6750 §3.1). With EADTrust ID sign-in it says where its metadata is, which is how a client finds it.
   * With User Keys alone it asks for a Bearer and nothing else: there is no OAuth to discover (#139).
   */
  private challenge(credentialsSent: boolean): string {
    if (this.oauth) {
      const metadata = `resource_metadata="${this.oauth.metadata.url}"`;
      return credentialsSent ? `Bearer error="invalid_token", ${metadata}` : `Bearer ${metadata}`;
    }
    if (this.remoteUserKeys) return credentialsSent ? 'Bearer error="invalid_token"' : "Bearer";
    // Products without user keys (EAD Factory): the gateway's metadata document when known.
    const base = process.env.MCP_API_BASE_URL?.replace(/\/$/, "");
    return base
      ? `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`
      : 'Bearer error="invalid_token"';
  }

  /**
   * Who is calling, or the answer that refuses the request. Runs before the body is read (E23, P2): until
   * the credential is known to be good, the server holds none of what the caller sends.
   *
   * - User Key: the exchange is the verification. A key whose account must accept new legal texts comes back
   *   as a session that says so on every tool call (RemoteSessions).
   * - JWT, with EADTrust ID sign-in: verified, then exchanged. An invalid one is never forwarded.
   * - JWT otherwise: forwarded, after introspection when that is configured (fail-closed on its errors).
   */
  private async authenticate(
    bearer: string,
    correlationId: string,
  ): Promise<HttpRequestContext | { status: 401 | 503; message: string }> {
    if (this.remoteUserKeys && !looksLikeJwt(bearer)) {
      try {
        const authSession = await this.remoteUserKeys.open(bearer);
        return { authSession, callerId: credentialHash(bearer), correlationId };
      } catch (err) {
        if (err instanceof CredentialRejectedError) {
          return {
            status: 401,
            message:
              "User Key rejected by the platform — check that it is current (user keys expire and can be revoked)",
          };
        }
        log.warn({ err, correlationId, transport: "http" }, "User Key exchange failed");
        return {
          status: 503,
          message: "Could not verify the User Key with the platform right now — retry shortly",
        };
      }
    }

    if (this.oauth) {
      try {
        const { session, callerId } = await this.oauth.sessions.open(bearer);
        return { authSession: session, oauth: true, callerId, correlationId };
      } catch (err) {
        if (err instanceof CredentialRejectedError) {
          // The reason, never the token: an issuer or an audience that does not match this server's
          // configuration refuses everybody, and nothing else would say so.
          log.warn({ correlationId, transport: "http" }, err.message);
          return { status: 401, message: err.message };
        }
        log.error({ err, correlationId, transport: "http" }, "EADTrust ID sign-in failed");
        return {
          status: 503,
          message: "Could not complete the EADTrust ID sign-in right now — retry shortly",
        };
      }
    }

    if (!this.bearerVerifier) {
      return { jwt: bearer, callerId: credentialHash(bearer), correlationId };
    }
    try {
      const verdict = await this.bearerVerifier(bearer);
      const { active, callerId } =
        typeof verdict === "boolean" ? { active: verdict, callerId: undefined } : verdict;
      if (active) {
        return { jwt: bearer, callerId: callerId ?? credentialHash(bearer), correlationId };
      }
    } catch (err) {
      log.error({ err, correlationId, transport: "http" }, "Bearer introspection failed");
    }
    return { status: 401, message: "Bearer token rejected by introspection" };
  }

  async start(): Promise<void> {
    // Foot-gun guard (code review 2026-07-07, P2): the public-mode flag only
    // recognizes the exact string "true" — TRUE/1/yes silently leave EVERY
    // public protection inactive. Warn (don't throw: "false"/"0"/"" are
    // legitimate offs) so a typo'd deployment manifest is visible at boot.
    const publicFlag = process.env.MCP_HTTP_PUBLIC;
    if (publicFlag && publicFlag !== "true" && publicFlag !== "false" && publicFlag !== "0") {
      log.warn(
        { transport: "http" },
        `MCP_HTTP_PUBLIC="${publicFlag}" is not the exact string "true" — public-mode protections are INACTIVE`,
      );
    }

    // Fail-closed: refuse to start in public mode without an explicit allow-list.
    if (
      process.env.MCP_HTTP_PUBLIC === "true" &&
      csvEnv("MCP_ALLOWED_ORIGINS").length === 0 &&
      csvEnv("MCP_ALLOWED_HOSTS").length === 0
    ) {
      throw new Error(
        "MCP_HTTP_PUBLIC=true requires MCP_ALLOWED_ORIGINS or MCP_ALLOWED_HOSTS to be set — refusing to start fail-open",
      );
    }

    // Fail-closed (Story 3.1, audit S1): public mode must never silently forward
    // unverified Bearer tokens upstream. Checks the EFFECTIVE verifier — not the
    // env var — so server.ts's fail-soft wiring (MCP_SVC_INTROSPECT_URL set but
    // client credentials missing → boots without a verifier) is caught here too.
    // Non-public mode is untouched: introspection stays opt-in (NFR3, local DX).
    //
    // #139 (GoCertius and EAD Enterprise Suite): with User Key sessions wired, the exchange IS the
    // verification — the platform refuses a bad key — so public mode boots without introspection. Session
    // tokens sent instead of a key are then refused per request (see POST /mcp below) unless introspection
    // or MCP_ALLOW_UNVERIFIED_BEARER covers them, so nothing unverified is ever forwarded.
    if (process.env.MCP_HTTP_PUBLIC === "true" && !this.bearerVerifier) {
      if (process.env.MCP_ALLOW_UNVERIFIED_BEARER === "true" && this.oauth) {
        // Every session token is verified against EADTrust ID then, and a platform one is refused.
        log.info(
          { transport: "http" },
          "MCP_ALLOW_UNVERIFIED_BEARER=true has no effect while sign-in with EADTrust ID is configured.",
        );
      } else if (process.env.MCP_ALLOW_UNVERIFIED_BEARER === "true") {
        log.warn(
          { transport: "http" },
          "MCP_ALLOW_UNVERIFIED_BEARER=true — inbound Bearer tokens will be forwarded upstream " +
            "WITHOUT verification. Only acceptable when an upstream gateway already verifies them.",
        );
      } else if (this.remoteUserKeys) {
        log.info(
          { transport: "http" },
          "Public mode: callers authenticate with their own User Key (Authorization or X-API-Key), verified " +
            "by exchanging it with the platform. Session tokens sent instead of a User Key are refused.",
        );
      } else {
        throw new Error(
          "MCP_HTTP_PUBLIC=true requires inbound-token introspection: set MCP_SVC_INTROSPECT_URL " +
            "plus MCP_SVC_CLIENT_ID/MCP_SVC_CLIENT_SECRET (RFC 7662). If an upstream gateway " +
            "already verifies tokens, set MCP_ALLOW_UNVERIFIED_BEARER=true explicitly — refusing " +
            "to start fail-open",
        );
      }
    }

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = req.url ?? "/";
      const correlationId = correlationIdOf(req);
      const startMs = Date.now();

      res.on("finish", () => {
        log.info(
          {
            ...(req.method !== undefined ? { method: req.method } : {}),
            path: url.split("?")[0] ?? url,
            status: res.statusCode,
            latencyMs: Date.now() - startMs,
            correlationId,
            transport: "http",
          },
          "request",
        );
      });

      // Health check — no auth required
      if (req.method === "GET" && (url === "/healthz" || url === "/health")) {
        const body = JSON.stringify({
          status: "ok",
          transport: "http",
          version: packageVersion(),
          openapi_snapshot_version: process.env.OPENAPI_SNAPSHOT_VERSION ?? packageVersion(),
          uptime_seconds: Math.floor((Date.now() - startedAt) / 1000),
          sse_connection: this.getSseStatus?.() ?? "unused",
        });
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "X-Correlation-Id": correlationId,
        });
        res.end(body);
        return;
      }

      // Where to sign in (RFC 9728, #143). Public by design; no auth.
      if (this.oauth && req.method === "GET") {
        const { metadata } = this.oauth;
        if (metadata.paths.includes(url.split("?")[0] ?? url)) {
          if (!isHostAllowed(req)) {
            send403(res, correlationId, "Host not allowed");
            return;
          }
          const body = JSON.stringify(metadata.document);
          res.writeHead(200, {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
            "X-Correlation-Id": correlationId,
          });
          res.end(body);
          return;
        }
      }

      // MCP Streamable HTTP endpoint
      if (url === "/mcp" || url.startsWith("/mcp?")) {
        res.setHeader("X-Correlation-Id", correlationId);

        // DNS-rebinding defense (MCP Streamable HTTP MUST): validate Origin (and
        // optionally Host) before doing anything else with the request.
        if (!isOriginAllowed(req)) {
          log.warn(
            { correlationId, transport: "http" },
            `Origin not allowed: ${req.headers.origin}`,
          );
          send403(res, correlationId, "Origin not allowed");
          return;
        }
        if (!isHostAllowed(req)) {
          log.warn({ correlationId, transport: "http" }, `Host not allowed: ${req.headers.host}`);
          send403(res, correlationId, "Host not allowed");
          return;
        }

        // Stateless mode: GET/DELETE have no session to stream to or delete — reject
        // immediately, matching the SDK's own stateless reference example.
        if (req.method !== "POST") {
          send405MethodNotAllowed(res, correlationId);
          return;
        }

        // Before anything else: a request that breaks off is logged, whoever sent it.
        req.on("error", (err) => {
          log.error({ err, correlationId, transport: "http" }, "Request stream error");
        });
        const bodyLimit = maxBodyBytes();
        const refuse = (message: string, challenge: string) =>
          refuseUnread(req, res, bodyLimit, () => send401(res, correlationId, message, challenge));

        const userKeyMode = this.remoteUserKeys !== null;
        const sent = userKeyMode ? extractUserKeyOrToken(req) : extractBearer(req);
        if (sent && "status" in sent) {
          const { status, message } = sent;
          if (status === 401) refuse(message, this.challenge(true));
          else refuseUnread(req, res, bodyLimit, () => send400(res, correlationId, message));
          return;
        }
        if (!sent) {
          const expected = this.oauth
            ? "<User Key or EADTrust ID access token>"
            : userKeyMode
              ? "<User Key>"
              : "<jwt>";
          refuse(`Missing Authorization: Bearer ${expected}`, this.challenge(false));
          return;
        }
        const bearer = sent.value;
        // #139: on GoCertius and EAD Enterprise Suite anything that is not a JWT is the caller's User Key.
        // Elsewhere (EAD Factory) the Bearer is always a token and nothing below changes.
        if (!userKeyMode || looksLikeJwt(bearer)) {
          // Public mode booted on the strength of the User Key exchange alone: a session token has
          // nothing to verify it, so it is refused rather than forwarded unverified (Story 3.1, audit S1).
          if (
            userKeyMode &&
            !this.oauth &&
            process.env.MCP_HTTP_PUBLIC === "true" &&
            !this.bearerVerifier &&
            process.env.MCP_ALLOW_UNVERIFIED_BEARER !== "true"
          ) {
            refuse(
              "This server accepts your User Key in Authorization: Bearer <User Key>, not a session token",
              this.challenge(true),
            );
            return;
          }
          // With EADTrust ID sign-in the verification decides, with its own tolerance and its own words.
          if (!this.oauth && isJwtExpired(bearer)) {
            refuse("JWT is expired — refresh upstream and retry", this.challenge(true));
            return;
          }
        }

        // Body cap (Story 3.2, audit S2). Content-Length is rejected before any
        // body is read; chunked bodies are cut off the moment the accumulated
        // size crosses the limit. req.destroy() runs from the 413's flush
        // callback (review P1) so the response reaches the client before the
        // socket goes down; `rejected` guards the already-queued data/end
        // events after destruction.
        // Strict digit parse (review P3): Number() accepts "1e3"/"0x10"/padded
        // forms, and a proxy-merged duplicate header ("100, 100") yields NaN —
        // which would silently skip this pre-check. Node's llhttp rejects those
        // shapes today, but this code must not depend on the parser upstream.
        const clHeader = req.headers["content-length"];
        const declaredLength =
          typeof clHeader === "string" && /^\d+$/.test(clHeader.trim())
            ? Number(clHeader.trim())
            : undefined;
        if (clHeader !== undefined && declaredLength === undefined) {
          log.warn(
            { correlationId, transport: "http" },
            "Non-numeric Content-Length — pre-check skipped, streaming guard still applies",
          );
        }
        if (declaredLength !== undefined && declaredLength > bodyLimit) {
          log.warn(
            { correlationId, transport: "http", declaredLength, bodyLimit },
            "Request body over limit (Content-Length) — rejected before read",
          );
          // Uniform teardown with the streaming path: destroy once flushed.
          send413(res, correlationId, bodyLimit, () => req.destroy());
          return;
        }

        void this.authenticate(bearer, correlationId).then((context) => {
          if ("status" in context) {
            const { status, message } = context;
            if (status === 401) refuse(message, this.challenge(true));
            else refuseUnread(req, res, bodyLimit, () => send503(res, correlationId, message));
            return;
          }
          if (req.destroyed) return; // the caller left meanwhile
          this.readAndHandle(req, res, context, bodyLimit);
        });
        return;
      }

      // 404 for unrecognized paths
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not Found" }));
    });

    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.on("error", reject);
      server.listen(this.port, this.host, () => {
        log.info({ transport: "http" }, `HTTP transport listening on ${this.host}:${this.port}`);
        resolve();
      });
    });
  }

  /** Reads the body, under the cap, and runs the request as `context`'s caller. */
  private readAndHandle(
    req: IncomingMessage,
    res: ServerResponse,
    context: HttpRequestContext,
    bodyLimit: number,
  ): void {
    const { correlationId } = context;
    const chunks: Buffer[] = [];
    let receivedBytes = 0;
    let rejected = false;
    req.on("data", (chunk: Buffer) => {
      if (rejected) return;
      receivedBytes += chunk.length;
      if (receivedBytes > bodyLimit) {
        rejected = true;
        chunks.length = 0; // release what was buffered
        log.warn(
          { correlationId, transport: "http", receivedBytes, bodyLimit },
          "Request body over limit (streaming) — rejected mid-read",
        );
        send413(res, correlationId, bodyLimit, () => req.destroy());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (rejected) return;
      void (async () => {
        let parsedBody: unknown = null;
        try {
          const raw = Buffer.concat(chunks).toString();
          if (raw) parsedBody = JSON.parse(raw);
        } catch {
          // SDK handles malformed JSON
        }

        try {
          // Fresh transport + server per request (stateless mode, no Mcp-Session-Id).
          // Omitting sessionIdGenerator (rather than passing it as `undefined`) is
          // equivalent at runtime and satisfies exactOptionalPropertyTypes.
          const reqTransport = new StreamableHTTPServerTransport({});
          const handle = this.requestHandlerFactory
            ? await this.requestHandlerFactory(reqTransport, context)
            : null;

          await httpRequestContext.run(context, () =>
            reqTransport.handleRequest(req, res, parsedBody),
          );

          res.on("close", () => {
            void reqTransport.close();
            void handle?.close();
          });
        } catch (err) {
          log.error({ err, correlationId, transport: "http" }, "Error handling MCP request");
          if (!res.headersSent) {
            const body = JSON.stringify({
              jsonrpc: "2.0",
              error: { code: -32603, message: "Internal server error" },
              id: null,
            });
            res.writeHead(500, {
              "Content-Type": "application/json",
              "X-Correlation-Id": correlationId,
            });
            res.end(body);
          }
        }
      })();
    });
  }

  /** Stop listening (graceful shutdown / test cleanup). */
  async stop(): Promise<void> {
    const server = this.server;
    if (!server) return;
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    this.server = null;
  }
}
