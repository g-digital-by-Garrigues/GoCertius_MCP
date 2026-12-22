/**
 * Stdio transport adapter (E3-01, FR-E-001, FR-E-004).
 * Wraps SDK's StdioServerTransport. All logging goes to stderr.
 * No stdout writes outside JSON-RPC frames (AC4).
 */
import { constants as bufferConstants } from "node:buffer";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

export { StdioServerTransport };

/**
 * The most the stdio server holds of a message it is still reading: the longest string this
 * runtime can build (512 MiB on today's Node).
 *
 * Until 1.29 the SDK read a message of any size. From 1.30 it closes the transport — the server
 * is gone for its client — when what it has buffered passes a limit, 10 MiB by default. A file
 * sent as base64 is part of one message: evidence_upload's documented ~10 MB alone is 13.4 MiB
 * once encoded, and one call can carry several files. On the SDK's default those calls, which
 * worked, would end the server.
 *
 * This limit takes away nothing that could be read before. A message becomes one string before
 * it is parsed, and base64 is one byte per character, so a longer one never became a message.
 * What changes is how such a message ends. Before, the SDK failed to read the line, kept it and
 * tried again, forever: the process spun and answered nothing. Now it reports the error (logged
 * by the server, see server.ts) and closes.
 *
 * stdio has one client, the process that started this one, so this is a bound on a mistake and
 * not a defence against a stranger: the HTTP transport has its own cap (MCP_HTTP_MAX_BODY_BYTES).
 */
export const STDIO_MAX_MESSAGE_BYTES = bufferConstants.MAX_STRING_LENGTH;

/** The SDK's stdio transport, reading every message that can be read. */
export class StdioTransport extends StdioServerTransport {
  constructor() {
    super(process.stdin, process.stdout, { maxBufferSize: STDIO_MAX_MESSAGE_BYTES });
  }
}
