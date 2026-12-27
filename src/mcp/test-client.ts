// Talks to the MCP server in tests the way an AI app does: one JSON-RPC
// message in a POST.
import { POST } from "@/app/api/mcp/route";

export type RpcAnswer = { result?: Record<string, unknown>; error?: { code: number; message: string } };
export type ToolAnswer = { isError?: boolean; structuredContent?: Record<string, unknown>; content: { type: string; text: string }[] };

export const post = (body: string, headers: Record<string, string>) =>
  POST(
    new Request("https://recipes.example/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", host: "recipes.example", ...headers },
      body,
    }),
  );

export const send = (secret: string, message: object) =>
  post(JSON.stringify({ jsonrpc: "2.0", id: 1, ...message }), { authorization: `Bearer ${secret}` });

/** The answer, sent as JSON or as a one-event stream. */
export async function answer(response: Response): Promise<RpcAnswer> {
  const body = await response.text();
  return JSON.parse(body.match(/^data: (\{.*)$/m)?.[1] ?? body);
}

export const initialize = {
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};

export const listTools = async (secret: string) =>
  (await answer(await send(secret, { method: "tools/list" }))).result!.tools as { name: string; inputSchema: object; outputSchema: object; annotations: object }[];

export const callTool = async (secret: string, name: string, args: object = {}) =>
  (await answer(await send(secret, { method: "tools/call", params: { name, arguments: args } }))).result as unknown as ToolAnswer;
