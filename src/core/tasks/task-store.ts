/**
 * The process-wide task store, and the view of it that one HTTP caller gets.
 *
 * The SDK's in-memory store keeps one timer per task for as long as the task is kept (a day for
 * most tools, seven for one that waits for a person), and a pending timer keeps a Node process
 * running. A stdio server has to end when its client closes the pipe, as it does while it holds
 * no task. So the timers are told not to hold the process: a task is still dropped when its time
 * comes, if the process is still there.
 *
 * Over HTTP one process serves many callers, and the server keeps no MCP session (every request
 * gets a fresh server, `Mcp-Session-Id` is never issued). The SDK ties a task to the session that
 * created it (1.32.0, GHSA-22jm-h49p-29qw) and leaves a task created without a session open to
 * every caller, so in this server the SDK's own fix restricts nothing. `taskStoreForCaller` gives
 * each request a store bound to the credential it came with: that caller's id takes the place of
 * the session id on every operation.
 */
import { randomUUID } from "node:crypto";
import { InMemoryTaskStore, type TaskStore } from "@modelcontextprotocol/sdk/experimental";

/** Tasks one HTTP caller may have in the store at once (E23, P3). */
export const MAX_TASKS_PER_CALLER = 1_000;

class ProcessFriendlyTaskStore extends InMemoryTaskStore {
  /**
   * The store keeps the whole request for as long as the task, and never reads it: a file sent as base64
   * would stay in memory for a day. It is given the tool's name and nothing else (E23, P16).
   */
  override async createTask(
    ...[taskParams, requestId, request, owner]: Parameters<InMemoryTaskStore["createTask"]>
  ): ReturnType<InMemoryTaskStore["createTask"]> {
    if (owner !== undefined) this.makeRoomFor(owner);
    const name = (request.params as { name?: unknown } | undefined)?.name;
    const slim = { method: request.method, params: { name } } as typeof request;
    const task = await super.createTask(taskParams, requestId, slim, owner);
    this.releaseTimers();
    return task;
  }

  override async storeTaskResult(
    ...args: Parameters<InMemoryTaskStore["storeTaskResult"]>
  ): Promise<void> {
    await super.storeTaskResult(...args);
    this.releaseTimers();
  }

  override async updateTaskStatus(
    ...args: Parameters<InMemoryTaskStore["updateTaskStatus"]>
  ): Promise<void> {
    await super.updateTaskStatus(...args);
    this.releaseTimers();
  }

  /**
   * At the cap, the caller's oldest finished tasks go first; with every one of them still running, the new
   * one is refused, before its tool does anything. Private to the SDK's class, like the timers below.
   */
  private makeRoomFor(owner: string): void {
    const { tasks, cleanupTimers } = this as unknown as {
      tasks: Map<string, { task: { status: string }; sessionId?: string }>;
      cleanupTimers: Map<string, NodeJS.Timeout>;
    };
    const own = [...tasks].filter(([, stored]) => stored.sessionId === owner);
    let excess = own.length - MAX_TASKS_PER_CALLER + 1;
    for (const [taskId, stored] of own) {
      if (excess <= 0) return;
      if (stored.task.status === "working" || stored.task.status === "input_required") continue;
      clearTimeout(cleanupTimers.get(taskId));
      cleanupTimers.delete(taskId);
      tasks.delete(taskId);
      excess--;
    }
    if (excess > 0) {
      throw new Error(
        `Too many tasks still running (${MAX_TASKS_PER_CALLER}). Wait for some to finish, or cancel them, and call again.`,
      );
    }
  }

  /**
   * The timers are private to the SDK's class (`cleanupTimers`, a map by task id). Should a later
   * SDK keep them elsewhere, task-store.test.ts fails: it looks for them in the same place.
   */
  private releaseTimers(): void {
    const timers = (this as unknown as { cleanupTimers?: Map<string, { unref?: () => void }> })
      .cleanupTimers;
    for (const timer of timers?.values() ?? []) timer.unref?.();
  }
}

export function createTaskStore(): InMemoryTaskStore {
  return new ProcessFriendlyTaskStore();
}

/**
 * The tasks of one caller, and nothing else: a store over `store` in which every operation carries
 * `callerId` as the task's owner.
 *
 * - A task created through it belongs to `callerId`.
 * - Reading, listing, cancelling or completing a task that belongs to another caller answers
 *   exactly as it does for a task that does not exist ("not found", an invalid cursor), so the
 *   answer does not tell a caller that an id it tried is somebody's task.
 * - The session id the SDK passes in is ignored: over HTTP it is always undefined, and the SDK's
 *   store places no restriction on a call that has none.
 *
 * `callerId` is the SHA-256 of the credential the request carried (transport/http.ts), the same
 * id that scopes the result caches. An empty id is refused: a store bound to nobody would be the
 * shared one again.
 *
 * The ownership rule itself is the SDK store's (>= 1.32.0). task-isolation.test.ts fails if a
 * later SDK changes it, and the HTTP server does not start on a store that does not apply it
 * (`assertTaskStoreIsolatesCallers`).
 */
export function taskStoreForCaller(store: TaskStore, callerId: string): TaskStore {
  if (typeof callerId !== "string" || callerId.length === 0) {
    throw new Error("taskStoreForCaller: a caller id is required to scope the task store");
  }
  return {
    createTask: (taskParams, requestId, request) =>
      store.createTask(taskParams, requestId, request, callerId),
    getTask: (taskId) => store.getTask(taskId, callerId),
    storeTaskResult: (taskId, status, result) =>
      store.storeTaskResult(taskId, status, result, callerId),
    getTaskResult: (taskId) => store.getTaskResult(taskId, callerId),
    updateTaskStatus: (taskId, status, statusMessage) =>
      store.updateTaskStatus(taskId, status, statusMessage, callerId),
    listTasks: (cursor) => store.listTasks(cursor, callerId),
  };
}

/** How long the probe task of `assertTaskStoreIsolatesCallers` is kept. Nobody can see it meanwhile. */
const ISOLATION_PROBE_TTL_MS = 1_000;

/**
 * Throws unless `store` keeps one caller's tasks from another.
 *
 * `taskStoreForCaller` names the owner on every operation; whether a task is then hidden from
 * the others is up to the store. The SDK's does it from 1.32.0. An older one, or another
 * implementation put in its place, would take the owner and ignore it, and every caller would
 * again see every task with nothing to show for it. So the HTTP server asks the store once,
 * before it listens: a task created for one made-up caller must be found by that caller and by
 * no other, neither by its id nor in a list. A server that cannot tell does not start.
 */
export async function assertTaskStoreIsolatesCallers(store: TaskStore): Promise<void> {
  const owner = taskStoreForCaller(store, `isolation-probe-owner-${randomUUID()}`);
  const stranger = taskStoreForCaller(store, `isolation-probe-stranger-${randomUUID()}`);

  const probe = await owner.createTask({ ttl: ISOLATION_PROBE_TTL_MS }, "isolation-probe", {
    method: "tools/call",
    params: { name: "isolation-probe" },
  });
  const foundByOwner = (await owner.getTask(probe.taskId))?.taskId === probe.taskId;
  const foundByStranger = (await stranger.getTask(probe.taskId)) !== null;
  // A caller nobody has ever been has no tasks: anything in its list is somebody else's.
  const listedToStranger = (await stranger.listTasks()).tasks.length > 0;

  if (!foundByOwner || foundByStranger || listedToStranger) {
    throw new Error(
      "The task store does not keep one caller's tasks from another " +
        `(owner finds its task: ${foundByOwner}; another caller finds it by id: ${foundByStranger}; ` +
        `another caller is listed tasks: ${listedToStranger}). ` +
        "Refusing to serve several callers over HTTP on it. " +
        "The store must apply the owner passed as the session id (@modelcontextprotocol/sdk >= 1.32.0).",
    );
  }
}
