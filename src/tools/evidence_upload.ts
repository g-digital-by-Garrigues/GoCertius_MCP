// Custom tool: evidence_upload — uploads a local file (path or base64) as evidence in one step.
// Computes the SHA-256 locally, registers the evidence record (custodyType INTERNAL), then PUTs the
// bytes to the presigned S3 URL — so clients without code execution (e.g. Claude Desktop) can attach
// files without pre-hashing or a manual PUT. Custom-only tool (no backing OpenAPI op); registered via
// product.config customOnlyTools (STR-E13-05).
// Paths are relative to the emitted location: dist-repos/gocertius/src/tools/

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createClient, createConfig } from "../api/client/index.js";
import { createEvidenceControllerRun, showEvidenceGroupControllerRun } from "../api/sdk.gen.js";
import {
  defineTool,
  FileIngestionError,
  httpRequestContext,
  registerEvidence,
  requireFileEvidenceGroup,
  uploadEvidenceFile,
} from "../core/index.js";

const MAX_BASE64_BYTES = 10 * 1024 * 1024; // ~10 MB decoded

export const evidence_upload = defineTool({
  name: "evidence_upload",
  description:
    "Uploads a local file as evidence in one step: computes its SHA-256, registers the evidence " +
    "record (custodyType INTERNAL = GoCertius stores the file), and uploads the bytes to S3 — no " +
    "manual hashing or PUT needed; returns uploaded:true. " +
    "Requires: case_file_create → caseFileId, evidence_group_create → evidenceGroupId (a FILE group). " +
    "Provide EXACTLY ONE of `filePath` (absolute local path, stdio/local mode only) or " +
    "`contentBase64` (base64-encoded file content, ~10 MB max). " +
    "Use evidence_upload when the file is on the local machine; use evidence_create when you already " +
    "have the SHA-256 hash, need to inspect/use uploadFileUrl manually, or have a public fileUrl. " +
    "After this tool succeeds, verify with evidence_get/evidence_list and only then call evidence_seal. " +
    "If the upload fails, the error gives the evidence's id: finish it with evidence_upload_url_create and do " +
    "not upload the file again here, which would register a second evidence. Local files must be under 1 GiB.",
  inputSchema: z
    .object({
      caseFileId: z.string().uuid().describe("UUID of the case file"),
      evidenceGroupId: z.string().uuid().describe("UUID of the evidence group"),
      title: z.string().max(128).describe("Human-readable title for the evidence"),
      fileName: z.string().describe("File name including extension"),
      filePath: z
        .string()
        .optional()
        .describe(
          "Absolute local path to the file (stdio/local mode only). The tool will create evidence, receive uploadFileUrl, and PUT this file to it.",
        ),
      contentBase64: z
        .string()
        .optional()
        .describe(
          "Base64-encoded file content (~10 MB max). The tool will create evidence, receive uploadFileUrl, and PUT these bytes to it.",
        ),
    })
    .refine((v) => !!v.filePath !== !!v.contentBase64, {
      message: "Provide exactly one of filePath or contentBase64",
    }),
  annotations: {
    title: "Evidence Upload",
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  pollable: false,
  idempotencyWindowSeconds: 60,
  async execute(input, ctx) {
    const { caseFileId, evidenceGroupId, title, fileName, filePath, contentBase64 } = input as {
      caseFileId: string;
      evidenceGroupId: string;
      title: string;
      fileName: string;
      filePath?: string;
      contentBase64?: string;
    };

    // Security: an HTTP (multi-user) server must never read arbitrary local paths.
    if (filePath && httpRequestContext.getStore()) {
      throw new FileIngestionError(
        "path",
        "filePath only works when the server runs on your own machine, and this one is remote",
        "Send the content in contentBase64 (~10 MB max), or use evidence_create with a public fileUrl.",
      );
    }
    const file = await ctx.files.resolve(
      filePath
        ? { source: "path", path: filePath }
        : { source: "base64", filename: fileName, contentBase64: contentBase64 ?? "" },
    );
    if (!filePath && file.size > MAX_BASE64_BYTES) {
      throw new FileIngestionError(
        "base64",
        "contentBase64 exceeds the ~10 MB limit",
        "Use evidence_create with a public fileUrl, or filePath when the server runs on your machine.",
      );
    }
    const id = randomUUID();

    const token = ctx.auth?.token ?? "";
    const sdkClient = createClient(
      createConfig({
        baseUrl: process.env.MCP_API_BASE_URL ?? "https://api-gocertius.gocertius.io",
        headers: { Authorization: `Bearer ${token}` },
      }),
    );

    await requireFileEvidenceGroup("evidence_upload", () =>
      showEvidenceGroupControllerRun({
        client: sdkClient,
        path: { caseFileId, id: evidenceGroupId },
      }),
    );

    const evidence = { caseFileId, evidenceGroupId, id };
    const data = await registerEvidence("evidence_upload", evidence, "INTERNAL", () =>
      createEvidenceControllerRun({
        client: sdkClient,
        body: { ...evidence, title, fileName, hash: file.sha256, custodyType: "INTERNAL" },
      }),
    );
    await uploadEvidenceFile("evidence_upload", evidence, fileName, data.uploadFileUrl, file);
    return { id, hash: file.sha256, uploaded: true };
  },
});
