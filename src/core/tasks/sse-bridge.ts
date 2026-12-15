/**
 * SSE Bridge: connects to the upstream GoCertius/EAD SSE events endpoint and
 * maps events to MCP Task state transitions (E7, FR-T-001..004, ADR-06).
 *
 * Endpoint: GET /notifications/sse/{companyId}
 *
 * Each event arrives named `<EventName>:<companyId>`, with its fields as JSON in `data`. A
 * `comment` event with empty data arrives every 30 s as a keep-alive. The bridge connects with
 * `Last-Event-ID: 0`, so the platform first resends every event it still retains (at least the
 * last hour's) and then the live ones: an event emitted while the bridge was still connecting
 * is resent. The platform reads its store and only then subscribes to live events, so an event
 * emitted in that brief gap can still be missed.
 *
 * The resend also brings back events from before a task existed. That matters when an operation
 * can be repeated on the same resource: the failure of an earlier attempt must not end the task
 * of the retry. A task registered with `ignoreEventsBeforeTask` is therefore kept away from every
 * event stored before it was registered (see `isOlderThanTask`).
 *
 * Reconnect: exponential backoff 1s/2s/4s/8s/16s (max 5 attempts).
 * Fallback: after 5 failed reconnects, all pending tasks receive onFail().
 * Background tool execution serves as a parallel fallback path (NFR-OPS-003).
 *
 * Persistence (STR-E13-02): when persistencePath + filterFactory are provided,
 * pending task registrations survive server restarts. On startup the bridge
 * re-registers entries from disk and logs SSE events even if the task store
 * is no longer available (InMemoryTaskStore does not survive restarts).
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";

export interface SseEvent {
  type: string;
  data: Record<string, unknown>;
  id?: string;
}

export type TaskEventFilter = (event: SseEvent) => boolean;
export type TerminalMatcher = (event: SseEvent) => "completed" | "failed" | null;

export interface BridgeTaskConfig {
  filter: TaskEventFilter;
  terminal: TerminalMatcher;
  resultExtractor: (event: SseEvent) => unknown;
  /**
   * Set when the operation can be repeated on the same resource (a dossier is certified again
   * after a failed attempt): the platform may still hold an earlier attempt's outcome and resends
   * it when the bridge connects. The bridge then keeps from this task every event stored before
   * the task was registered.
   */
  ignoreEventsBeforeTask?: boolean;
  /** Text given to the client when the task fails. By default the bridge builds it from the event. */
  failureMessage?: (event: SseEvent) => string;
}

/** Factory called on restart to reconstruct filter/terminal/extractor from persisted metadata. */
export type FilterFactory = (toolName: string, filterKey: string) => BridgeTaskConfig | null;

export interface BridgedTask extends BridgeTaskConfig {
  taskId: string;
  /** Called when the SSE event signals task completion. */
  onComplete: (result: unknown) => Promise<void>;
  /** Called when the SSE event signals task failure. */
  onFail: (error: string) => Promise<void>;
  /**
   * Called instead of `onFail` when the bridge gives the task up because the stream cannot be
   * reached (no stream address, or every reconnection failed). Set by a task that has another
   * way to learn its outcome, so that losing the stream does not end it as failed.
   */
  onUnavailable?: (reason: string) => Promise<void>;
  /**
   * Asked before a terminal event ends the task. `false` means the event is not this task's
   * outcome (an earlier attempt's, on a resource the operation can be repeated on): the bridge
   * skips it and the task goes on waiting. Set by a task that can check the event against the
   * resource's present state.
   */
  accept?: (outcome: "completed" | "failed", event: SseEvent) => Promise<boolean>;
  /** Persistence metadata — required for state file write (STR-E13-02). */
  toolName?: string;
  filterKey?: string;
  /** Local time (ms) the task was registered. Set by registerTask; restored after a restart. */
  registeredAt?: number;
}

/** A stream event id, `<milliseconds>-<sequence>`, stamped by the platform's store. */
interface StreamId {
  ms: number;
  seq: number;
}

/** A registered task, with what the bridge needs to tell which events came before it. */
interface RegisteredTask extends BridgedTask {
  registeredAt: number;
  /** The newest event the bridge had already received when the task was registered. */
  newestIdAtRegistration: StreamId | null;
}

interface PersistedEntry {
  taskId: string;
  toolName: string;
  filterKey: string;
  registeredAt: number;
}

interface BridgeState {
  tasks: PersistedEntry[];
}

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 16000];

/**
 * Margin for telling whether an event was stored before a task was registered. The two moments
 * are read from different clocks (the platform's store and this process, corrected with the
 * `Date` header of the stream's response, which is exact only to the second), and an event of the
 * task's own must never be discarded: an event counts as earlier only when it is at least this
 * much older than the task.
 */
const CLOCK_SLACK_MS = 2000;

function parseStreamId(id: string | undefined): StreamId | null {
  const match = /^(\d+)-(\d+)$/.exec(id ?? "");
  return match ? { ms: Number(match[1]), seq: Number(match[2]) } : null;
}

function isAfter(a: StreamId, b: StreamId): boolean {
  return a.ms > b.ms || (a.ms === b.ms && a.seq > b.seq);
}

export class SseBridge {
  private readonly tasks = new Map<string, RegisteredTask>();
  /** The newest event received so far, over every connection. */
  private newestId: StreamId | null = null;
  /**
   * The platform's clock minus this process's, measured each time the stream opens; null until a
   * response has carried a `Date` header to measure it with.
   */
  private clockOffsetMs: number | null = null;
  private abortController: AbortController | null = null;
  private reconnectAttempts = 0;
  private running = false;
  private _everStarted = false;
  private _streamActive = false;

  /**
   * @param getSseUrl      Returns the SSE endpoint URL, or null if unavailable.
   * @param getAuthToken   Returns a valid JWT for Bearer auth.
   * @param persistencePath  Optional path to JSON state file (STR-E13-02).
   * @param filterFactory    Required when persistencePath is set — reconstructs
   *                         filter config from persisted toolName + filterKey.
   */
  constructor(
    private readonly getSseUrl: () => Promise<string | null>,
    private readonly getAuthToken: () => Promise<string>,
    private readonly persistencePath?: string,
    private readonly filterFactory?: FilterFactory,
  ) {
    if (persistencePath && filterFactory) {
      this.loadAndReregister(filterFactory);
    }
  }

  connectionStatus(): "connected" | "disconnected" | "unused" {
    if (!this._everStarted) return "unused";
    if (this._streamActive) return "connected";
    return "disconnected";
  }

  registerTask(bridged: BridgedTask): void {
    const registeredAt = bridged.registeredAt ?? Date.now();
    this.tasks.set(bridged.taskId, {
      ...bridged,
      registeredAt,
      newestIdAtRegistration: this.newestId,
    });
    if (bridged.toolName && bridged.filterKey) {
      this.persistAdd({
        taskId: bridged.taskId,
        toolName: bridged.toolName,
        filterKey: bridged.filterKey,
        registeredAt,
      });
    }
    if (!this.running) this.connect();
  }

  deregisterTask(taskId: string): void {
    this.tasks.delete(taskId);
    this.persistRemove(taskId);
  }

  // ── Persistence helpers ──────────────────────────────────────────────────────

  private readState(): BridgeState {
    if (!this.persistencePath) return { tasks: [] };
    try {
      const raw = readFileSync(this.persistencePath, "utf8");
      return JSON.parse(raw) as BridgeState;
    } catch {
      return { tasks: [] };
    }
  }

  private writeState(state: BridgeState): void {
    if (!this.persistencePath) return;
    const tmp = `${this.persistencePath}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
      renameSync(tmp, this.persistencePath);
    } catch {
      // Non-fatal — persistence best-effort
    }
  }

  private persistAdd(entry: PersistedEntry): void {
    const state = this.readState();
    state.tasks = state.tasks.filter((t) => t.taskId !== entry.taskId);
    state.tasks.push(entry);
    this.writeState(state);
  }

  private persistRemove(taskId: string): void {
    const state = this.readState();
    state.tasks = state.tasks.filter((t) => t.taskId !== taskId);
    this.writeState(state);
  }

  private loadAndReregister(factory: FilterFactory): void {
    const state = this.readState();
    for (const entry of state.tasks) {
      const cfg = factory(entry.toolName, entry.filterKey);
      if (!cfg) continue;
      const { taskId, toolName } = entry;
      // Re-register with log-only callbacks — task store is empty after restart.
      this.tasks.set(taskId, {
        taskId,
        toolName,
        filterKey: entry.filterKey,
        registeredAt: entry.registeredAt,
        newestIdAtRegistration: null,
        ...cfg,
        onComplete: async (result) => {
          console.error(
            JSON.stringify({
              level: 30,
              msg: `SSE (recovered after restart): task ${taskId} (${toolName}) completed`,
              result: JSON.stringify(result).slice(0, 300),
            }),
          );
          this.persistRemove(taskId);
        },
        onFail: async (error) => {
          console.error(
            JSON.stringify({
              level: 40,
              msg: `SSE (recovered after restart): task ${taskId} (${toolName}) failed — ${error}`,
            }),
          );
          this.persistRemove(taskId);
        },
      });
    }
    if (this.tasks.size > 0) this.connect();
  }

  private async connect(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this._everStarted = true;
    this.reconnectAttempts = 0;

    while (this.running && this.tasks.size > 0) {
      try {
        const url = await this.getSseUrl();
        if (!url) {
          // No SSE URL available — fail all pending tasks immediately
          await this.failAll(
            "SSE bridge: companyId not found in JWT. Task fell back to background execution.",
          );
          break;
        }
        await this.stream(url);
        this.reconnectAttempts = 0;
      } catch (err) {
        if (!this.running) break;
        const delay = RECONNECT_DELAYS_MS[this.reconnectAttempts] ?? 16000;
        this.reconnectAttempts++;

        if (this.reconnectAttempts > RECONNECT_DELAYS_MS.length) {
          const msg = err instanceof Error ? err.message : "SSE connection failed permanently";
          await this.failAll(
            `SSE bridge disconnected after ${RECONNECT_DELAYS_MS.length} retries: ${msg}`,
          );
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }

    this.running = false;
  }

  /**
   * Gives up every pending task because the stream cannot be reached, and removes each from the
   * state file as well. A task ends as failed unless it said what to do instead (`onUnavailable`).
   */
  private async failAll(error: string): Promise<void> {
    for (const [taskId, bridged] of [...this.tasks]) {
      this.deregisterTask(taskId);
      await (bridged.onUnavailable ?? bridged.onFail)(error);
    }
  }

  private async stream(url: string): Promise<void> {
    this.abortController = new AbortController();
    this._streamActive = true;
    // A frame the previous connection left unfinished must not lend its fields to this one's.
    this.pendingEvent = {};
    const token = await this.getAuthToken();

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "text/event-stream",
        "Last-Event-ID": "0",
      },
      signal: this.abortController.signal,
    });

    if (!response.ok) {
      throw new Error(`SSE connection failed: HTTP ${response.status}`);
    }

    if (!response.body) {
      throw new Error("SSE response has no body");
    }

    // The response's `Date` header is the platform's clock, to the second (rounded down). Event
    // ids come from that side too, so this is what makes them comparable with local times.
    const platformNow = Date.parse(response.headers.get("date") ?? "");
    if (Number.isFinite(platformNow)) this.clockOffsetMs = platformNow - Date.now();

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        await this.processLines(lines);

        if (this.tasks.size === 0) {
          this.abortController.abort();
          break;
        }
      }
    } finally {
      this._streamActive = false;
      this.abortController = null;
    }
  }

  private pendingEvent: Partial<SseEvent> = {};

  private async processLines(lines: string[]): Promise<void> {
    for (const rawLine of lines) {
      // A stream may end its lines with CRLF.
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      if (line.startsWith("data:")) {
        const raw = line.slice(5).trim();
        try {
          this.pendingEvent.data = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          // Non-JSON SSE data — ignore
        }
      } else if (line.startsWith("event:")) {
        this.pendingEvent.type = line.slice(6).trim();
      } else if (line.startsWith("id:")) {
        this.pendingEvent.id = line.slice(3).trim();
      } else if (line === "") {
        // A blank line ends the frame. Its fields are dropped here whether or not it is
        // dispatched, so a frame without usable data cannot lend its event name to the next.
        const pending = this.pendingEvent;
        this.pendingEvent = {};
        if (!pending.data) continue;
        const event = pending as SseEvent;
        // Log every received SSE event for filter debugging
        console.error(
          JSON.stringify({
            level: 20,
            msg: "SSE event received",
            event: { type: event.type, id: event.id, data: event.data },
            pendingTasks: this.tasks.size,
          }),
        );
        await this.dispatchEvent(event);
      }
    }
  }

  private async dispatchEvent(event: SseEvent): Promise<void> {
    const eventId = parseStreamId(event.id);
    // Recorded before any callback runs, and the tasks are a snapshot: a task registered while
    // this event is being handed out (a retry started by a callback) must not receive it.
    if (eventId && (!this.newestId || isAfter(eventId, this.newestId))) this.newestId = eventId;

    for (const [taskId, bridged] of [...this.tasks]) {
      if (this.tasks.get(taskId) !== bridged) continue;
      if (!bridged.filter(event)) continue;
      if (bridged.ignoreEventsBeforeTask && this.isOlderThanTask(eventId, bridged)) {
        console.error(
          JSON.stringify({
            level: 20,
            msg: `SSE event ${event.id} is older than task ${taskId} — ignored`,
          }),
        );
        continue;
      }

      const terminal = bridged.terminal(event);
      if (terminal && bridged.accept && !(await bridged.accept(terminal, event))) {
        console.error(
          JSON.stringify({
            level: 20,
            msg: `SSE event ${event.id} is not the outcome of task ${taskId} — ignored`,
          }),
        );
        continue;
      }
      // The task may have ended, by another way, while it was being asked.
      if (terminal && this.tasks.get(taskId) !== bridged) continue;
      if (terminal === "completed") {
        this.deregisterTask(taskId);
        await bridged.onComplete(bridged.resultExtractor(event));
      } else if (terminal === "failed") {
        this.deregisterTask(taskId);
        // The platform's events carry no error text, so the status that ended the task is the
        // reason. An `error` field, should a matcher's event have one, comes first.
        let errMsg = "Upstream reported failure";
        if (bridged.failureMessage) {
          errMsg = bridged.failureMessage(event);
        } else if (typeof event.data.error === "string") {
          errMsg = event.data.error;
        } else if (typeof event.data.status === "string") {
          errMsg = `${upstreamEventName(event)} reported status ${event.data.status}`;
        }
        await bridged.onFail(errMsg);
      }
    }
  }

  /**
   * True when the event was stored before the task was registered. Two tests, either is enough:
   *
   * - the bridge had already received this event, or a newer one, when the task was registered
   *   (exact — it is what stops the failure that ended one task from ending its retry);
   * - the event's id, which starts with the time the platform stored it, is more than
   *   CLOCK_SLACK_MS older than the task's registration on the platform's clock (it is what stops
   *   an outcome this process never saw: the resend on connect reaches back an hour or more).
   *
   * An event that cannot be placed in time is let through: one without a
   * `<milliseconds>-<sequence>` id, or any event while the platform's clock is unknown (no `Date`
   * header). Comparing with this machine's clock instead could discard the task's own event, and
   * a task that never ends is worse than one that ends on an earlier attempt's outcome.
   */
  private isOlderThanTask(eventId: StreamId | null, task: RegisteredTask): boolean {
    if (!eventId) return false;
    if (task.newestIdAtRegistration && !isAfter(eventId, task.newestIdAtRegistration)) return true;
    if (this.clockOffsetMs === null) return false;
    return eventId.ms < task.registeredAt + this.clockOffsetMs - CLOCK_SLACK_MS;
  }

  stop(): void {
    this.running = false;
    this.abortController?.abort();
  }
}

// ── Per-tool SSE filter + terminal factories ─────────────────────────────────
//
// The matchers use the platform's own event names, fields and status values, checked against the
// platform's event list and status enums and against the live stream on 2026-12-10:
//
//   EvidenceGroupClosedEvent               { companyId, caseFileId, evidenceGroupId }
//   NotificationRequestStatusUpdatedEvent  { companyId, notificationRequestId, status }
//   SignatureRequestStatusUpdatedEvent     { companyId, requestId, status }
//   DossierCertifiedEvent                  { companyId, dossierId }
//   DossierCertificationFailedEvent        { companyId, dossierId }
//
// Every matcher names the one event it listens to, because other events carry the same ids:
// EvidenceCompletedEvent carries evidenceGroupId; the receiver and document notification events
// carry notificationRequestId and a status of their own; SignatureDocumentStatusUpdatedEvent
// carries requestId and a per-document status (SIGNED, REJECTED) that says nothing final about
// the request.
//
// Dossier certification is the one operation here that is repeated on the same id: a failed
// certification returns the dossier to DRAFT to be certified again. Its tasks must be registered
// with `ignoreEventsBeforeTask`, or the resend on connect (see the header) hands the earlier
// attempt's DossierCertificationFailedEvent to the task of the retry.

const EVIDENCE_GROUP_CLOSED = "EvidenceGroupClosedEvent";
const NOTIFICATION_REQUEST_STATUS_UPDATED = "NotificationRequestStatusUpdatedEvent";
const SIGNATURE_REQUEST_STATUS_UPDATED = "SignatureRequestStatusUpdatedEvent";
const DOSSIER_CERTIFIED = "DossierCertifiedEvent";
const DOSSIER_CERTIFICATION_FAILED = "DossierCertificationFailedEvent";

/** The `<EventName>` part of the stream's `<EventName>:<companyId>` event name. */
export function upstreamEventName(event: SseEvent): string {
  const type = typeof event.type === "string" ? event.type : "";
  const separator = type.indexOf(":");
  return separator === -1 ? type : type.slice(0, separator);
}

/** Filter for evidence_seal (CloseEvidenceGroupController): the group's own "closed" event. */
export function evidenceSealFilter(evidenceGroupId: string): TaskEventFilter {
  return (event) =>
    upstreamEventName(event) === EVIDENCE_GROUP_CLOSED &&
    event.data.evidenceGroupId === evidenceGroupId;
}

/**
 * The closed event is the completion; it carries no status. The platform emits nothing when
 * closing a group fails, so this never answers "failed".
 */
export function evidenceSealTerminal(event: SseEvent): "completed" | "failed" | null {
  return upstreamEventName(event) === EVIDENCE_GROUP_CLOSED ? "completed" : null;
}

/** Filter for notification_request_create / notification_request_send: the request's status events. */
export function notificationFilter(notificationRequestId: string): TaskEventFilter {
  return (event) =>
    upstreamEventName(event) === NOTIFICATION_REQUEST_STATUS_UPDATED &&
    event.data.notificationRequestId === notificationRequestId;
}

/** SENT and every status that can only follow it: the request has gone out. */
const NOTIFICATION_SENT_OR_LATER: ReadonlySet<unknown> = new Set([
  "SENT",
  "PARTIALLY_READ",
  "FULLY_READ",
  "PARTIALLY_ANSWERED",
  "FULLY_ANSWERED",
]);

/**
 * Completed from SENT onwards — a later status counts too, since the request moves on as its
 * receivers read and answer. A notification request has no failed status (a delivery error
 * belongs to one receiver: NotificationReceiverStatusUpdatedEvent, status ERROR), so this never
 * answers "failed".
 */
export function notificationTerminal(event: SseEvent): "completed" | "failed" | null {
  if (upstreamEventName(event) !== NOTIFICATION_REQUEST_STATUS_UPDATED) return null;
  return NOTIFICATION_SENT_OR_LATER.has(event.data.status) ? "completed" : null;
}

/** Filter for signature_request_create: the request's status events, never its documents'. */
export function signatureRequestFilter(requestId: string): TaskEventFilter {
  return (event) =>
    upstreamEventName(event) === SIGNATURE_REQUEST_STATUS_UPDATED &&
    event.data.requestId === requestId;
}

/**
 * Completed: COMPLETED, and COMPLETED_MANUAL (completed after being closed by hand) — the signing
 * process has ended and the signed documents and completion certificates exist; the platform
 * refuses to hand them out before. Failed: CANCELLED, REJECTED.
 *
 * FULLY_SIGNED is still in progress: everyone has signed and the platform has only begun to
 * produce those documents. So is every other status (CREATING, DRAFT, ACTIVE, PARTIALLY_SIGNED,
 * CLOSING).
 */
export function signatureRequestTerminal(event: SseEvent): "completed" | "failed" | null {
  if (upstreamEventName(event) !== SIGNATURE_REQUEST_STATUS_UPDATED) return null;
  const status = event.data.status;
  if (status === "COMPLETED" || status === "COMPLETED_MANUAL") return "completed";
  if (status === "CANCELLED" || status === "REJECTED") return "failed";
  return null;
}

/**
 * Filter for dossier_certify / dossier_group_certify: the dossier's two certification events.
 * Register the task with `ignoreEventsBeforeTask` (see the note above the event names).
 */
export function dossierCertificationFilter(dossierId: string): TaskEventFilter {
  return (event) => {
    const name = upstreamEventName(event);
    return (
      (name === DOSSIER_CERTIFIED || name === DOSSIER_CERTIFICATION_FAILED) &&
      event.data.dossierId === dossierId
    );
  };
}

/** Certified is the completion. A failed certification leaves the dossier in DRAFT again. */
export function dossierCertificationTerminal(event: SseEvent): "completed" | "failed" | null {
  const name = upstreamEventName(event);
  if (name === DOSSIER_CERTIFIED) return "completed";
  if (name === DOSSIER_CERTIFICATION_FAILED) return "failed";
  return null;
}

/**
 * Extract companyId from a JWT payload.
 * Tries common field names used by GoCertius/EAD identity tokens.
 */
export function extractCompanyIdFromJwt(jwt: string): string | null {
  try {
    const b64 = jwt.split(".")[1];
    if (!b64) return null;
    const payload = JSON.parse(Buffer.from(b64, "base64").toString()) as Record<string, unknown>;
    // Try common field names in order of likelihood
    const candidates = ["companyId", "company_id", "cid", "tenantId", "tenant_id", "tid", "oid"];
    for (const key of candidates) {
      if (typeof payload[key] === "string" && payload[key]) {
        return payload[key] as string;
      }
    }
    // Try nested company object
    const company = payload.company;
    if (
      company &&
      typeof company === "object" &&
      "id" in company &&
      typeof (company as Record<string, unknown>).id === "string"
    ) {
      return (company as Record<string, unknown>).id as string;
    }
    return null;
  } catch {
    return null;
  }
}
