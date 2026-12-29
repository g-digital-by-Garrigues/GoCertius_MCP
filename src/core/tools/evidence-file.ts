/**
 * The file of an evidence (GoCertius and EAD Enterprise Suite): evidence_create with `fileUrl`, evidence_upload
 * and evidence_upload_url_create.
 *
 * The platform registers the evidence first and takes the bytes afterwards, in a presigned URL. An evidence
 * whose bytes never arrive stays IN_PROCESS, and a group sealed with it stays CLOSING. So whatever can be found
 * wrong is found before registering, and a failure after it says which evidence is left and how to finish it.
 *
 * The bytes are only ever in this process's memory, for as long as the call lasts. Nothing here may write them
 * to disk, log them or keep them (evidence-file.test.ts looks for it).
 */
import {
  type SdkErrorEnvelope,
  toolError,
  toolRefusal,
  UpstreamHttpError,
  upstreamFromSdkResponse,
} from "../errors/index.js";
import type { ResolvedFile } from "../files/index.js";

const PUT_ATTEMPTS = 3;
const PUT_TIMEOUT_MS = 120_000;

export interface EvidenceRef {
  caseFileId: string;
  evidenceGroupId: string;
  id: string;
}

type SdkAnswer = SdkErrorEnvelope & { data?: unknown };

/** Throws unless the file is the one `hash` (SHA-256, hex) names. Call it before registering anything. */
export function assertFileHash(operation: string, file: ResolvedFile, hash: string): void {
  if (file.sha256 === hash.trim().toLowerCase()) return;
  throw toolRefusal({
    operation,
    upstream: new Error(
      `the file does not match hash: its SHA-256 is ${file.sha256}. Nothing was registered or uploaded.`,
    ),
    remediation: `The same call will fail again. If it is the right file, call with hash "${file.sha256}"; if not, give the right file.`,
  });
}

/**
 * Registers an evidence and returns what the platform answered. A refusal is thrown with its status (a 401 is
 * then renewed and retried). Any other failure leaves it unknown whether the evidence was registered: the
 * platform answers `EvidenceCreateError` also when it was.
 */
export async function registerEvidence(
  operation: string,
  { id }: EvidenceRef,
  custodyType: "INTERNAL" | "EXTERNAL",
  register: () => Promise<SdkAnswer>,
): Promise<Record<string, unknown>> {
  const response = await register();
  if (response.error === undefined) return (response.data ?? {}) as Record<string, unknown>;
  const err = upstreamFromSdkResponse(response, operation);
  if (err.status >= 400 && err.status < 500 && err.code !== "EvidenceCreateError") throw err;
  throw toolError({
    operation,
    upstream: new UpstreamHttpError(
      err.status,
      `${err.message}. Evidence ${id} may have been registered all the same`,
      err.fieldErrors,
      err.code,
    ),
    remediation: `Look for ${id} in evidence_list before calling again. If it is there, do not register it again: ${
      custodyType === "EXTERNAL"
        ? "it is done, only its hash is registered."
        : "send its file with evidence_upload_url_create."
    }`,
    suggestedTool: "evidence_list",
  });
}

/** Puts the bytes in the presigned URL. Returns why it could not, or undefined when it could. */
async function putFile(url: string, file: ResolvedFile): Promise<string | undefined> {
  let reason = "";
  for (let attempt = 1; attempt <= PUT_ATTEMPTS; attempt++) {
    try {
      const put = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": file.contentType, "x-amz-checksum-sha256": file.sha256Base64 },
        // A view on the same memory, no copy (the file can be large).
        body: new Uint8Array(
          file.bytes.buffer as ArrayBuffer,
          file.bytes.byteOffset,
          file.bytes.byteLength,
        ),
        signal: AbortSignal.timeout(PUT_TIMEOUT_MS),
      });
      await put.body?.cancel();
      if (put.ok) return undefined;
      reason = `the storage answered HTTP ${put.status}`;
      if (put.status < 500) return reason;
    } catch (err) {
      // Never the error's own text: it can carry the URL, which is a credential while it lasts.
      reason =
        err instanceof Error && err.name === "TimeoutError"
          ? "the upload ran out of time"
          : "the connection to the storage failed";
    }
    if (attempt < PUT_ATTEMPTS) await new Promise((r) => setTimeout(r, 1_000 * attempt));
  }
  return `${reason}, ${PUT_ATTEMPTS} times`;
}

/** Uploads the file of an evidence that is already registered, or throws saying which one and how to go on. */
export async function uploadEvidenceFile(
  operation: string,
  { id, caseFileId, evidenceGroupId }: EvidenceRef,
  fileName: string,
  uploadFileUrl: unknown,
  file: ResolvedFile,
): Promise<void> {
  const reason =
    typeof uploadFileUrl === "string" && uploadFileUrl !== ""
      ? await putFile(uploadFileUrl, file)
      : "the platform returned no upload URL";
  if (reason === undefined) return;
  const input = { caseFileId, evidenceGroupId, id, fileName, hash: file.sha256 };
  throw toolError({
    operation,
    upstream: new Error(
      `evidence ${id} is registered, but its file was not uploaded: ${reason}. It stays IN_PROCESS until the file arrives`,
    ),
    remediation: `Do not register it again. Call evidence_upload_url_create with ${JSON.stringify(input)} and the same file in \`file\`: it asks for a new URL and uploads it. Do not seal the group before evidence_get shows the evidence COMPLETED. To give it up, evidence_delete.`,
    suggestedTool: "evidence_upload_url_create",
  });
}
