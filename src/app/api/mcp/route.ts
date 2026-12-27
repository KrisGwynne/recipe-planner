import { handleMcpRequest } from "@/mcp/server";

/** Where a connected AI app reaches its user's recipes (PP-364). Next answers other methods with 405. */
export const POST = (request: Request) => handleMcpRequest(request);
