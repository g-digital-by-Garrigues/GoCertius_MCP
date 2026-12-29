/**
 * createServer() — wires all @suite/mcp-core ports into a runnable MCP server.
 * Used by every emitted product server entry point.
 *
 * Sync tools:
 *   1. Zod input validation → mapZodError on failure
 *   2. Idempotency check → return cached if within window
 *   3. Auth token (lazy — only if credentials configured)
 *   4. Execute tool with ToolContext, cache result
 *
 * Pollable tools (MCP Tasks, STR-E7-03):
 *   1. Zod input validation
 *   2. Auth token
 *   3. Create SDK Task via registerToolTask → return CreateTaskResult immediately
 *   4. Background: run tool + update task store via captured RequestTaskStore ref
 *   5. SSE bridge: upstream events update task state when available (E7)
 */

import type { TaskStore } from "@modelcontextprotocol/sdk/experimental";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import type { ZodRawShape } from "zod";
import { z } from "zod";
import { AuthConfigError, detectAuthAdapter } from "./auth/detect.js";
import { CredentialRejectedError, HumanActionRequiredError } from "./auth/errors.js";
import { createBearerIntrospector } from "./auth/introspect.js";
import { RemoteOAuthSessions, readOAuthResourceConfig } from "./auth/oauth-resource.js";
import { RemoteUserKeySessions } from "./auth/remote-user-key.js";
import { executeWithAuthRetry, type ToolAuth } from "./auth/retry.js";
import type { AuthSession } from "./auth/session.js";
import { createAuthSession } from "./auth/session.js";
import { jwtExpiryMs } from "./auth/user-key.js";
import {
  toolError as buildToolError,
  inferRemediation,
  isToolRefusal,
  mapUpstreamError,
  mapZodError,
  missingCredentialsError,
  UpstreamHttpError,
} from "./errors/index.js";
import { createFileResolver, FileIngestionError } from "./files/index.js";
import { buildIdempotencyKeyHeader, IdempotencyCache } from "./idempotency.js";
import { createLogger } from "./logger.js";
import { withMetrics } from "./observability.js";
import { packageVersion } from "./package-version.js";
import {
  DOSSIER_CERTIFICATION_FAILED_MESSAGE,
  dossierCertifiedResult,
} from "./tasks/dossier-certification.js";
import type { BridgeTaskConfig } from "./tasks/sse-bridge.js";
import {
  dossierCertificationFilter,
  dossierCertificationTerminal,
  evidenceSealFilter,
  evidenceSealTerminal,
  extractCompanyIdFromJwt,
  notificationFilter,
  notificationTerminal,
  SseBridge,
  signatureRequestFilter,
  signatureRequestTerminal,
} from "./tasks/sse-bridge.js";
import {
  assertTaskStoreIsolatesCallers,
  createTaskStore,
  taskStoreForCaller,
} from "./tasks/task-store.js";
import type { PollConfig, PollStatusCheck } from "./tools/index.js";
import { type ToolContext, type ToolSpec, toolRequiresAuth } from "./tools/index.js";
import { HttpTransport, type RequestHandlerFactory } from "./transport/http.js";
import { type HttpRequestContext, httpRequestContext } from "./transport/request-context.js";
import { selectTransport } from "./transport/select.js";

/** What the server tells its clients it is. Its version is the package's, never the caller's to give. */
interface ServerInfo {
  name: string;
  version: string;
}

export interface ServerConfig {
  name: string;
  tools: ToolSpec[];
  /**
   * E22 22-20: `false` when the product's API has no notifications SSE endpoint (EAD Factory). The bridge is
   * chosen by tool name, so without this a tool sharing a name with a GoCertius/Suite one was wired to an
   * endpoint that does not exist, and its own bounded polling never ran. Default: enabled.
   */
  sseBridge?: boolean;
  /**
   * #139 — GoCertius and EAD Enterprise Suite only (product `authFlows: ["user-key"]`; EAD Factory has no user
   * keys and never sets it). In HTTP mode a caller may send its User Key (`Authorization: Bearer <User Key>`, or alone, #146):
   * the server exchanges it at `<MCP_API_BASE_URL ?? defaultApiBaseUrl>/user-keys/session` — the host every
   * generated tool calls, so the session is minted where it will be used — and runs the call on that session.
   * Absent: the HTTP transport behaves exactly as before.
   */
  remoteUserKey?: { defaultApiBaseUrl: string };
}

/**
 * The session a tool call runs on (#139).
 * - stdio: the server's own (MCP_AUTH_USER_KEY or service account).
 * - HTTP: never the server's own. The caller sent either its session token (`jwt` — the caller's to renew,
 *   so there is no session here) or its User Key, whose per-key session the transport opened.
 */
function sessionForCall(
  httpCtx: HttpRequestContext | undefined,
  serverSession: AuthSession | null,
): AuthSession | null {
  if (!httpCtx) return serverSession;
  if (httpCtx.jwt) return null;
  return httpCtx.authSession ?? null;
}

/**
 * A result-cache key confined to the caller (code review 2026-12-16). stdio has one caller and keeps the plain
 * key; over HTTP the same input from two callers must never share a cached result or a replayed task.
 * Exported for tests only.
 */
export function callerScopedKey(key: string, httpCtx: HttpRequestContext | undefined): string {
  if (!httpCtx) return key;
  // The type says a request names its caller. One built without (a cast, a hand-made context)
  // must not put every such request in one bucket: that would be the shared cache again.
  if (typeof httpCtx.callerId !== "string" || httpCtx.callerId.length === 0) {
    throw new Error("callerScopedKey: the request names no caller to confine the cache to");
  }
  return `${httpCtx.callerId}:${key}`;
}

/** Whose results a write makes out of date: the credential behind the call; over stdio there is one. */
function callerOf(httpCtx: HttpRequestContext | undefined): string {
  return httpCtx?.callerId ?? "";
}

/** The platform said no, or the call never reached it: nothing has changed. */
function changedNothing(err: unknown): boolean {
  if (
    err instanceof FileIngestionError ||
    err instanceof HumanActionRequiredError ||
    err instanceof CredentialRejectedError ||
    isToolRefusal(err)
  ) {
    return true;
  }
  return err instanceof UpstreamHttpError && err.status >= 400 && err.status < 500;
}

/**
 * Runs a tool and, when it is one that writes, drops what this caller had saved (IdempotencyCache.noteWrite).
 * Also after a failure that does not say that nothing changed: a call that was cut short may have gone through.
 */
async function executeNotingWrites(
  tool: ToolSpec,
  input: unknown,
  ctx: ToolContext,
  saved: IdempotencyCache | undefined,
  caller: string,
): Promise<unknown> {
  const writes = tool.annotations?.readOnlyHint !== true && !tool.operatesOnServerSession;
  const began = saved?.beginWrite() ?? 0;
  try {
    const result = await tool.execute(input, ctx);
    if (writes) saved?.noteWrite(caller, began);
    return result;
  } catch (err) {
    if (writes && !changedNothing(err)) saved?.noteWrite(caller, began);
    throw err;
  }
}

/** A saved result, saying that it is one: the tool has not run again. */
export function asSavedResult<T extends object>(result: T, savedAt?: number): T {
  const { content, _meta } = result as { content?: unknown[]; _meta?: object };
  const when =
    savedAt === undefined
      ? "earlier"
      : `${Math.max(0, Math.round((Date.now() - savedAt) / 1000))} s ago`;
  return {
    ...result,
    ...(content
      ? {
          content: [
            ...content,
            {
              type: "text",
              text: `Saved answer: this same call already ran ${when} and has NOT been run again. This is what it answered then.`,
            },
          ],
        }
      : {}),
    _meta: { ..._meta, replayed: true },
  };
}

/** Requests answered with a task that already existed, by their abort signal (the SDK copies the rest). */
const replayedRequests = new WeakSet<object>();

/** What to check when the credential behind a call is refused — the caller's header key or the server's own. */
function credentialRemediation(httpCtx: HttpRequestContext | undefined): string {
  if (httpCtx?.oauth) {
    return "The EADTrust ID sign-in is no longer valid. Sign in again from your MCP client, then retry.";
  }
  return httpCtx?.authSession
    ? "Check the User Key your MCP client sends — user keys expire and can be revoked. Retrying with the same key will not help."
    : "Check MCP_AUTH_* credentials in your server config.";
}

/**
 * Per-tool SSE bridge wiring — returns null for tools without upstream SSE events.
 * Exported for tests.
 */
export function getSseBridgeConfig(
  toolName: string,
  input: Record<string, unknown>,
): BridgeTaskConfig | null {
  switch (toolName) {
    case "evidence_seal":
      return {
        filter: evidenceSealFilter(String(input.id ?? input.evidenceGroupId ?? "")),
        terminal: evidenceSealTerminal,
        resultExtractor: (e) => e.data,
      };
    case "notification_request_create":
    case "notification_request_send":
      return {
        filter: notificationFilter(String(input.id ?? input.notificationRequestId ?? "")),
        terminal: notificationTerminal,
        resultExtractor: (e) => e.data,
      };
    case "signature_request_create":
      return {
        filter: signatureRequestFilter(String(input.id ?? input.requestId ?? "")),
        terminal: signatureRequestTerminal,
        resultExtractor: (e) => e.data,
      };
    case "dossier_certify":
    case "dossier_group_certify":
      // dossier_certify names the dossier `dossierId`; dossier_group_certify creates it under the
      // `id` it is given. A dossier is certified again after a failure, under the same id, so
      // the outcome of an earlier attempt must not reach this task.
      return {
        filter: dossierCertificationFilter(String(input.dossierId ?? input.id ?? "")),
        terminal: dossierCertificationTerminal,
        resultExtractor: (e) => dossierCertifiedResult(e.data.dossierId),
        ignoreEventsBeforeTask: true,
        failureMessage: () => DOSSIER_CERTIFICATION_FAILED_MESSAGE,
      };
    default:
      return null;
  }
}

/**
 * True when this process is a shared / multi-tenant HTTP deployment (STR-E18-04).
 *
 * The exact-string test is deliberate. `transport/http.ts` already gates every
 * public-mode protection on `process.env.MCP_HTTP_PUBLIC === "true"` and warns at boot
 * when the variable is set to something that is not exactly that ("TRUE", "1", "yes").
 * A second, looser reading of the same variable here would let the advertised tool
 * surface and the transport's protections disagree about whether the deployment is
 * public, which is worse than either answer on its own.
 *
 * Process-level, never per-request: the stateless HTTP factory builds a fresh
 * `McpServer` for every request, but this answer cannot change between them.
 */
function isSharedHttpDeployment(): boolean {
  return process.env.MCP_HTTP_PUBLIC === "true";
}

/**
 * Drops the tools that must not exist in a shared / multi-tenant deployment, logging
 * each omission once (STR-E18-04).
 *
 * A tool declaring `operatesOnServerSession` (today: `session_login`) acts on the
 * SERVER's own credential. On a shared server there is no such thing to act on: every
 * caller arrives with its own `Authorization: Bearer` token, and a server-side
 * credential — if the operator configured one at all — is the OPERATOR's. Calling the
 * tool would therefore either do nothing useful or re-authenticate as the operator and
 * hand the operator's identity back to whichever client asked. Refusing to register it
 * means it never appears in `tools/list` and a `tools/call` for it fails as an unknown
 * tool, which is the honest answer; an agent never discovers it and reasons about why
 * it keeps failing.
 *
 * Called ONCE per process, before either registration loop, for two reasons: the log
 * line is then a startup fact rather than per-request noise, and the stateless HTTP
 * factory and the stdio path cannot drift apart — a gate in only one of them is a hole.
 *
 * Exported for tests only (same seam as `registerPollableTool`); deliberately NOT
 * re-exported from index.ts, so it is not part of the package's public surface.
 */
export function selectRegistrableTools(
  tools: ToolSpec[],
  log: ReturnType<typeof createLogger>,
): ToolSpec[] {
  if (!isSharedHttpDeployment()) return tools;
  const registrable: ToolSpec[] = [];
  for (const tool of tools) {
    if (tool.operatesOnServerSession) {
      // `{ tool }` only: logger.ts filters log fields against an allow-list, so a
      // `reason` key would be silently dropped — the reason lives in the message.
      log.info(
        { tool: tool.name },
        `Tool "${tool.name}" is NOT registered: MCP_HTTP_PUBLIC=true marks this server as ` +
          "shared, so it holds no credential session of its own for the tool to act on — " +
          "each caller authenticates with its own Bearer token (STR-E18-04).",
      );
      continue;
    }
    registrable.push(tool);
  }
  return registrable;
}

/**
 * Tasks that can answer an identical call, over all callers. They have a cache of their own, and a large one:
 * in the results' cache other callers' calls could push one out within its window, and the next identical call
 * would then seal or send again. A caller has at most MAX_TASKS_PER_CALLER of them at once.
 */
const MAX_REPLAYED_TASKS = 100_000;

/** What the process shares with every McpServer it builds: the tools and what they run on. */
export interface ToolRegistrationDeps {
  /** The tools to register — already settled for this deployment (selectRegistrableTools). */
  tools: ToolSpec[];
  /** The server's own session (stdio). Over HTTP a call runs on its caller's (sessionForCall). */
  authSession: AuthSession | null;
  idempotency: IdempotencyCache;
  /** The tasks that answer an identical call. Apart from `idempotency`: see MAX_REPLAYED_TASKS. */
  replays: IdempotencyCache;
  sseBridge: SseBridge | null;
  log: ReturnType<typeof createLogger>;
}

/**
 * The most elements (array items and object properties, at any depth) one tool call may carry. The SDK checks
 * nothing unless told (GHSA-46jr-4wx8-v453): one call with a huge array could take the memory every caller
 * shares. About 5,000 recipients in one bulk call; approved by Hugo, 2026-12-22 (E23, P1).
 */
export const MAX_TOOL_INPUT_ELEMENTS = 50_000;

/**
 * A call that asks for a task and fails before there is one has to answer with a protocol error. The SDK
 * instead turns the failure into a tool result and then rejects that result for not being a task, so the caller
 * read "Invalid task creation result" and never why: too many tasks, too large an input, legal texts to accept.
 */
function reportTaskCreationErrors({ server }: McpServer): void {
  const setRequestHandler = server.setRequestHandler.bind(server) as (
    schema: unknown,
    handler: (request: unknown, extra: unknown) => unknown,
  ) => void;
  server.setRequestHandler = ((schema: unknown, handler: (r: unknown, e: unknown) => unknown) => {
    if (schema !== CallToolRequestSchema) return setRequestHandler(schema, handler);
    setRequestHandler(schema, async (request, extra) => {
      const result = (await handler(request, extra)) as Partial<CallToolResult> & {
        task?: unknown;
      };
      const asksForTask = (request as { params?: { task?: unknown } }).params?.task !== undefined;
      if (asksForTask && result.isError && result.task === undefined) {
        const texts = (result.content ?? []).flatMap((c) => (c.type === "text" ? [c.text] : []));
        throw new McpError(ErrorCode.InvalidParams, texts.join("\n") || "The task was not created");
      }
      const { signal } = extra as { signal?: object };
      if (signal && replayedRequests.has(signal)) return asSavedResult(result);
      return result;
    });
  }) as typeof server.setRequestHandler;
}

/** An McpServer with every tool registered, keeping its tasks in `taskStore`. */
function buildMcpServer(
  info: ServerInfo,
  deps: ToolRegistrationDeps,
  taskStore: TaskStore,
): McpServer {
  const mcpServer = new McpServer({ name: info.name, version: info.version }, {
    capabilities: {
      tasks: { requests: { tools: { call: {} } } },
    },
    taskStore,
    maxToolInputElements: MAX_TOOL_INPUT_ELEMENTS,
    // biome-ignore lint/suspicious/noExplicitAny: ServerOptions under exactOptionalPropertyTypes
  } as any);
  reportTaskCreationErrors(mcpServer); // before the first tool: that is when the SDK sets its handler
  for (const tool of deps.tools) {
    if (tool.pollable) {
      registerPollableTool(
        mcpServer,
        tool,
        deps.authSession,
        deps.replays,
        deps.sseBridge,
        deps.log,
        info.name,
        info.version,
        deps.idempotency,
      );
    } else {
      registerSyncTool(
        mcpServer,
        tool,
        deps.authSession,
        deps.idempotency,
        deps.log,
        info.name,
        info.version,
      );
    }
  }
  return mcpServer;
}

/**
 * What the HTTP transport calls for every request: a fresh McpServer whose task store is the
 * caller's view of `taskStore`. The view is built from the request's own context, handed over by
 * the transport, and not looked up from the async context when a task is read or completed: a
 * task's result is stored from background work and from the events bridge, whose callbacks run
 * in the async context of whichever request opened the stream.
 *
 * Exported for tests (task-isolation.test.ts drives a real HttpTransport through it); not
 * re-exported from index.ts.
 */
export function createHttpRequestHandlerFactory(
  info: ServerInfo,
  deps: ToolRegistrationDeps,
  taskStore: TaskStore,
): RequestHandlerFactory {
  return async (reqTransport, context) => {
    const requestServer = buildMcpServer(
      info,
      deps,
      taskStoreForCaller(taskStore, context.callerId),
    );
    // biome-ignore lint/suspicious/noExplicitAny: SDK transport type mismatch under exactOptionalPropertyTypes
    await requestServer.connect(reqTransport as any);
    return requestServer;
  };
}

export async function createServer(config: ServerConfig): Promise<void> {
  const log = createLogger();
  const info: ServerInfo = { name: config.name, version: packageVersion() };
  const idempotency = new IdempotencyCache();
  const replays = new IdempotencyCache(MAX_REPLAYED_TASKS);
  // Process-wide, not per-session/per-request (Story 4.1): one instance keeps Tasks working
  // across separate stateless HTTP requests. Over HTTP no request reaches it directly: each
  // gets a store bound to its caller (taskStoreForCaller), so a task is found only by the
  // credential that created it. stdio has one caller and uses it as is.
  const taskStore = createTaskStore();

  // Fail-closed (retro review 2026-09-02). This used to catch AuthConfigError, log it
  // and continue with authSession = null: the server came up reporting healthy while
  // every upstream call went out unauthenticated, and the configured credential was
  // silently ignored — the first symptom was a 401 far from the cause. STR-E15-04's
  // own epic doc called that "worse than refusing to start", so now it refuses.
  // A genuinely empty environment still boots (detectAuthAdapter returns null,
  // FR-E-013) — only a misconfiguration throws.
  let authSession: AuthSession | null = null;
  try {
    const adapter = detectAuthAdapter();
    if (adapter) authSession = createAuthSession(adapter);
  } catch (err) {
    if (err instanceof AuthConfigError) {
      log.error({ err }, `Auth config error — refusing to start: ${err.message}`);
    } else {
      log.error({ err }, "Unexpected error while detecting auth configuration.");
    }
    throw err;
  }

  const BASE_URL = process.env.MCP_API_BASE_URL ?? "";

  // SSE bridge — connects lazily when first pollable task is registered (E7, STR-E7-01).
  // Persistence: MCP_BRIDGE_STATE_FILE env var (STR-E13-02); omit to disable.
  // Never over HTTP (E23, P4): it listens on the server's own credential, so a shared server that had one
  // configured would match its operator's company events against its callers' tasks. Callers' tasks end by
  // their own polling there.
  const transport = selectTransport();
  const sseBridge: SseBridge | null =
    config.sseBridge === false || transport instanceof HttpTransport
      ? null
      : new SseBridge(
          async () => {
            const token = await authSession?.getToken().catch(() => null);
            if (!token) return null;
            const companyId = extractCompanyIdFromJwt(token);
            if (!companyId) {
              log.warn(
                "SSE bridge: companyId not in JWT — SSE unavailable, background execution active.",
              );
              return null;
            }
            return `${BASE_URL}/notifications/sse/${encodeURIComponent(companyId)}`;
          },
          async () => {
            const token = await authSession?.getToken();
            return token ?? "";
          },
          process.env.MCP_BRIDGE_STATE_FILE,
          (toolName, filterKey) => getSseBridgeConfig(toolName, { id: filterKey }),
        );
  if (!sseBridge) log.info("SSE bridge not used here: pollable tools use their own polling.");

  // STR-E18-04: settle the registered tool surface ONCE, before either registration
  // loop below, so the stateless HTTP factory (which rebuilds an McpServer per request)
  // and the stdio path always advertise the same tools, and any withheld-tool log line
  // is emitted a single time at startup.
  const registrableTools = selectRegistrableTools(config.tools, log);
  const registrationDeps: ToolRegistrationDeps = {
    tools: registrableTools,
    authSession,
    idempotency,
    replays,
    sseBridge,
    log,
  };

  if (transport instanceof HttpTransport) {
    // Wire SSE bridge status into /healthz (STR-E8-03)
    transport.setSseStatusProvider(() => sseBridge?.connectionStatus() ?? "unused");

    // Inbound Bearer introspection (Story 2.3) — opt-in via MCP_SVC_INTROSPECT_URL.
    // Fail-soft: a misconfiguration logs and leaves introspection disabled; boot continues.
    try {
      const bearerVerifier = createBearerIntrospector();
      if (bearerVerifier) {
        transport.setBearerVerifier(bearerVerifier);
        log.info("Inbound Bearer introspection enabled (RFC 7662).");
      }
    } catch (err) {
      if (err instanceof AuthConfigError) {
        log.error({ err }, `Bearer introspection config error: ${err.message}`);
      } else {
        throw err;
      }
    }

    // #139 — GoCertius and EAD Enterprise Suite: accept the caller's User Key (Authorization, or X-API-Key since #146).
    // Same host resolution as every generated tool (`MCP_API_BASE_URL ?? <product default>`).
    if (config.remoteUserKey) {
      // Exactly the tools' own resolution (`??`), so the session is always minted on the host it is sent to.
      // Present-but-blank (an unresolved ${...}, an env file copied from .env.example) breaks the tools as
      // well as the exchange; it is not papered over for one of them (review of 1343c13: the exchange then
      // worked and every tool call failed as "transient"). It is said loudly at boot instead.
      const configuredBaseUrl = process.env.MCP_API_BASE_URL;
      if (configuredBaseUrl !== undefined && configuredBaseUrl.trim() === "") {
        log.warn(
          { transport: "http" },
          "MCP_API_BASE_URL is set but empty — every tool call and every User Key exchange will fail " +
            `(503). Remove the variable to use ${config.remoteUserKey.defaultApiBaseUrl}, or set the API root.`,
        );
      }
      const exchangeBaseUrl = configuredBaseUrl ?? config.remoteUserKey.defaultApiBaseUrl;
      transport.setRemoteUserKeySessions(new RemoteUserKeySessions(exchangeBaseUrl));
      log.info(
        { transport: "http" },
        "Callers may authenticate with their own User Key (Authorization: Bearer <User Key>, the key alone, or X-API-Key).",
      );

      // #143 — hosted deployments only. A partial configuration throws: the server does not start.
      const oauth = readOAuthResourceConfig();
      if (oauth) {
        transport.setOAuthSessions(new RemoteOAuthSessions(oauth, exchangeBaseUrl));
        log.info(
          { transport: "http" },
          `Callers may also sign in with EADTrust ID (${oauth.issuer}), as ${oauth.resourceUrl}.`,
        );
      }
    }

    // Stateless mode (Story 4.1, ADR-A8 amended): a fresh McpServer is constructed and
    // connected for EVERY request (matching the MCP SDK's own stateless reference example),
    // sharing the process-wide authSession/idempotency/sseBridge singletons and seeing the
    // process-wide task store only through its caller's view of it. That view names the
    // owner; the store is what hides a task from the others, so it is asked before listening.
    await assertTaskStoreIsolatesCallers(taskStore);
    transport.setRequestHandlerFactory(
      createHttpRequestHandlerFactory(info, registrationDeps, taskStore),
    );

    log.info({ transport: "http" }, `Starting ${info.name} v${info.version}`);
    await transport.start();

    process.on("SIGTERM", () => {
      sseBridge?.stop();
      process.exit(0);
    });
  } else {
    const mcpServer = buildMcpServer(info, registrationDeps, taskStore);
    // A message the transport cannot read is skipped (not JSON-RPC) or ends the transport (over
    // STDIO_MAX_MESSAGE_BYTES). The SDK reports it here and nowhere else: unlogged, the server
    // would be gone for its client with nothing said.
    mcpServer.server.onerror = (err) => {
      log.error({ err, transport: "stdio" }, "MCP transport error");
    };

    log.info({ transport: "stdio" }, `Starting ${info.name} v${info.version}`);
    await mcpServer.connect(transport);

    process.on("SIGTERM", async () => {
      sseBridge?.stop();
      await mcpServer.close();
      process.exit(0);
    });
  }
}

// ── Sync tool ─────────────────────────────────────────────────────────────────

// Exported for tests only (STR-E18-04), mirroring `registerPollableTool`'s existing
// seam: it lets a test drive a real McpServer through the sync path and assert what
// lands in ctx.auth and whether the 401 retry fires. Deliberately NOT re-exported from
// index.ts — it is not part of the package's public surface.
export function registerSyncTool(
  mcpServer: McpServer,
  tool: ToolSpec,
  authSession: AuthSession | null,
  idempotency: IdempotencyCache,
  log: ReturnType<typeof createLogger>,
  pkg: string,
  version: string,
): void {
  const inputShape = extractZodShape(tool.inputSchema);

  mcpServer.registerTool(
    tool.name,
    {
      description: tool.description,
      inputSchema: inputShape,
      ...(tool.annotations ? { annotations: tool.annotations } : {}),
      ...(tool.outputSchema ? { outputSchema: outputSchemaForRegister(tool.outputSchema) } : {}),
    },
    // biome-ignore lint/suspicious/noExplicitAny: registerTool's return-type overload narrows once outputSchema is set; SDK validates the real shape at runtime
    (async (rawArgs: any, _extra: any) => {
      const parseResult = tool.inputSchema.safeParse(rawArgs);
      if (!parseResult.success) return mapZodError(parseResult.error);
      const input = parseResult.data as unknown;

      const httpCtx = httpRequestContext.getStore();
      const idempKey = callerScopedKey(
        IdempotencyCache.computeKey(tool.name, input as Record<string, unknown>),
        httpCtx,
      );
      const cached = idempotency.find(tool.name, idempKey);
      if (cached) {
        return asSavedResult(cached.result as ReturnType<typeof buildMcpResult>, cached.savedAt);
      }
      // ADR-A4-shaped key exposed to tools via ctx.getIdempotencyKey() (Story 4.5) —
      // distinct from idempKey above, which is the internal LRU cache key.
      const idempotencyKeyHeader = buildIdempotencyKeyHeader(pkg, version, tool.name, input);

      // HTTP mode: the caller's credential — its session JWT, or the session opened from its
      // User Key (#139) — never the server's own (sessionForCall).
      // `operatesOnServerSession` tools get no injected token at all (STR-E18-04, which
      // replaced a hardcoded comparison of tool.name against the session_login literal):
      // re-establishing the session IS their job, so the stale token is meaningless to
      // them — they reach the session through ctx.reauthenticate instead.
      const session = sessionForCall(httpCtx, authSession);
      let auth = null;
      if (httpCtx?.jwt) {
        auth = { token: httpCtx.jwt, expiresAt: Number.POSITIVE_INFINITY };
      } else if (session && !tool.operatesOnServerSession) {
        try {
          const token = await session.getToken();
          auth = { token, expiresAt: Date.now() + 3600_000 };
        } catch (err) {
          return buildToolError({
            operation: tool.name,
            upstream: err,
            remediation:
              err instanceof HumanActionRequiredError
                ? err.remediation
                : credentialRemediation(httpCtx),
          });
        }
      }

      // Missing-credential fail-soft (Story 2.4): clear error instead of a confusing upstream 401.
      if (!auth && toolRequiresAuth(tool)) {
        return missingCredentialsError(tool.name);
      }

      // 401 refresh-retry-once: only for a session the server can renew — its own, or the one
      // it opened from the caller's User Key (#139). Excluded for a per-request session JWT
      // (the token is the caller's, not ours to refresh) and for
      // `operatesOnServerSession` tools (STR-E18-04, was a hardcoded name check) — the
      // generic retry would re-exchange the credential and then re-run a tool whose
      // whole purpose is that exchange.
      const canRefresh = !httpCtx?.jwt && session !== null && !tool.operatesOnServerSession;

      try {
        const transport = httpCtx ? "http" : "stdio";
        const result = await executeWithAuthRetry(
          (retryAuth) => {
            const ctx = buildToolContext(
              idempotencyKeyHeader,
              retryAuth,
              mcpServer,
              idempotency,
              session,
            );
            const run = () => executeNotingWrites(tool, input, ctx, idempotency, callerOf(httpCtx));
            return withMetrics(tool.name, run, {
              ...(tool.pollable !== undefined ? { pollable: tool.pollable } : {}),
              transport,
            });
          },
          auth,
          { authSession: session, canRefresh },
        );
        const mcpResult = buildMcpResult(result, tool.outputSchema !== undefined);
        idempotency.set(
          tool.name,
          idempKey,
          mcpResult,
          tool.idempotencyWindowSeconds,
          tool.keepSavedAnswer ? undefined : callerOf(httpCtx),
        );
        return mcpResult;
      } catch (err) {
        if (isMcpError(err)) return err as ReturnType<typeof buildMcpResult>;
        if (err instanceof FileIngestionError) return err.toMcpError();
        if (err instanceof HumanActionRequiredError) {
          return buildToolError({
            operation: tool.name,
            upstream: err,
            remediation: err.remediation,
          });
        }
        // The re-exchange after an upstream 401 was refused: the key is bad, not the network
        // (mapUpstreamError would call it transient and invite a retry loop).
        if (err instanceof CredentialRejectedError) {
          return buildToolError({
            operation: tool.name,
            upstream: err,
            remediation: credentialRemediation(httpCtx),
          });
        }
        log.error({ tool: tool.name, err }, "Tool execution error");
        return mapUpstreamError(err, { operation: tool.name });
      }
    }) as any,
  );
}

// ── Pollable tool (MCP Tasks, STR-E7-03) ─────────────────────────────────────

// Exported for test coverage of the pollable registration path (Story 1.3 review, D1).
export function registerPollableTool(
  mcpServer: McpServer,
  declared: ToolSpec,
  authSession: AuthSession | null,
  replays: IdempotencyCache,
  sseBridge: SseBridge | null,
  log: ReturnType<typeof createLogger>,
  pkg: string,
  version: string,
  /** The sync tools' saved results, which this tool's write makes out of date. */
  saved?: IdempotencyCache,
): void {
  // Runs in the background, in the async context of the request that created the task.
  const tool: ToolSpec = {
    ...declared,
    execute: (input, ctx) =>
      executeNotingWrites(declared, input, ctx, saved, callerOf(httpRequestContext.getStore())),
  };
  const inputShape = extractZodShape(tool.inputSchema);

  mcpServer.experimental.tasks.registerToolTask(
    tool.name,
    {
      description: tool.description,
      inputSchema: inputShape,
      ...(tool.annotations ? { annotations: tool.annotations } : {}),
      ...(tool.outputSchema ? { outputSchema: outputSchemaForRegister(tool.outputSchema) } : {}),
      execution: { taskSupport: tool.taskSupport ?? "required" },
    },
    {
      // biome-ignore lint/suspicious/noExplicitAny: registerToolTask handler types are complex generic; SDK provides runtime safety
      createTask: async (rawArgs: any, extra: any) => {
        const parseResult = tool.inputSchema.safeParse(rawArgs);
        if (!parseResult.success) {
          throw new Error(mapZodError(parseResult.error).content[0].text);
        }
        const input = parseResult.data as Record<string, unknown>;

        // HTTP mode: per-request JWT takes precedence. Same `operatesOnServerSession`
        // exclusion as the sync path (STR-E18-04): the flag is a property of the tool,
        // not of the registration path, so it must hold here too even though no pollable
        // tool declares it today.
        const httpCtx = httpRequestContext.getStore();
        const session = sessionForCall(httpCtx, authSession);
        let auth = null;
        if (httpCtx?.jwt) {
          auth = { token: httpCtx.jwt, expiresAt: Number.POSITIVE_INFINITY };
        } else if (session && !tool.operatesOnServerSession) {
          const token = await session.getToken().catch((err: unknown) => {
            // The agent must learn that a person has to act, not just that auth failed.
            if (err instanceof HumanActionRequiredError) {
              throw new Error(`${err.message} ${err.remediation}`);
            }
            // ...and that a refused key will not clear by calling again (same advice as the sync path).
            if (err instanceof CredentialRejectedError) {
              throw new Error(`${err.message} ${credentialRemediation(httpCtx)}`);
            }
            throw err;
          });
          auth = { token, expiresAt: Date.now() + 3600_000 };
        }

        // Missing-credential fail-soft (Story 2.4): clear error before creating a task.
        if (!auth && toolRequiresAuth(tool)) {
          throw new Error(missingCredentialsError(tool.name).content[0].text);
        }

        // Pollable-path idempotency (Story 1.3 review, D1): a task-unaware client whose
        // blocking tools/call timed out mid-poll (taskSupport "optional" holds the
        // response open for the whole composite) will retry with identical input.
        // Without this, every retry created a NEW task re-running the entire operation
        // (duplicate uploads / sealed groups). Replay within the tool's window returns
        // the SAME task — task-aware and task-unaware retries both converge on the
        // original task, whose result the SDK then serves from the caller's task store.
        // Keyed by (caller, tool, input) over HTTP, as the sync path's cache is: the same
        // input from another caller is another task. stdio has one caller: (tool, input).
        const replayKey = callerScopedKey(IdempotencyCache.computeKey(tool.name, input), httpCtx);
        const replayed = replays.get(tool.name, replayKey);
        if (replayed) {
          // Perhaps still being created, by an identical call that came just before (see below).
          const replayedTask = (await replayed) as { taskId: string };
          // A caller over its task limit loses its oldest finished tasks, and a cancelled one has no result to
          // give. The operation did run, so it is not run again here (a second seal, a second sending): the
          // agent is told where to look instead.
          const kept = (await Promise.resolve(
            // biome-ignore lint/suspicious/noExplicitAny: RequestTaskStore not exported from public SDK surface
            (extra.taskStore as any).getTask(replayedTask.taskId),
          ).catch(() => null)) as { status: string } | null;
          if (!kept || kept.status === "cancelled") {
            const why = kept
              ? "its task was cancelled: that ends the wait, not the operation, which may have gone through"
              : "its task is no longer kept: the server keeps a limited number of finished tasks per caller";
            throw new Error(
              `${tool.name} already ran with this same input, and ${why}. Do not repeat the call; read the current state of what it worked on.`,
            );
          }
          log.info(
            { tool: tool.name },
            "Pollable replay within idempotency window — returning the original task",
          );
          if (extra.signal) replayedRequests.add(extra.signal);
          return { task: replayedTask };
        }

        // ADR-A4-shaped key exposed to tools via ctx.getIdempotencyKey() (Story 4.5).
        const idempotencyKeyHeader = buildIdempotencyKeyHeader(pkg, version, tool.name, input);
        const ctx = buildToolContext(idempotencyKeyHeader, auth, mcpServer, replays, session);

        // sseOnly tools wait for human action (signature, notification read) — use 7-day TTL.
        // Other pollable tools use 24h, and so does an sseOnly tool whose wait is bounded by
        // its own polling.
        const ttl = tool.sseOnly && !tool.pollForCompletion ? 7 * 86_400_000 : 86_400_000;
        // The key is taken before anything is waited for: of two identical calls that arrive together, the
        // second finds the first one's task on its way instead of starting the operation too.
        // biome-ignore lint/suspicious/noExplicitAny: RequestTaskStore not exported from public SDK surface
        const creation = Promise.resolve((extra.taskStore as any).createTask({ ttl }));
        replays.set(tool.name, replayKey, creation, tool.idempotencyWindowSeconds);
        const task = await creation.catch((err: unknown) => {
          if (replays.get(tool.name, replayKey) === creation) replays.delete(tool.name, replayKey);
          throw err;
        });
        replays.set(tool.name, replayKey, task, tool.idempotencyWindowSeconds);
        // biome-ignore lint/suspicious/noExplicitAny: same as above
        const capturedStore: any = extra.taskStore;
        const taskId = task.taskId as string;
        // Forgets the task, so that the next identical call runs. (Only while the cache still holds this
        // task, not a later one.) For a task whose work never started, or that can be started again.
        const forgetReplay = () => {
          const cached = replays.get(tool.name, replayKey) as { taskId?: string } | undefined;
          if (cached?.taskId === taskId) replays.delete(tool.name, replayKey);
        };

        // Register with SSE bridge if this tool has upstream events
        const bridgeCfg = sseBridge ? getSseBridgeConfig(tool.name, input) : null;

        // An event-driven task can learn its outcome from the bridge, from the call that starts
        // the work (when it fails) and from the tool's own polling. The first to report ends the
        // task; the others then find it settled and store nothing.
        // A failed task must not answer the retry, and neither must one that ended because its
        // time was up (`final: false`): that result says the work goes on, and a later identical
        // call has to find out how it ended, not be told again that it has not.
        let settled = false;
        const settle = async (
          status: "completed" | "failed",
          payload: object,
          final = true,
        ): Promise<boolean> => {
          if (settled) return false;
          settled = true;
          if (status === "failed" || !final) forgetReplay();
          const stored = await safeStoreTaskResult(
            capturedStore,
            taskId,
            status,
            payload,
            log,
            tool.name,
          );
          // The store takes no result for a task its client cancelled. That task has none to
          // give, so it must not be what the next identical call is answered with.
          if (!stored) forgetReplay();
          return stored;
        };

        // A bounded task: one that ends on the event but also has its own polling as a time
        // limit. It does not depend on the stream, and it can check an event against the
        // resource's present state.
        const bounded = Boolean(tool.sseOnly && tool.pollForCompletion);
        // Both set by the background run once the call that starts the work has been accepted.
        let accepted = false;
        let confirmEvent: PollConfig["confirmEvent"];

        if (sseBridge && bridgeCfg) {
          const filterKey = String(
            input.id ??
              input.requestId ??
              input.evidenceGroupId ??
              input.notificationRequestId ??
              input.dossierId ??
              taskId,
          );
          sseBridge.registerTask({
            taskId,
            // The name and key are what the bridge writes to its state file, to listen again
            // after a restart. A bounded task is not written: restored, it would have no polling
            // to end it, and its client is gone with the process that was answering it.
            ...(bounded ? {} : { toolName: tool.name, filterKey }),
            ...bridgeCfg,
            onComplete: async (result) => {
              const stored = await settle(
                "completed",
                buildCallToolResultPayload(result, tool.outputSchema !== undefined),
              );
              if (stored) log.info({ tool: tool.name }, `SSE: task ${taskId} completed`);
            },
            onFail: async (error) => {
              const stored = await settle("failed", buildErrorResultPayload(error));
              if (stored) log.warn({ tool: tool.name }, `SSE: task ${taskId} failed — ${error}`);
            },
            ...(bounded
              ? {
                  // When the bridge cannot reach the stream, the polling is what ends the task.
                  onUnavailable: async (reason: string) => {
                    log.warn(
                      { tool: tool.name },
                      `SSE unavailable for task ${taskId} (${reason}) — its polling decides`,
                    );
                  },
                  // An event is this task's outcome only if it fits what the resource shows.
                  // Where the operation can be repeated on the same resource, nothing that
                  // arrives before the starting call is accepted can be: it is an earlier
                  // attempt's. A refused event costs nothing, the polling still ends the task.
                  accept: async (outcome: "completed" | "failed") => {
                    if (!accepted) return !bridgeCfg.ignoreEventsBeforeTask;
                    const confirm = confirmEvent;
                    if (!confirm) return true;
                    // The stream cannot wait on a check that does not answer. Unchecked, a
                    // completion is taken as it came; a failure is not (the polling will find
                    // it): wrongly reported, it invites the agent to start the work again.
                    return answerWithin(
                      (async () => confirm(outcome))(),
                      EVENT_CONFIRMATION_LIMIT_MS,
                      outcome === "completed",
                    );
                  },
                }
              : {}),
          });
        }

        if (tool.sseOnly && (bridgeCfg || bounded)) {
          // sseOnly: call the API to start the work, but do NOT complete the task with the
          // call's answer. The task stays in `working` until the SSE bridge reports the outcome
          // (STR-E13-01) or, when the tool declares it, until its bounded polling does. A bounded
          // task runs this way with or without a bridge: its rules are the same either way.
          void runEventDrivenTask({
            tool,
            input,
            initialAuth: auth,
            authSession: session,
            // Same rule as the sync path: only a session this server can renew.
            canRefresh: !httpCtx?.jwt && session !== null && !tool.operatesOnServerSession,
            buildContext: (retryAuth) =>
              retryAuth === auth
                ? ctx
                : buildToolContext(idempotencyKeyHeader, retryAuth, mcpServer, replays, session),
            transport: httpCtx ? "http" : "stdio",
            onAccepted: (confirm) => {
              accepted = true;
              confirmEvent = confirm;
            },
            isSettled: () => settled,
            settle: async (status, payload, final) => {
              // The bridge took the task off its list before reporting; here it is still on it.
              // (The stream itself closes at the platform's next keep-alive, if no task is left.)
              sseBridge?.deregisterTask(taskId);
              return settle(status, payload, final);
            },
            log,
            taskId,
          });
        } else {
          // Non-sseOnly: run tool in background; SSE may arrive first (safeStoreTaskResult
          // tolerates the resulting already-terminal race). Degraded-polling (Story 5.2) only
          // kicks in when there's no SSE bridge for this tool — SSE is always preferred when
          // available, to avoid polling the upstream status endpoint needlessly.
          void executePollable(
            tool,
            input,
            ctx,
            taskId,
            capturedStore,
            log,
            bridgeCfg !== null,
            forgetReplay,
          );
        }

        return { task };
      },

      // biome-ignore lint/suspicious/noExplicitAny: same generic complexity
      getTask: async (_rawArgs: any, extra: any) => {
        return (extra.taskStore as any).getTask(extra.taskId);
      },

      // biome-ignore lint/suspicious/noExplicitAny: same
      getTaskResult: async (_rawArgs: any, extra: any) => {
        return (extra.taskStore as any).getTaskResult(extra.taskId);
      },
    },
  );
}

// ── Background execution ──────────────────────────────────────────────────────

export async function executePollable(
  tool: ToolSpec,
  input: Record<string, unknown>,
  ctx: ToolContext,
  taskId: string,
  // biome-ignore lint/suspicious/noExplicitAny: RequestTaskStore
  taskStore: any,
  log: ReturnType<typeof createLogger>,
  hasSseBridge: boolean,
  /**
   * Called when the operation itself failed, or its outcome is `repeatable`, so that the next identical call
   * runs instead of being told the same (P17). NOT when it was accepted and only the wait for its outcome failed or ran out: running it again
   * would seal the files, or send the notification, a second time (Story 21-09).
   */
  onNotStarted: () => void = () => {},
): Promise<void> {
  let accepted = false;
  let kickoff: unknown;
  try {
    kickoff = await withMetrics(tool.name, () => tool.execute(input, ctx), {
      pollable: true,
      transport: ctx.correlationId ? "http" : "stdio",
    });
    accepted = true;

    // Degraded-polling fallback (ADR-A7, Story 5.2): only when there's no SSE bridge for
    // this tool (SSE is always preferred when available) and the tool declares how to
    // check the resource's status — poll it, bounded, instead of completing the task
    // immediately on the kickoff call's (likely non-terminal) response.
    if (!hasSseBridge && tool.pollForCompletion) {
      const final = await runBoundedPolling(
        tool.pollForCompletion(input, ctx, kickoff),
        log,
        tool.name,
      );
      if (final.repeatable) onNotStarted();
      if (final.status === "failed") {
        await safeStoreTaskResult(
          taskStore,
          taskId,
          "failed",
          buildErrorResultPayload(final.error ?? "Polling reported failure with no error detail."),
          log,
          tool.name,
        );
        return;
      }
      await safeStoreTaskResult(
        taskStore,
        taskId,
        "completed",
        buildCallToolResultPayload(final.result ?? kickoff, tool.outputSchema !== undefined),
        log,
        tool.name,
      );
      return;
    }

    await safeStoreTaskResult(
      taskStore,
      taskId,
      "completed",
      buildCallToolResultPayload(kickoff, tool.outputSchema !== undefined),
      log,
      tool.name,
    );
  } catch (err) {
    let msg = err instanceof Error ? err.message : String(err);
    log.error({ tool: tool.name, err }, `Pollable background error for task ${taskId}`);
    if (accepted) {
      msg += `\nThe operation had already been accepted: ${JSON.stringify(kickoff)?.slice(0, 2000)}. Do not repeat the call; read its current state.`;
    } else {
      onNotStarted();
    }
    await safeStoreTaskResult(
      taskStore,
      taskId,
      "failed",
      buildErrorResultPayload(msg),
      log,
      tool.name,
    );
  }
}

/** What `runEventDrivenTask` needs from the task it runs (all of it built in `createTask`). */
export interface EventDrivenTaskRun {
  tool: ToolSpec;
  input: Record<string, unknown>;
  initialAuth: ToolAuth | null;
  authSession: AuthSession | null;
  /** Whether an upstream 401 on the starting call may renew the server's session and retry. */
  canRefresh: boolean;
  /** The tool context for a given credential (the renewed one, on the retry). */
  buildContext: (auth: ToolAuth | null) => ToolContext;
  transport: "http" | "stdio";
  /**
   * Called once the starting call has been accepted, with the tool's way of checking an event
   * against the resource's state, if it has one.
   */
  onAccepted?: (confirmEvent?: PollConfig["confirmEvent"]) => void;
  /** True once the task has a result, whoever stored it. */
  isSettled: () => boolean;
  /**
   * Stores the task's result unless it already has one. Never throws. `final: false` marks a
   * result given because the time was up, which must not answer a later identical call.
   */
  settle: (status: "completed" | "failed", payload: object, final?: boolean) => Promise<boolean>;
  log: ReturnType<typeof createLogger>;
  taskId: string;
}

/**
 * Background half of an `sseOnly` task: makes the call that starts the work and, when the tool
 * declares `pollForCompletion`, polls for the outcome until the bridge's event or the polling
 * itself ends the task.
 *
 * - The starting call renews an expired session once and retries, like a sync tool's call
 *   (a task that fails on a stale token would otherwise ask the agent to repeat it by hand).
 * - A starting call that fails ends the task with its error: no event will ever come for it.
 * - Without `pollForCompletion` the event is the only way the task ends, and nothing more
 *   happens here.
 *
 * Never rejects: it runs detached, and an unhandled rejection would take the process down.
 */
export async function runEventDrivenTask(run: EventDrivenTaskRun): Promise<void> {
  const { tool, input, log, taskId } = run;
  try {
    let ctx = run.buildContext(run.initialAuth);
    let kickoff: unknown;
    try {
      kickoff = await executeWithAuthRetry(
        (auth) => {
          ctx = run.buildContext(auth);
          return withMetrics(tool.name, () => tool.execute(input, ctx), {
            pollable: true,
            transport: run.transport,
          });
        },
        run.initialAuth,
        { authSession: run.authSession, canRefresh: run.canRefresh },
      );
    } catch (err) {
      log.error({ tool: tool.name, err }, `sseOnly API call failed — failing task ${taskId}`);
      await run.settle("failed", failedTaskPayload(err, tool.name));
      return;
    }

    if (!tool.pollForCompletion) {
      run.onAccepted?.();
      return;
    }

    // The polling uses the context the starting call succeeded with (the renewed session, if
    // it had to be renewed), and stops as soon as the event has ended the task.
    const pollConfig = tool.pollForCompletion(input, ctx, kickoff);
    run.onAccepted?.(pollConfig.confirmEvent);
    const final = await runBoundedPolling(pollConfig, log, tool.name, run.isSettled);
    if (final.status === "pending") return;
    if (final.status === "failed") {
      await run.settle(
        "failed",
        buildErrorResultPayload(final.error ?? "Polling reported failure with no error detail."),
      );
      return;
    }
    await run.settle(
      "completed",
      buildCallToolResultPayload(final.result ?? kickoff, tool.outputSchema !== undefined),
      !final.timedOut,
    );
  } catch (err) {
    log.error({ tool: tool.name, err }, `Event-driven background error for task ${taskId}`);
    await run.settle("failed", failedTaskPayload(err, tool.name));
  }
}

/**
 * Bounded-polling degraded mode (ADR-A7, Story 5.2): calls `checkStatus()` on an interval
 * until it reports a terminal status, or gives up after `maxAttempts` and reports the tool's
 * `onTimeout` outcome, a failure by default (never blocks indefinitely — a task with no event
 * source must still terminate). The outcome reported because the time was up carries
 * `timedOut`.
 *
 * With `deadlineMs` the polling is bound by the clock too: it ends at the deadline at the
 * latest, abandoning a check that has not answered by then, and it does not pause after its last
 * check.
 *
 * `isCancelled` lets the caller end the polling early, when something else has already ended the
 * task: it is asked before every check, and the polling then returns `pending` (the only case in
 * which it does).
 */
export async function runBoundedPolling(
  pollConfig: PollConfig,
  log: ReturnType<typeof createLogger>,
  toolName: string,
  isCancelled: () => boolean = () => false,
): Promise<PollStatusCheck> {
  const intervalMs = pollConfig.intervalMs ?? 5000;
  const maxAttempts = pollConfig.maxAttempts ?? 60;
  const initialDelayMs = pollConfig.initialDelayMs ?? 0;
  const deadline = pollConfig.deadlineMs === undefined ? null : Date.now() + pollConfig.deadlineMs;
  /** Milliseconds left until the deadline; without one, there is always time left. */
  const left = () => (deadline === null ? Number.POSITIVE_INFINITY : deadline - Date.now());
  /**
   * Waits `ms`, or until the deadline if that comes first, and says whether the deadline cut the
   * wait short. The polling then ends there, whatever the clock reads: a timer can fire a
   * millisecond early, and a check started in that millisecond would only be abandoned.
   */
  const pause = async (ms: number): Promise<boolean> => {
    const untilDeadline = left();
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(ms, untilDeadline))));
    return ms >= untilDeadline;
  };

  const startedAt = Date.now();
  let checks = 0;
  let timeUp = initialDelayMs > 0 ? await pause(initialDelayMs) : false;
  for (let attempt = 1; !timeUp && attempt <= maxAttempts && left() > 0; attempt++) {
    if (isCancelled()) return { status: "pending" };
    checks += 1;
    const check = await checkBefore(pollConfig.checkStatus, deadline);
    if (check.status !== "pending") return check;
    log.info(
      { tool: toolName },
      `Degraded-polling attempt ${attempt}/${maxAttempts} for ${toolName} — still pending`,
    );
    // Bound by the clock, there is nothing to wait for after the last check.
    if (deadline !== null && attempt === maxAttempts) break;
    timeUp = await pause(intervalMs);
  }
  if (isCancelled()) return { status: "pending" };
  if (pollConfig.onTimeout) return { ...pollConfig.onTimeout(), timedOut: true };
  // Under a deadline the number of checks and the time are whatever the clock allowed.
  const spent =
    deadline === null
      ? `${maxAttempts} attempts (${(maxAttempts * intervalMs) / 1000}s)`
      : `${checks} attempts (${Math.round((Date.now() - startedAt) / 1000)}s)`;
  return {
    status: "failed",
    error: `Polling timed out after ${spent} without reaching a terminal state.`,
    timedOut: true,
  };
}

/** How long a task's check of an event against the resource's state may hold the events stream. */
const EVENT_CONFIRMATION_LIMIT_MS = 5000;

/** `answer`, or `fallback` if it has not come within `ms` or it fails. */
async function answerWithin<T>(answer: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([answer.catch(() => fallback), timeUp]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One status check that is given until `deadline` (a time in ms, or null for no limit) to answer.
 * A check that has not answered by then is abandoned and counts as pending; what it answers
 * later, or its failure, is ignored.
 */
async function checkBefore(
  checkStatus: () => Promise<PollStatusCheck>,
  deadline: number | null,
): Promise<PollStatusCheck> {
  if (deadline === null) return checkStatus();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<PollStatusCheck>((resolve) => {
    timer = setTimeout(() => resolve({ status: "pending" }), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([checkStatus(), timeUp]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Stores a task's terminal result, tolerating the race where the client already
 * cancelled the task (`tasks/cancel`) while this background execution or SSE callback
 * was still in flight. The SDK's InMemoryTaskStore throws on any write to an already-
 * terminal task; without this guard, that throw would surface as an unhandled promise
 * rejection (all callers here are fire-and-forget), which crashes the process under
 * Node's default unhandled-rejection policy. Any other error is re-logged as a genuine
 * failure. (Story 5.1)
 */
export async function safeStoreTaskResult(
  // biome-ignore lint/suspicious/noExplicitAny: RequestTaskStore not exported from public SDK surface
  taskStore: any,
  taskId: string,
  status: "completed" | "failed",
  payload: object,
  log: ReturnType<typeof createLogger>,
  toolName: string,
): Promise<boolean> {
  try {
    await taskStore.storeTaskResult(taskId, status, payload);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("terminal status")) {
      log.info(
        { tool: toolName },
        `Task ${taskId} already terminal (likely client-cancelled) — dropping late ${status} result`,
      );
      return false;
    }
    // The SDK stores the result and then notifies the client. Over HTTP the request that created the task
    // has usually closed by then and the notification fails, with the result already stored (E23, P15).
    const task = await Promise.resolve()
      .then(() => taskStore.getTask(taskId))
      .catch(() => null);
    if (task?.status === status) return true;
    log.error({ tool: toolName, err }, `Failed to store ${status} result for task ${taskId}`);
    return false;
  }
}

// ── Shared helpers ────────────────────────────────────────────────────────────

/**
 * Exported for tests only (STR-E18-02): `ctx.reauthenticate`'s defining property is
 * WHEN it is absent, and that condition is not observable through the registered-tool
 * path without booting a transport. Not part of the package's public API — it is not
 * re-exported from index.ts.
 */
export function buildToolContext(
  idempotencyKeyHeader: string,
  auth: { token: string; expiresAt: number } | null,
  mcpServer: McpServer,
  idempotency: IdempotencyCache,
  authSession: AuthSession | null,
): ToolContext {
  const httpCtx = httpRequestContext.getStore();
  return {
    getIdempotencyKey: () => idempotencyKeyHeader,
    toolError: (opts) => {
      throw buildToolError(opts);
    },
    inferRemediation: (err, hints) => inferRemediation(err, hints),
    auth,
    files: createFileResolver({ transportMode: httpCtx ? "http" : "stdio" }),
    ...(httpCtx?.correlationId !== undefined ? { correlationId: httpCtx.correlationId } : {}),
    ...(httpCtx?.oauth ? { signIn: "eadtrust-id" as const } : {}),
    // biome-ignore lint/suspicious/noExplicitAny: ElicitRequestParams exactOptionalPropertyTypes mismatch
    elicitInput: async (params) => (await mcpServer.server.elicitInput(params as any)) as any,
    // ctx.reauthenticate (STR-E18-02): the only way a tool can affect the session the
    // server itself uses, now that the in-process token store is gone. Exposed ONLY
    // when the call runs on a session the server can renew — its own, or the one it
    // opened from the caller's User Key (#139; callers pass `sessionForCall`) — and
    // omitted on a credential-less boot and when a per-request session JWT is in play,
    // because then the token belongs to the caller and there is nothing of ours to
    // re-exchange (the condition STR-E18-04 keys on).
    //
    // Routed through the shared AuthSession so single-flight, caching and the expiry
    // clamp still apply: `refreshAfter401` is AuthSession's force-a-re-exchange entry
    // point (adapter.refresh when a token is cached, a retrying login otherwise), and
    // it updates the cache the rest of the server reads from. It returns the token
    // alone, so the context's expiry comes from `jwtExpiryMs` — the single surviving
    // expiry implementation (retro review 2026-09-02 finding 5), never a hardcoded TTL.
    ...(authSession && !httpCtx?.jwt
      ? {
          reauthenticate: async () => {
            const token = await authSession.refreshAfter401();
            return { token, expiresAt: jwtExpiryMs(token) };
          },
        }
      : {}),
  };
}

export function buildMcpResult(
  result: unknown,
  hasOutputSchema = false,
): {
  content: [{ type: "text"; text: string }];
  structuredContent?: object;
  isError?: boolean;
} {
  if (isMcpError(result)) {
    return result as { isError: true; content: [{ type: "text"; text: string }] };
  }
  return buildCallToolResultPayload(result, hasOutputSchema) as ReturnType<typeof buildMcpResult>;
}

/**
 * Builds a spec-compliant CallToolResult (Story 6.1, P-A5): when the tool declares an
 * `outputSchema`, the result is ALSO returned as `structuredContent` (required by the SDK's
 * `validateToolOutput` for schema-bearing tools) alongside the same JSON as `content` text —
 * never text+JSON.stringify as the *only* representation, per the architecture's anti-pattern
 * list. `content` always mirrors the structured value so clients that only read `content`
 * (pre-outputSchema convention) keep working unchanged.
 */
export function buildCallToolResultPayload(result: unknown, hasOutputSchema = false): object {
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    ...(hasOutputSchema ? { structuredContent: result as object } : {}),
  };
}

function buildErrorResultPayload(error: unknown): object {
  const msg = typeof error === "string" ? error : String(error);
  return { isError: true, content: [{ type: "text", text: msg }] };
}

/**
 * The failed-task payload for whatever a tool's `execute` threw: a tool error built with
 * `ctx.toolError` is already the payload, and is kept whole (its remediation text included); an
 * upstream refusal keeps its HTTP status, as it does when a sync tool's call is refused.
 */
function failedTaskPayload(err: unknown, toolName: string): object {
  if (isMcpError(err)) return err as object;
  if (err instanceof FileIngestionError) return err.toMcpError();
  if (err instanceof HumanActionRequiredError) {
    return buildToolError({ operation: toolName, upstream: err, remediation: err.remediation });
  }
  if (err instanceof UpstreamHttpError) return mapUpstreamError(err, { operation: toolName });
  return buildErrorResultPayload(err instanceof Error ? err.message : String(err));
}

function isMcpError(val: unknown): boolean {
  return (
    val !== null &&
    typeof val === "object" &&
    "isError" in val &&
    (val as { isError: boolean }).isError === true
  );
}

/**
 * Every generated tool's `inputSchema` is always a `z.object({...})` (`tool.ts.hbs:13`),
 * but `outputSchema` can legitimately be a bare `z.array`/`z.record`/`z.intersection` at
 * the top level — Hey API infers these for several real EAD Factory response shapes
 * (list/search endpoints, free-form report responses, discriminated-union collections).
 * The MCP protocol's own `structuredContent` type is object-shaped (`Record<string,
 * unknown>` — never a bare array), so any non-`ZodObject` schema must be wrapped under a
 * named key for both what's advertised in `tools/list` AND the runtime value actually
 * returned — `buildMcpResult`'s `structuredContent: result` must be wrapped with the
 * SAME key the tool's `execute()` return value uses (see `tool.ts.hbs`'s
 * `outputSchemaIsObject`-gated return statement) or the SDK's `validateToolOutput`
 * throws `expected <inner>, received undefined` at the wrapper key, 100% of the time
 * (found via live EAD Factory testing, Story 10.1).
 */
export const NON_OBJECT_SCHEMA_WRAPPER_KEY = "data";

export function extractZodShape(schema: ToolSpec["inputSchema"]): ZodRawShape {
  if (schema instanceof z.ZodObject) {
    return schema.shape as ZodRawShape;
  }
  return { [NON_OBJECT_SCHEMA_WRAPPER_KEY]: schema } as ZodRawShape;
}

/**
 * Story 6.1 (Live-Test Remediation Wave 2): recursively RELAX a response schema so the MCP
 * SDK's `validateToolOutput` accepts what the real upstream actually returns, while keeping
 * the STRUCTURE (keys, nesting, base types) for client documentation. Live testing of the
 * generated EAD Factory server against the INT gateway (2026-07-08) surfaced three ways the
 * vendored specs drift from reality, each of which hard-fails structuredContent with -32602:
 *   1. undeclared object keys — the generator injects `nextSteps` (FR-30) and the upstream
 *      returns fields beyond the spec → every object is made LOOSE (additionalProperties ok);
 *   2. strict string FORMATS — e.g. createdAt "2026-07-08T07:24:48.01275" (no timezone)
 *      fails `z.iso.datetime()` → every string is relaxed to a plain `z.string()`
 *      (datetime/uuid/email/regex constraints dropped);
 *   3. enum drift — an API that adds a status value the spec doesn't list would fail →
 *      string enums are relaxed to `z.string()`.
 * Numbers keep only their base type (bounds dropped); unknown node kinds fall back to
 * `z.unknown()`. This only touches OUTPUT schemas (inputs stay strict via `extractZodShape`),
 * and only ead-factory sets `emitOutputSchema: true`, so the blast radius is contained.
 */
export function relaxOutputSchema(schema: z.ZodType): z.ZodType {
  // biome-ignore lint/suspicious/noExplicitAny: Zod v4 internal def introspection
  const def = (schema as any)?._zod?.def;
  switch (def?.type) {
    case "object": {
      const shape = (schema as z.ZodObject).shape as Record<string, z.ZodType>;
      const relaxed: Record<string, z.ZodType> = {};
      for (const [key, value] of Object.entries(shape)) relaxed[key] = relaxOutputSchema(value);
      return z.looseObject(relaxed);
    }
    case "array":
      return z.array(relaxOutputSchema(def.element));
    case "optional":
      return z.optional(relaxOutputSchema(def.innerType));
    case "nullable":
      return z.nullable(relaxOutputSchema(def.innerType));
    case "default":
    case "catch":
    case "readonly":
      // Output side: unwrap the modifier and treat as optional (the field may be absent).
      return z.optional(relaxOutputSchema(def.innerType));
    case "union":
      return z.union(
        (def.options as z.ZodType[]).map((opt) => relaxOutputSchema(opt)) as [
          z.ZodType,
          z.ZodType,
          ...z.ZodType[],
        ],
      );
    case "intersection":
      return z.intersection(relaxOutputSchema(def.left), relaxOutputSchema(def.right));
    case "record":
      return z.record(z.string(), relaxOutputSchema(def.valueType));
    case "string":
      return z.string(); // drop datetime/uuid/email/regex formats
    case "number":
      return z.number(); // drop int/min/max bounds
    case "boolean":
      return z.boolean();
    case "enum": {
      const entries = Object.values((def.entries ?? {}) as Record<string, unknown>);
      // String enums → plain string (accept drift). Non-string enums → fully permissive.
      return entries.every((v) => typeof v === "string") ? z.string() : z.unknown();
    }
    default:
      // literal / date / void / never / lazy / pipe / any / unknown / etc. → permissive.
      return z.unknown();
  }
}

/**
 * Builds the schema REGISTERED as a tool's `outputSchema`. For a top-level `ZodObject`,
 * returns the recursively-relaxed (and loose) object. For a non-`ZodObject` schema (bare
 * `z.array`/`z.record`/intersection/union), keeps Story 10.1's wrapper: the MCP protocol's
 * `structuredContent` is object-shaped, so the (relaxed) schema is advertised — and the value
 * returned — under `NON_OBJECT_SCHEMA_WRAPPER_KEY`. The SDK accepts a full Zod schema here
 * (`ZodRawShapeCompat | AnySchema`), not only a raw shape.
 */
export function outputSchemaForRegister(schema: ToolSpec["inputSchema"]): z.ZodType {
  if (schema instanceof z.ZodObject) {
    return relaxOutputSchema(schema);
  }
  return z.object({ [NON_OBJECT_SCHEMA_WRAPPER_KEY]: relaxOutputSchema(schema) });
}
