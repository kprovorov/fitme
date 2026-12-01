import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { mcpHandler } from "../mcp-handler.js";

const createServer = () => {
  const server = new McpServer({ name: "test", version: "0.0.0" });

  server.registerTool("echo", { description: "Answers ok." }, () => ({
    content: [{ text: "ok", type: "text" }],
  }));

  return server;
};

const toolCall = () =>
  new Request("http://localhost/", {
    body: JSON.stringify({
      id: 7,
      jsonrpc: "2.0",
      method: "tools/call",
      params: { arguments: {}, name: "echo" },
    }),
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
    },
    method: "POST",
  });

describe(mcpHandler, () => {
  it("serves a request whose body a middleware already read through Hono", async () => {
    const app = new Hono();
    const seen: unknown[] = [];

    app.use(async (c, next) => {
      seen.push(await c.req.json());

      await next();
    });
    app.post("/", mcpHandler(createServer));

    const response = await app.request(toolCall());

    expect(seen).toHaveLength(1);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      id: 7,
      jsonrpc: "2.0",
      result: { content: [{ text: "ok", type: "text" }] },
    });
  });
});
