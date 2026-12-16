// Custom tool: dossier_certify — a long-running task (MCP Tasks). The certify call only starts the
// work (the API answers 202); the task ends when the platform reports the outcome, by its event
// (through the SSE bridge) or by a read of the dossier's status, whichever comes first. The wait
// is bounded, so the tool also works from a client that does not ask for a task: it gets the
// outcome as the call's own answer.
//
// The description is read in two places: by an MCP client, where the call waits as described
// above, and in the n8n node, which calls the endpoint below directly and returns at once. Keep
// it true for both.
// n8n-http: PUT /case-files/{caseFileId}/dossiers/{dossierId}/certify
// Paths are relative to the emitted location: dist-repos/gocertius/src/tools/

import { z } from "zod";
import { createClient, createConfig } from "../api/client/index.js";
import { certifyDossierControllerRun, showDossierControllerRun } from "../api/sdk.gen.js";
import {
  defineTool,
  dossierCertificationPolling,
  type ToolContext,
  UpstreamHttpError,
} from "../core/index.js";

const inputSchema = z.object({
  caseFileId: z.string().describe("UUID of the case file that owns this dossier"),
  dossierId: z.string().describe("UUID of the dossier to certify (must be in DRAFT status)"),
});

function apiClient(ctx: ToolContext) {
  return createClient(
    createConfig({
      baseUrl: process.env.MCP_API_BASE_URL ?? "https://api-gocertius.gocertius.io",
      headers: {
        Authorization: `Bearer ${ctx.auth?.token ?? ""}`,
        ...(ctx.correlationId ? { "X-Correlation-Id": ctx.correlationId } : {}),
      },
    }),
  );
}

export const dossier_certify = defineTool({
  name: "dossier_certify",
  description:
    "Certifies a DRAFT dossier, generating its certificate (403 if not DRAFT; also 403 if you " +
    "are not the dossier's owner or lack the editor role on the case file). Requires: " +
    "dossierId, caseFileId, and at least one evidence linked with dossier_evidence_link, all " +
    "COMPLETED and no more than the platform's maximum, else 409. The dossier goes DRAFT → " +
    "CERTIFYING → CERTIFIED within seconds, or back to DRAFT if certification fails. Read the " +
    "result: status CERTIFIED means it is done, so download with dossier_document_url; an " +
    "error saying the dossier is back in DRAFT means certification failed, and the call can be " +
    "repeated; any other error means the call was refused: fix the cause before calling it " +
    "again; any other answer means the outcome is not known yet, so poll dossier_get until " +
    "CERTIFIED (DRAFT there means it failed) and do not certify again meanwhile. For one " +
    "evidence group, dossier_group_certify creates and certifies in one call.",
  inputSchema,
  annotations: {
    title: "Dossier Certify",
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  // A task that ends on the platform's event, with its own bounded status reads as the time
  // limit (see dossierCertificationPolling in core). "optional": any client can call it.
  pollable: true,
  sseOnly: true,
  taskSupport: "optional",
  // While the task runs, a client that gave up on the call and repeats it gets the same task, not
  // a second certify call. Five minutes: well over the wait (45 s after the certify call is
  // accepted) plus a slow certify call, and over the 60 s a client usually gives a request. A
  // task that failed, or that ended because the time was up, is forgotten at once: the next call
  // runs. One that ended CERTIFIED keeps answering with that.
  idempotencyWindowSeconds: 300,
  async execute(input, ctx) {
    const { caseFileId, dossierId } = input as { caseFileId: string; dossierId: string };
    const response = await certifyDossierControllerRun({
      client: apiClient(ctx),
      path: { caseFileId, dossierId },
    });
    if (response.error !== undefined) {
      // Status-aware, so that an expired session (401) is renewed and the call repeated, and a
      // refusal (403, 409) reaches the agent with its code.
      throw UpstreamHttpError.fromParsedError(
        response.response?.status ?? 0,
        response.error,
        "dossier_certify",
      );
    }
    // Not the task's result: the call was accepted, the outcome comes later.
    return { dossierId, status: "CERTIFYING" };
  },
  pollForCompletion(input, ctx) {
    const { caseFileId, dossierId } = input as { caseFileId: string; dossierId: string };
    return dossierCertificationPolling(dossierId, async () => {
      const response = await showDossierControllerRun({
        client: apiClient(ctx),
        path: { caseFileId, dossierId },
      });
      if (response.error !== undefined) {
        throw UpstreamHttpError.fromParsedError(
          response.response?.status ?? 0,
          response.error,
          "dossier_certify",
        );
      }
      return response.data?.status;
    });
  },
});
