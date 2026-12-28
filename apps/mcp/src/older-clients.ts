import { INVALID_PARAMS, ProtocolError } from "@modelcontextprotocol/server";
import type {
  CallToolResult,
  ListToolsResult,
  McpServer,
} from "@modelcontextprotocol/server";

import { errorResult } from "./tools/helpers.js";

/**
 * Two answers version 2 of the MCP SDK words differently, kept as version 1
 * gave them for clients on a protocol version before 2026-07-28, which cache
 * the tool list (ChatGPT reviews it) and may still call a tool by an old name.
 */

const JSON_SCHEMA_DRAFT = "http://json-schema.org/draft-07/schema#";

/** A listed tool's schema dialect and its (absent) task support. */
const asListedBefore = ({
  inputSchema,
  ...tool
}: ListToolsResult["tools"][number]) => ({
  ...tool,
  execution: { taskSupport: "forbidden" as const },
  inputSchema: { ...inputSchema, $schema: JSON_SCHEMA_DRAFT },
});

export const answerAsBefore = ({ server }: McpServer) => {
  server.use("tools/list", async (request, ctx, next) => {
    // SAFETY: the SDK's own tools/list handler answers a ListToolsResult
    const listed = (await next(request, ctx)) as ListToolsResult;

    return { ...listed, tools: listed.tools.map(asListedBefore) };
  });

  // An unknown tool was a result the model reads and recovers from, not a
  // protocol error. A malformed call (no name, say) throws the same code and
  // stays a protocol error, so the message tells them apart
  server.use("tools/call", async (request, ctx, next) => {
    try {
      return await next(request, ctx);
    } catch (error) {
      const isUnknownTool =
        error instanceof ProtocolError &&
        error.code === INVALID_PARAMS &&
        error.message === `Tool ${String(request.params?.name)} not found`;

      if (isUnknownTool) {
        return errorResult(
          `MCP error ${error.code}: ${error.message}`
        ) satisfies CallToolResult;
      }

      throw error;
    }
  });
};
