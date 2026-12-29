/**
 * Error mapping with remediation hints (E3-07, FR-E-010, FR-X-005, FR-X-006).
 *
 * toolError()        — produces MCP isError: true response
 * mapZodError()      — structured 4-part message from Zod validation failure
 * mapUpstreamError() — captures HTTP status + parses 422 body for field hints
 *
 * Story 6.6: every error result also carries `structuredContent` (operation, status,
 * upstreamCode, message, remediation incl. optional suggestedTool) alongside the
 * existing text — the SDK's validateToolOutput skips isError:true results entirely
 * (confirmed by reading its source), so this needs no outputSchema registration.
 */
import type { ZodError } from "zod";

export interface StructuredToolError {
  operation: string;
  /** Upstream HTTP status, when the failure came from an UpstreamHttpError. */
  status?: number;
  /** Upstream-supplied error code (e.g. body.code), when present. */
  upstreamCode?: string;
  message: string;
  remediation: {
    text: string;
    /** Name of a tool that would help resolve or work around this error, if any. */
    suggestedTool?: string;
  };
}

export interface ToolErrorOpts {
  operation: string;
  upstream: unknown;
  remediation: string;
  /** Story 6.6: surfaced in structuredContent.remediation.suggestedTool. */
  suggestedTool?: string;
}

export interface McpErrorContent {
  isError: true;
  content: [{ type: "text"; text: string }];
  structuredContent?: StructuredToolError;
}

export function toolError(opts: ToolErrorOpts): McpErrorContent {
  // E22 22-18 review: a 422 inside a one-call tool (signature_request_full…) used to say only "returned
  // HTTP 422" — the field issues that tell the agent what to fix were dropped here.
  const fieldIssues =
    opts.upstream instanceof UpstreamHttpError && opts.upstream.fieldErrors
      ? ` — field issues: ${Object.entries(opts.upstream.fieldErrors)
          .map(([field, issue]) => `${field}: ${issue}`)
          .join("; ")}`
      : "";
  const upstreamMsg = `${
    opts.upstream instanceof Error ? opts.upstream.message : String(opts.upstream)
  }${fieldIssues}`;
  const text = [
    `Operation ${opts.operation} failed: ${upstreamMsg}`,
    `Remediation: ${opts.remediation}`,
  ].join("\n");
  return {
    isError: true,
    content: [{ type: "text", text }],
    structuredContent: {
      operation: opts.operation,
      ...(opts.upstream instanceof UpstreamHttpError ? { status: opts.upstream.status } : {}),
      ...(opts.upstream instanceof UpstreamHttpError && opts.upstream.code
        ? { upstreamCode: opts.upstream.code }
        : {}),
      message: upstreamMsg,
      remediation: {
        text: opts.remediation,
        ...(opts.suggestedTool ? { suggestedTool: opts.suggestedTool } : {}),
      },
    },
  };
}

const refusals = new WeakSet<object>();

/** A `toolError` of a tool that has changed nothing yet: it refused the call before writing. */
export function toolRefusal(opts: ToolErrorOpts): McpErrorContent {
  const err = toolError(opts);
  refusals.add(err);
  return err;
}

export function isToolRefusal(err: unknown): boolean {
  return typeof err === "object" && err !== null && refusals.has(err);
}

/**
 * AC1: Zod validation failure → structured 4-part message.
 * Format: field | constraint | example | related tool
 */
export function mapZodError(err: ZodError): McpErrorContent {
  const parts = err.issues.map((issue) => {
    const field = issue.path.join(".") || "(root)";
    const constraint = issue.message;
    return `Field '${field}': ${constraint}`;
  });
  const text = `Input validation failed:\n${parts.join("\n")}`;
  return {
    isError: true,
    content: [{ type: "text", text }],
    structuredContent: {
      operation: "input_validation",
      message: text,
      remediation: { text: "Fix the listed fields and retry." },
    },
  };
}

/** A per-field remediation hint: plain text, or text plus a tool that would help. */
export type RemediationHint = string | { text: string; suggestedTool?: string };

export interface UpstreamErrorOpts {
  operation: string;
  hints?: Record<string, RemediationHint>;
}

function hintText(hint: RemediationHint): string {
  return typeof hint === "string" ? hint : hint.text;
}

function hintSuggestedTool(hint: RemediationHint): string | undefined {
  return typeof hint === "string" ? undefined : hint.suggestedTool;
}

/**
 * AC2: Upstream HTTP error → MCP error with parsed 422 body.
 * AC4: 5xx → retry guidance. AC5: network failure → transient error.
 */
export function mapUpstreamError(err: unknown, opts?: UpstreamErrorOpts): McpErrorContent {
  const operation = opts?.operation ?? "unknown";

  if (err instanceof UpstreamHttpError) {
    const base = `Upstream error ${err.status} on ${operation}: ${err.message}`;
    const structuredBase: StructuredToolError = {
      operation,
      status: err.status,
      ...(err.code ? { upstreamCode: err.code } : {}),
      message: err.message,
      remediation: { text: "Review the error and retry." },
    };

    // E22 22-18 review: the platform's query validation answers 400 with the same `{ errors }` body.
    if ((err.status === 422 || err.status === 400) && err.fieldErrors) {
      const fieldParts = Object.entries(err.fieldErrors).map(([field, hint]) => {
        const staticHint = opts?.hints?.[field];
        return `  ${field}: ${hint}${staticHint ? ` — ${hintText(staticHint)}` : ""}`;
      });
      // First field with a configured hint that names a tool wins the top-level suggestion.
      const suggestedTool = Object.keys(err.fieldErrors)
        .map((field) => (opts?.hints?.[field] ? hintSuggestedTool(opts.hints[field]) : undefined))
        .find((tool): tool is string => !!tool);
      return {
        isError: true,
        content: [{ type: "text", text: `${base}\nField issues:\n${fieldParts.join("\n")}` }],
        structuredContent: {
          ...structuredBase,
          remediation: {
            text: `Field issues: ${fieldParts.map((p) => p.trim()).join("; ")}`,
            ...(suggestedTool ? { suggestedTool } : {}),
          },
        },
      };
    }
    if (err.status >= 500) {
      const text = `${base}\nThis is a transient upstream error — retry after a few seconds.`;
      return {
        isError: true,
        content: [{ type: "text", text }],
        structuredContent: {
          ...structuredBase,
          remediation: { text: "Transient upstream error — retry after a few seconds." },
        },
      };
    }
    return {
      isError: true,
      content: [{ type: "text", text: base }],
      structuredContent: structuredBase,
    };
  }

  const msg = err instanceof Error ? err.message : "Unknown error communicating with upstream";
  // Only a network failure is worth repeating as it is. Everything else used to be called transient too, and
  // an agent told to "retry in a moment" repeated for ever a call that could never work.
  if (!isNetworkError(err)) {
    const advice = "Read the reason before calling again: the same call may well fail again.";
    return {
      isError: true,
      content: [{ type: "text", text: `Operation ${operation} failed: ${msg}\n${advice}` }],
      structuredContent: { operation, message: msg, remediation: { text: advice } },
    };
  }
  // Network failure (AC5)
  const text = `Network error on ${operation}: ${msg}\nThis is a transient failure — retry in a moment.`;
  return {
    isError: true,
    content: [{ type: "text", text }],
    structuredContent: {
      operation,
      message: msg,
      remediation: { text: "Transient network failure — retry in a moment." },
    },
  };
}

const NETWORK_ERROR_CODES =
  /^(ECONN(RESET|REFUSED|ABORTED)|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|E(HOST|NET)UNREACH|UND_ERR_\w+)$/;

/** True when no answer came back: the connection failed, broke or ran out of time. */
export function isNetworkError(err: unknown): boolean {
  for (let e = err, depth = 0; e instanceof Error && depth < 5; e = e.cause, depth++) {
    if (e.name === "TimeoutError" || e.name === "AbortError") return true;
    // What Node's fetch says of any connection failure; the reason is in `cause`.
    if (e instanceof TypeError && e.message === "fetch failed") return true;
    const { code } = e as { code?: unknown };
    if (typeof code === "string" && NETWORK_ERROR_CODES.test(code)) return true;
  }
  return false;
}

/** True when an error is an upstream HTTP 401 (used to drive auth refresh-retry, Story 2.2). */
export function isUnauthorizedError(err: unknown): boolean {
  return err instanceof UpstreamHttpError && err.status === 401;
}

/**
 * Clear fail-soft error when an auth-requiring tool is called with no credentials
 * configured (Story 2.4). Returned before the tool executes — never a crash or a
 * confusing upstream 401.
 */
export function missingCredentialsError(operation: string): McpErrorContent {
  return toolError({
    operation,
    upstream: new Error("No credentials configured"),
    // Names only the two flows mcp-core still has (STR-E18-02). This is also the
    // remediation an operator sees after upgrading without migrating: a retired
    // credential variable is simply unknown, so the server boots and every
    // auth-requiring tool lands here instead of crashing at startup.
    remediation:
      "Configure authentication before calling this tool — service account " +
      "(MCP_SVC_TOKEN_URL + MCP_SVC_CLIENT_ID + MCP_SVC_CLIENT_SECRET) or a user key " +
      "(MCP_AUTH_USER_KEY), then retry.",
  });
}

export function inferRemediation(err: unknown, hints: Record<string, string>): string {
  if (err instanceof UpstreamHttpError && err.fieldErrors) {
    const suggestions = Object.entries(err.fieldErrors)
      .map(([field]) => hints[field] ?? null)
      .filter(Boolean);
    if (suggestions.length > 0) return suggestions.join("; ");
  }
  return Object.values(hints)[0] ?? "Review the input fields and retry.";
}

/**
 * One field issue of a 422 body, as text an agent can act on. The platform sends either strings or
 * `{ error, info }` objects (E22 22-18: `validatorIds: [object Object]` reached an agent before this).
 */
function describeFieldIssue(issue: unknown): string {
  if (typeof issue === "string") return issue;
  if (typeof issue === "object" && issue !== null) {
    const { error, info } = issue as { error?: unknown; info?: unknown };
    if (typeof error === "string") {
      const hasInfo =
        info !== undefined &&
        info !== null &&
        !(typeof info === "object" && Object.keys(info as object).length === 0);
      return hasInfo ? `${error} ${JSON.stringify(info)}` : error;
    }
    return JSON.stringify(issue);
  }
  return String(issue);
}

/** Keys a lone platform reason carries; any other key in `errors` names a field (or a `validation` map). */
const REASON_KEYS = new Set(["code", "message", "detail", "status"]);
/** Keys that make one item of an `errors` list a field issue rather than the request's reason. */
const FIELD_KEYS = ["field", "property", "path", "pointer", "source", "parameter"];

/**
 * The single reason inside { errors: { code, message } } (Digital Trust) or { errors: [ { status, detail, code } ] }
 * (Signature/Notification managers) — undefined for anything that lists fields, so those keep every issue.
 */
function nestedPlatformError(body: unknown): { message?: string; code?: string } | undefined {
  if (typeof body !== "object" || body === null || !("errors" in (body as object)))
    return undefined;
  const errors = (body as { errors: unknown }).errors;
  let one: unknown;
  if (Array.isArray(errors)) {
    if (errors.length !== 1) return undefined;
    one = errors[0];
    if (typeof one !== "object" || one === null || FIELD_KEYS.some((k) => k in (one as object)))
      return undefined;
  } else {
    one = errors;
    if (typeof one !== "object" || one === null) return undefined;
    if (!Object.keys(one).every((k) => REASON_KEYS.has(k))) return undefined;
  }
  const o = one as { message?: unknown; detail?: unknown; code?: unknown };
  const message =
    typeof o.detail === "string" ? o.detail : typeof o.message === "string" ? o.message : undefined;
  if (message === undefined) return undefined;
  return { message, ...(typeof o.code === "string" ? { code: o.code } : {}) };
}

/** The `code` beside a Digital Trust `validation` map; never a field map's own `code` field. */
function digitalTrustValidationCode(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const errors = (body as { errors?: unknown }).errors;
  if (typeof errors !== "object" || errors === null || Array.isArray(errors)) return undefined;
  const { code, validation } = errors as { code?: unknown; validation?: unknown };
  return typeof validation === "object" && validation !== null && typeof code === "string"
    ? code
    : undefined;
}

/** Longest text kept for one field's issues: a platform `info` can echo a whole submitted value. */
const FIELD_ISSUE_MAX_CHARS = 300;
function capIssue(text: string): string {
  return text.length <= FIELD_ISSUE_MAX_CHARS
    ? text
    : `${text.slice(0, FIELD_ISSUE_MAX_CHARS - 1)}…`;
}

export class UpstreamHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly fieldErrors?: Record<string, string>,
    /** Upstream-supplied error code (Story 6.6), e.g. `{code:'EvidenceCreateError'}`. */
    public readonly code?: string,
  ) {
    super(message);
    this.name = "UpstreamHttpError";
  }

  static async fromResponse(res: Response, operation: string): Promise<UpstreamHttpError> {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return UpstreamHttpError.fromParsedError(res.status, body, operation);
  }

  /**
   * Story 10.2: `fromResponse` above requires an UNCONSUMED `Response` (it calls
   * `res.json()` itself). But by the time a generated tool's error branch runs
   * (`tool.ts.hbs`), Hey API's `@hey-api/client-fetch` has ALREADY consumed the
   * response body to populate `response.error` — the SDK function's return value is
   * `{ data, error, request, response }` where `response: Response`'s body stream is
   * spent, but `response.response.status` (no body read needed) and `response.error`
   * (the pre-parsed body) are both still available. This variant accepts an
   * ALREADY-PARSED body instead of a raw `Response` to parse itself — same field-error/
   * message/code extraction logic, just skipping the redundant (and impossible, on an
   * already-consumed stream) `res.json()` call.
   */
  static fromParsedError(status: number, body: unknown, operation: string): UpstreamHttpError {
    let fieldErrors: Record<string, string> | undefined;
    if (
      (status === 422 || status === 400) &&
      body !== null &&
      typeof body === "object" &&
      "errors" in (body as object) &&
      // A single platform error ({ errors: { code, message } }) is a reason, not a list of fields.
      nestedPlatformError(body) === undefined
    ) {
      const errors = (body as { errors: unknown }).errors;
      // g-digital-trust-api ErrorResponseBody: { errors: { code, validation: { field: [messages] } } }.
      const validation =
        typeof errors === "object" && errors !== null && !Array.isArray(errors)
          ? (errors as { validation?: unknown }).validation
          : undefined;
      const fields =
        typeof validation === "object" && validation !== null && !Array.isArray(validation)
          ? validation
          : errors;
      if (typeof fields === "object" && fields !== null) {
        fieldErrors = {};
        for (const [k, v] of Object.entries(fields as Record<string, unknown>)) {
          fieldErrors[k] = capIssue(
            (Array.isArray(v) ? v : [v]).map(describeFieldIssue).join(", "),
          );
        }
        // An empty `errors` object is not a list of issues: the agent would see "Field issues:" and nothing.
        if (Object.keys(fieldErrors).length === 0) fieldErrors = undefined;
      }
    }

    // E21 21-06: EAD Factory's managers nest their reason — { errors: { code, message } } (Digital Trust) or
    // { errors: [ { detail, message, code } ] } (Signature/Notification managers).
    const nested = nestedPlatformError(body);
    const message =
      typeof body === "object" && body !== null && "message" in (body as object)
        ? String((body as { message: unknown }).message)
        : (nested?.message ?? `${operation} returned HTTP ${status}`);

    const code =
      typeof body === "object" && body !== null && "code" in (body as object)
        ? String((body as { code: unknown }).code)
        : (nested?.code ?? digitalTrustValidationCode(body));

    return new UpstreamHttpError(status, message, fieldErrors, code);
  }
}

/**
 * Render a parsed upstream error body as one line of text (Story E19 code review).
 *
 * Custom composite tools collect per-item failures into a result array instead of
 * throwing, so they need a string — but the SDK hands back an already-PARSED error
 * BODY, not an Error, and `String(body)` yields "[object Object]" (observed live
 * against production on 2026-09-04). Extract the useful fields, de-duplicating the
 * repeats that Nest's default error shape produces: `{statusCode, message:"Forbidden",
 * error:"Forbidden"}` must render as `Forbidden`, not `Forbidden: Forbidden`.
 */
export function describeUpstreamError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (typeof err === "object" && err !== null) {
    const o = err as Record<string, unknown>;
    const parts: string[] = [];
    for (const key of ["code", "message", "error"] as const) {
      const v = o[key];
      if (typeof v === "string" && v.length > 0 && !parts.includes(v)) parts.push(v);
    }
    if (parts.length > 0) return parts.join(": ");
    return JSON.stringify(err);
  }
  return String(err);
}

/** The `{ data, error, request, response }` envelope every Hey API SDK function returns. */
export interface SdkErrorEnvelope {
  error?: unknown;
  response?: { status?: number };
}

/**
 * Build an `UpstreamHttpError` from an SDK error branch (Story E19 code review).
 *
 * The generated tool template inlines this exact expression, and the composite custom
 * tools need it too. Living here rather than being copy-pasted per tool is what makes
 * it unit-testable: `products/*&#47;custom-tools/**` import `../api/sdk.gen.js`, which only
 * exists inside an emitted repo, so vitest cannot load those files at all.
 *
 * **Throw the result — do not hand it to `ctx.toolError`.** `toolError` returns a
 * structured object, so `executeWithAuthRetry`'s `isUnauthorizedError` never sees it and
 * a 401 loses its refresh-and-retry; it also drops `fieldErrors`, which only
 * `mapUpstreamError` renders. Throwing routes through both.
 */
export function upstreamFromSdkResponse(
  response: SdkErrorEnvelope | undefined,
  operation: string,
): UpstreamHttpError {
  return UpstreamHttpError.fromParsedError(
    response?.response?.status ?? 0,
    response?.error,
    operation,
  );
}
