/**
 * Evidence goes into FILE groups only (#142; GoCertius and EAD Enterprise Suite).
 *
 * Photo, video and web-plugin evidence is captured in the app or the plugin. The tools that add evidence to a
 * group read it first and add nothing to one of another type. Reading, listing and sealing it stays allowed.
 */
import { type SdkErrorEnvelope, toolRefusal, upstreamFromSdkResponse } from "../errors/index.js";

/** Throws unless `type`, an evidence group's own, is FILE. */
export function assertFileEvidenceGroup(operation: string, type: unknown): void {
  if (type === "FILE") return;
  const shown = typeof type === "string" && type !== "" ? type : "unknown";
  throw toolRefusal({
    operation,
    upstream: new Error(
      `This evidence group's type is ${shown}, not FILE: photo, video and web-plugin evidence can only be captured from the GoCertius app or plugin. Nothing was created or uploaded.`,
    ),
    remediation:
      "Create a FILE evidence group (evidence_group_create) and add the file to that one. FILE is right for any file you already have, including a photo or a video.",
    suggestedTool: "evidence_group_create",
  });
}

/** Reads the group and throws unless it takes files. A group that cannot be read gets nothing either. */
export async function requireFileEvidenceGroup(
  operation: string,
  readGroup: () => Promise<SdkErrorEnvelope & { data?: unknown }>,
): Promise<void> {
  const response = await readGroup();
  if (response.error !== undefined) throw upstreamFromSdkResponse(response, operation);
  assertFileEvidenceGroup(operation, (response.data as { type?: unknown } | undefined)?.type);
}
