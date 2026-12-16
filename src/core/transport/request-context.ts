import { AsyncLocalStorage } from "node:async_hooks";
import type { AuthSession } from "../auth/session.js";

/**
 * A request carries exactly one of `jwt` and `authSession`: the transport sets the one that matches what the
 * caller sent in `Authorization: Bearer`.
 */
export interface HttpRequestContext {
  /** The caller's own session token (a JWT from the Bearer header), forwarded as is. */
  jwt?: string;
  /**
   * #139 (GoCertius and EAD Enterprise Suite): the session the transport opened by exchanging the caller's
   * User Key. Tools run on it as they do on the server's own session in stdio — cached token, one
   * re-exchange after an upstream 401 — but it belongs to that caller's key, never to the server.
   */
  authSession?: AuthSession;
  /**
   * SHA-256 of the credential the caller sent (its User Key or its token) — never the credential itself.
   * Scopes the server's result caches to one caller (code review 2026-12-16): they were keyed by tool and
   * input alone, so on a shared server a second caller sending the same input within the window got the
   * first caller's result. A hash of the whole credential, not a JWT `sub`: an unverified JWT's claims are
   * the caller's to forge.
   */
  callerId?: string;
  /** Per-request correlation ID (UUID v4 or forwarded X-Correlation-Id) */
  correlationId: string;
}

/**
 * AsyncLocalStorage that carries HTTP request context through async call chains.
 * Set by HttpTransport for every /mcp request; read by server.ts tool handlers
 * and buildToolContext to supply the per-request credential and correlationId.
 */
export const httpRequestContext = new AsyncLocalStorage<HttpRequestContext>();
