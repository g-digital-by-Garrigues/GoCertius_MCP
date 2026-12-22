/**
 * Waiting for the outcome of an operation the platform has already accepted (EAD Factory:
 * `evidence_create_sealed`, `notification_request_send`).
 *
 * What the task ends with is what an identical call is answered with for the tool's whole window, because an
 * accepted operation is never run twice. So the answer has to be the last word, or say where to find it: a
 * status read that fails decides nothing, and the end of the wait names what was made and what to read.
 */
import { type SdkErrorEnvelope, UpstreamHttpError } from "../errors/index.js";
import type { PollConfig, PollStatusCheck } from "../tools/index.js";

/** Whether an SDK error is the platform's refusal (4xx). Any other one, or no answer, says nothing of what it did. */
export function isRefusal(response: SdkErrorEnvelope): boolean {
  const status = response.response?.status ?? 0;
  return status >= 400 && status < 500;
}

export interface AcceptedPollingOptions {
  intervalMs: number;
  maxAttempts: number;
  /** One status read. It throws when the read fails. */
  check: () => Promise<PollStatusCheck>;
  /** How long the polling lasts, in words. */
  duration: string;
  /** What the agent is told when the wait ends without an outcome: what was accepted, its ids, which tool reads it. */
  whereToRead: string;
}

/** The credential no longer reads the status, and a task keeps the one it started with: more reads end the same. */
function cannotRead(err: unknown): boolean {
  return err instanceof UpstreamHttpError && (err.status === 401 || err.status === 403);
}

export function acceptedOperationPolling(options: AcceptedPollingOptions): PollConfig {
  let lastFailure: string | undefined;
  return {
    intervalMs: options.intervalMs,
    maxAttempts: options.maxAttempts,
    checkStatus: async () => {
      try {
        const outcome = await options.check();
        lastFailure = undefined;
        return outcome;
      } catch (err) {
        lastFailure = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        if (!cannotRead(err)) return { status: "pending" };
        return {
          status: "failed",
          error: `The status could not be read (${lastFailure}). ${options.whereToRead}`,
        };
      }
    },
    onTimeout: () => ({
      status: "failed",
      error: `Polling timed out after ${options.duration}. ${options.whereToRead}${lastFailure ? ` (The last status read failed: ${lastFailure})` : ""}`,
    }),
  };
}

/** Reads of a group that is still OPEN, after a close call that got no answer, before it counts as not closed. */
const OPEN_READS_AFTER_NO_ANSWER = 3;

/**
 * The seal of `evidence_create_sealed`: reads the group until it is CLOSED.
 *
 * Repeating that tool's call without an `evidenceGroupId` makes another group, so once a file is in the one it
 * made the tool does not fail: it comes here, also when the group could not be sealed (`stopped`) or the answer
 * to the close call was lost (`closeAnswered: false`, where the group's own status says what happened).
 */
export function evidenceSealPolling<Group extends { status?: string }>(options: {
  caseFileId: string;
  evidenceGroupId: string;
  closeAnswered: boolean;
  /** Why the call could not seal the group, when it already knows. */
  stopped?: string | undefined;
  /** The group as the platform has it now. It throws when the read fails. */
  readGroup: () => Promise<Group | undefined>;
  /** The task's result once the group is CLOSED. */
  sealed: (group: Group) => unknown;
  /** Whether that group has no valid proof of any file of the call: then the same call may run again. */
  nothingSealed?: (group: Group) => boolean;
}): PollConfig {
  const group = `Evidence group ${options.evidenceGroupId} (case file ${options.caseFileId})`;
  const doNotRepeat = "Do not repeat this evidence_create_sealed call.";
  let openReads = 0;
  return acceptedOperationPolling({
    intervalMs: 5000,
    maxAttempts: 60,
    duration: "about 5 minutes",
    whereToRead: `${group} was sent to be sealed and was not seen CLOSED yet: read it with evidence_group_get. ${doNotRepeat}`,
    check: async () => {
      if (options.stopped !== undefined) {
        return {
          status: "failed",
          error: `${group} was not sealed: ${options.stopped}. To finish, call evidence_create_sealed with this evidenceGroupId and the same files: those that are already in the group are not added again. Without evidenceGroupId it would make another group.`,
        };
      }
      const current = await options.readGroup();
      if (current?.status === "CLOSED")
        return {
          status: "completed",
          result: options.sealed(current),
          repeatable: options.nothingSealed?.(current) ?? false,
        };
      if (current?.status !== "OPEN") return { status: "pending" };
      openReads += 1;
      if (!options.closeAnswered && openReads < OPEN_READS_AFTER_NO_ANSWER) {
        return { status: "pending" };
      }
      return {
        status: "failed",
        error: `${group} is OPEN: it was not sealed, and the files are already in it. Read it with evidence_group_get and, when its evidences.inProcess and evidences.failed are 0, seal it with evidence_group_close (evidencesCount: its evidences.completed). ${doNotRepeat}`,
      };
    },
  });
}
