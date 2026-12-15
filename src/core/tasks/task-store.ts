/**
 * The process-wide task store.
 *
 * The SDK's in-memory store keeps one timer per task for as long as the task is kept (a day for
 * most tools, seven for one that waits for a person), and a pending timer keeps a Node process
 * running. A stdio server has to end when its client closes the pipe, as it does while it holds
 * no task. So the timers are told not to hold the process: a task is still dropped when its time
 * comes, if the process is still there.
 */
import { InMemoryTaskStore } from "@modelcontextprotocol/sdk/experimental";

class ProcessFriendlyTaskStore extends InMemoryTaskStore {
  override async createTask(
    ...args: Parameters<InMemoryTaskStore["createTask"]>
  ): ReturnType<InMemoryTaskStore["createTask"]> {
    const task = await super.createTask(...args);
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
