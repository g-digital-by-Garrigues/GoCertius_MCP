/**
 * Dossier certification as one bounded task (GoCertius and EAD Enterprise Suite).
 *
 * `PUT …/dossiers/{dossierId}/certify` only starts the work: the dossier goes to CERTIFYING and,
 * seconds later, to CERTIFIED, or back to DRAFT when certification fails. The outcome reaches the
 * task two ways: the platform's event, through the SSE bridge, and a read of the dossier's status.
 * What both share lives here, so that the same outcome gives the same result whichever arrives
 * first.
 */
import { toolError, UpstreamHttpError } from "../errors/index.js";
import type { PollConfig, PollStatusCheck } from "../tools/index.js";

/** First status read this long after the certify call was accepted, then one every interval. */
const FIRST_READ_AFTER_MS = 5000;
const READ_EVERY_MS = 5000;
/** Eight reads, 5 to 40 s after the certify call. Certification takes 5 to 30 s. */
const MAX_READS = 8;
/**
 * The wait ends 45 s after the certify call at the latest, however long the reads themselves
 * take: a client that did not ask for a task has to be answered within the 60 s that the MCP
 * SDK's client gives a request by default, and the certify call comes out of the same minute.
 */
const WAIT_LIMIT_MS = 45_000;

/** Told to the client when certification failed, whether the event or the status read says so. */
export const DOSSIER_CERTIFICATION_FAILED_MESSAGE =
  "The platform could not certify the dossier. It is back in DRAFT: certify it again with dossier_certify.";

/**
 * What to do with a dossier whose certification was accepted and has not been seen to end. It
 * names the tool that started it: after dossier_group_certify the dossier exists, under the id
 * given, so calling that tool again would only fail on the id or, with a new one, make a second
 * dossier. A failed certification is retried on the dossier itself, with dossier_certify.
 */
const whatNext = (startedBy: string): string =>
  `Do not call ${startedBy} again: poll dossier_get until its status is CERTIFIED (done), ` +
  "or DRAFT (it failed, and then dossier_certify can be called again).";

/** The task's result once the dossier is certified. */
export function dossierCertifiedResult(dossierId: unknown): { dossierId: unknown; status: string } {
  return { dossierId, status: "CERTIFIED" };
}

/**
 * What a dossier's status says about a certification that was accepted: CERTIFIED is the end,
 * DRAFT means it failed (the certify call left it in CERTIFYING, so only a failure puts it back),
 * and anything else is still in progress.
 */
export function dossierCertificationOutcome(dossierId: string, status: unknown): PollStatusCheck {
  if (status === "CERTIFIED")
    return { status: "completed", result: dossierCertifiedResult(dossierId) };
  if (status === "DRAFT") return { status: "failed", error: DOSSIER_CERTIFICATION_FAILED_MESSAGE };
  return { status: "pending" };
}

/**
 * The bounded status reads of a `dossier_certify` or `dossier_group_certify` task. `readStatus`
 * returns the dossier's current status, or throws when the read fails: a failed read decides
 * nothing, the next one may work. `startedBy` is the tool whose call started the certification.
 *
 * When the time is up the task ends as completed, not failed: the certification was accepted and
 * may well be running, and an error would invite the agent to certify again a dossier that is not
 * in DRAFT. The result says only what was seen: `CERTIFYING` when that is what the last read
 * returned, `UNKNOWN` when the last read told nothing (it failed, it had not answered, or the
 * status was none of the three).
 *
 * A read of the same status tells whether an event that has just arrived is this certification's
 * (the platform saves the dossier's new status before it sends the event). A failure is taken
 * only when the dossier is seen back in DRAFT: while it is CERTIFYING the event is an earlier
 * attempt's, arriving after the retry was accepted, and when the status cannot be read there is
 * no telling, so the status reads are left to find out. Telling the agent that a dossier which
 * is being certified has failed would send it to certify again. A certification is taken unless
 * the dossier is seen in a status that contradicts it: no earlier attempt can have ended
 * certified, or there would have been no retry.
 */
export function dossierCertificationPolling(
  dossierId: string,
  readStatus: () => Promise<unknown>,
  startedBy: "dossier_certify" | "dossier_group_certify" = "dossier_certify",
): PollConfig {
  /**
   * What the task last saw of the dossier: the status its latest polling read returned (nothing
   * while that read has not answered, or if it failed), or what an event's check read after it.
   */
  let lastRead: unknown;
  const pollingRead = async (): Promise<unknown> => {
    lastRead = undefined;
    lastRead = await readStatus();
    return lastRead;
  };
  /** An extra read: it adds to what is known when it answers, and takes nothing away until then. */
  const eventCheckRead = async (): Promise<unknown> => {
    const status = await readStatus();
    lastRead = status;
    return status;
  };
  return {
    initialDelayMs: FIRST_READ_AFTER_MS,
    intervalMs: READ_EVERY_MS,
    maxAttempts: MAX_READS,
    deadlineMs: WAIT_LIMIT_MS,
    checkStatus: async () => {
      try {
        return dossierCertificationOutcome(dossierId, await pollingRead());
      } catch {
        return { status: "pending" };
      }
    },
    confirmEvent: async (outcome) => {
      let status: unknown;
      try {
        status = await eventCheckRead();
      } catch {
        return outcome === "completed";
      }
      if (outcome === "failed") return status === "DRAFT";
      return status !== "CERTIFYING" && status !== "DRAFT";
    },
    onTimeout: () =>
      lastRead === "CERTIFYING"
        ? {
            status: "completed",
            result: {
              dossierId,
              status: "CERTIFYING",
              note: `The dossier was still CERTIFYING when the wait ended. ${whatNext(startedBy)}`,
            },
          }
        : {
            status: "completed",
            result: {
              dossierId,
              status: "UNKNOWN",
              note: `The certification was accepted, but the dossier's status could not be read before the wait ended. ${whatNext(startedBy)}`,
            },
          },
  };
}

/**
 * Makes dossier_group_certify's express call (`start`), which creates the dossier under `dossierId`,
 * links the group's evidences and starts the certification, all in one transaction.
 *
 * A refusal (4xx) left nothing behind, so it is passed on as it is (and a 401 still renews the
 * session). A 5xx, or no answer, says less: the error may have come after the transaction was
 * saved, and an id already in use is itself a 500 (the platform does not look for it before it
 * writes). One read of the dossier by that id tells. When there is one, the agent is told so,
 * because the usual advice for a 5xx, to retry, is wrong here: the same id fails again, and a new
 * one makes a second dossier. When there is none, or the read fails too, the call's own error
 * stands.
 */
export async function startDossierExpress(
  dossierId: string,
  start: () => Promise<void>,
  readStatus: () => Promise<unknown>,
): Promise<void> {
  try {
    await start();
  } catch (err) {
    if (err instanceof UpstreamHttpError && err.status > 0 && err.status < 500) throw err;
    let status: unknown;
    try {
      status = await readStatus();
    } catch {
      throw err;
    }
    const shown = typeof status === "string" ? status : "not known";
    throw toolError({
      operation: "dossier_group_certify",
      upstream: err,
      remediation:
        `A dossier with id ${dossierId} exists (status ${shown}): this call may have created ` +
        "it before the error, or the id was already in use. Do not call " +
        "dossier_group_certify again with this id. Follow that dossier with dossier_get " +
        "(CERTIFYING: in progress; CERTIFIED: done; DRAFT: not certified, dossier_certify " +
        "certifies it), or give a new id for a new dossier.",
      suggestedTool: "dossier_get",
    });
  }
}
