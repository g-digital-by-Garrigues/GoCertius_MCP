// Custom tool: evidence_upload_url_create — asks for a new upload URL for an evidence that is already registered
// and, with `file`, uploads it too: an assistant that cannot make a PUT itself could not use the URL.
// The platform signs the URL for the hash the evidence was REGISTERED with, whatever `hash` says, so the
// registered one is read first and a different one is refused here, with the reason.
// n8n-http: POST /case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/evidences/{id}/upload-url
// mcp-only-inputs: file
// (`file` is handled in this file, not by the REST call: the n8n node must not offer it.)
// Same file in GoCertius and EAD Enterprise Suite (only the default host differs).

import { z } from "zod";
import { createClient, createConfig } from "../api/client/index.js";
import { showEvidenceControllerRun, uploadUrlEvidenceControllerRun } from "../api/sdk.gen.js";
import {
  assertFileHash,
  defineTool,
  FileInput,
  toolRefusal,
  uploadEvidenceFile,
  upstreamFromSdkResponse,
} from "../core/index.js";

const OPERATION = "evidence_upload_url_create";

export const evidence_upload_url_create = defineTool({
  name: "evidence_upload_url_create",
  description:
    "Finishes the upload of an evidence that is already registered and has no file yet: its uploadFileUrl " +
    "expired, or the upload was cut short. Requires: the evidence's id, evidenceGroupId and caseFileId, and the " +
    "fileName and SHA-256 hex hash it was registered with (evidence_get shows them). With `file`, uploads it " +
    "and returns uploaded:true. Without it, returns a new uploadFileUrl and its expiration: PUT the exact bytes " +
    "there with header x-amz-checksum-sha256 = base64 of the same SHA-256. It does not change the registered " +
    "hash: for another file, evidence_delete this one and register a new one. Then poll evidence_get until " +
    "COMPLETED. A group left CLOSING because this file never arrived closes once it does.",
  inputSchema: z.object({
    caseFileId: z.string().uuid().describe("UUID of the case file"),
    evidenceGroupId: z.string().uuid().describe("UUID of the evidence group"),
    id: z.string().uuid().describe("UUID of the evidence, already registered"),
    fileName: z.string().min(1).describe("Original file name including extension"),
    hash: z.string().describe("SHA-256 hex digest the evidence was registered with (64 hex chars)"),
    file: FileInput.optional().describe(
      "Optional. The file, for this tool to upload it: a public HTTPS URL, base64 content or, only when the server runs on your machine, an absolute local path.",
    ),
  }),
  annotations: {
    title: "Evidence Upload URL Create",
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    // `file` can be a URL: the server downloads from whatever address it is given (#145).
    openWorldHint: true,
  },
  pollable: false,
  // Never a saved answer: the URL it gave before is what may have expired.
  idempotencyWindowSeconds: 0,
  async execute(input, ctx) {
    const {
      caseFileId,
      evidenceGroupId,
      id,
      fileName,
      hash,
      file: source,
    } = input as {
      caseFileId: string;
      evidenceGroupId: string;
      id: string;
      fileName: string;
      hash: string;
      file?: FileInput;
    };
    const evidence = { caseFileId, evidenceGroupId, id };
    const client = createClient(
      createConfig({
        baseUrl: process.env.MCP_API_BASE_URL ?? "https://api-gocertius.gocertius.io",
        headers: {
          Authorization: `Bearer ${ctx.auth?.token ?? ""}`,
          ...(ctx.correlationId ? { "X-Correlation-Id": ctx.correlationId } : {}),
        },
      }),
    );

    const shown = await showEvidenceControllerRun({ client, path: evidence });
    if (shown.error !== undefined) throw upstreamFromSdkResponse(shown, OPERATION);
    const registered = shown.data as
      | { status?: string; custodyType?: string; hash?: string }
      | undefined;
    const done =
      registered?.custodyType === "EXTERNAL"
        ? "has EXTERNAL custody: only its hash is registered, and its file is not kept here"
        : registered?.status === "COMPLETED"
          ? "is COMPLETED: it already has its file"
          : undefined;
    if (done) {
      throw toolRefusal({
        operation: OPERATION,
        upstream: new Error(`evidence ${id} ${done}`),
        remediation: "There is nothing to upload. Go on with the next step.",
      });
    }
    if (registered?.status === "ERROR") {
      throw toolRefusal({
        operation: OPERATION,
        upstream: new Error(`evidence ${id} is in ERROR: sending its file again changes nothing`),
        remediation: "evidence_delete this evidence and register the file again as a new one.",
      });
    }
    if (registered?.hash && registered.hash.toLowerCase() !== hash.trim().toLowerCase()) {
      throw toolRefusal({
        operation: OPERATION,
        upstream: new Error(
          `evidence ${id} was registered with hash ${registered.hash}, not ${hash}: only that file can be uploaded, and the hash cannot be changed`,
        ),
        remediation:
          "Send the file with the registered hash. If that hash was a mistake, evidence_delete this evidence and register a new one.",
      });
    }

    // Before the URL is asked for: it starts to expire then.
    const file = source ? await ctx.files.resolve(source) : undefined;
    if (file) assertFileHash(OPERATION, file, hash);

    const response = await uploadUrlEvidenceControllerRun({
      client,
      path: evidence,
      body: { fileName, hash },
    });
    if (response.error !== undefined) throw upstreamFromSdkResponse(response, OPERATION);
    if (!file) return response.data;
    await uploadEvidenceFile(OPERATION, evidence, fileName, response.data?.uploadFileUrl, file);
    return { id, uploaded: true };
  },
});
