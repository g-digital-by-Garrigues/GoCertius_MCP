// Custom tool: dossier_group_certify — a long-running task (MCP Tasks), like dossier_certify. The
// express call creates the dossier under the `id` it is given, links the group's evidences and
// starts the certification, all in one transaction, and answers with no body; the task ends when
// the platform reports the outcome, by its event (through the SSE bridge) or by a read of the
// dossier's status, whichever comes first. The wait is bounded, so the tool also works from a
// client that does not ask for a task: it gets the outcome as the call's own answer.
//
// The description is read in two places: by an MCP client, where the call waits as described
// above, and in the n8n node, which calls the endpoint below directly and returns at once. Keep
// it true for both.
// n8n-http: POST /case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/dossier-express
// Paths are relative to the emitted location: dist-repos/gocertius/src/tools/

import { z } from "zod";
import { createClient, createConfig } from "../api/client/index.js";
import { createDossierExpressControllerRun, showDossierControllerRun } from "../api/sdk.gen.js";
import {
  zCreateDossierExpressControllerRunBody,
  zCreateDossierExpressControllerRunPath,
} from "../api/zod.gen.js";
import {
  defineTool,
  dossierCertificationPolling,
  startDossierExpress,
  type ToolContext,
  UpstreamHttpError,
} from "../core/index.js";

// The operation's own path and body fields, as in the generated tool this file replaces.
const inputSchema = z.object({
  ...zCreateDossierExpressControllerRunPath.shape,
  ...zCreateDossierExpressControllerRunBody.shape,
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

/** Reads the dossier's status by its id. Throws when the read fails, with 404 when there is none. */
function dossierStatusReader(ctx: ToolContext, caseFileId: string, id: string) {
  return async (): Promise<unknown> => {
    const response = await showDossierControllerRun({
      client: apiClient(ctx),
      path: { caseFileId, dossierId: id },
    });
    if (response.error !== undefined) {
      throw UpstreamHttpError.fromParsedError(
        response.response?.status ?? 0,
        response.error,
        "dossier_group_certify",
      );
    }
    return response.data?.status;
  };
}

export const dossier_group_certify = defineTool({
  name: "dossier_group_certify",
  description:
    "Creates AND certifies a dossier from ONE evidence group in one call (express path). " +
    "Requires: case_file_create → caseFileId, evidence_group_create → evidenceGroupId. " +
    "Generate a UUID v4 for `id`: the API returns no body, so that `id` IS the dossierId. " +
    "Without evidenceIds it certifies the group's relevant evidences: evidences are created " +
    "relevant, so all of them unless evidence_update set relevant=false. Only COMPLETED " +
    "evidences are certified: any other (still processing, or an id not in the group) is left " +
    "out without an error, and it answers 409 only if none remains, so call it once every " +
    "evidence is COMPLETED. The API does not require the group to be sealed, but sealing it " +
    "first (evidence_seal) is advised. On GoCertius the evidence files are not embedded in the " +
    "certificate. The dossier goes CERTIFYING → CERTIFIED within seconds, or to DRAFT if " +
    "certification fails. Read the result: status CERTIFIED means it is done, so download with " +
    "dossier_document_url; an error saying the dossier is back in DRAFT means certification " +
    "failed: certify it again with dossier_certify, with that id as dossierId; any other error " +
    "means the call was refused and, unless the error says a dossier with that id exists, " +
    "nothing was created: fix the cause and call it again with the same id; any other answer " +
    "means the outcome is not known yet, so poll dossier_get until CERTIFIED (DRAFT there " +
    "means it failed) and do not call this tool again meanwhile. For several groups use " +
    "dossier_create, dossier_evidence_link and dossier_certify.",
  inputSchema,
  annotations: {
    title: "Dossier Group Certify",
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  // A task that ends on the platform's event, with its own bounded status reads as the time
  // limit (see dossierCertificationPolling in core). "optional": any client can call it.
  pollable: true,
  sseOnly: true,
  taskSupport: "optional",
  // While the task runs, a client that gave up on the call and repeats it gets the same task, not
  // a second express call (which would fail: the dossier already exists under that id). Five
  // minutes, as for dossier_certify: well over the wait plus a slow express call and a client's
  // usual 60 s. A task that failed, or that ended because the time was up, is forgotten at once.
  idempotencyWindowSeconds: 300,
  async execute(input, ctx) {
    const { caseFileId, id } = input as { caseFileId: string; id: string };
    const start = async () => {
      const response = await createDossierExpressControllerRun({
        client: apiClient(ctx),
        path: zCreateDossierExpressControllerRunPath.parse(input),
        body: zCreateDossierExpressControllerRunBody.parse(input),
      });
      if (response.error !== undefined) {
        // Status-aware, so that an expired session (401) is renewed and the call repeated, and a
        // refusal (403, 409) reaches the agent with its code.
        throw UpstreamHttpError.fromParsedError(
          response.response?.status ?? 0,
          response.error,
          "dossier_group_certify",
        );
      }
    };
    // A 5xx or no answer is checked against the dossier itself: see startDossierExpress in core.
    await startDossierExpress(id, start, dossierStatusReader(ctx, caseFileId, id));
    // Not the task's result: the call was accepted, the outcome comes later.
    return { dossierId: id, status: "CERTIFYING" };
  },
  pollForCompletion(input, ctx) {
    const { caseFileId, id } = input as { caseFileId: string; id: string };
    const readStatus = dossierStatusReader(ctx, caseFileId, id);
    return dossierCertificationPolling(id, readStatus, "dossier_group_certify");
  },
});
