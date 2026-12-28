import type { z } from "zod";
import type { Caller, HouseholdContext } from "@/data";
import { cleanDeep } from "./clean-text";
import type { Scope } from "./scopes";

// The one way to make an MCP tool (PP-364). `defineTool` wraps `run` so every
// tool checks its scope and input, keeps to its declared output, strips
// invisible characters and turns errors into plain words, and none can forget.
//
// `run` gets the household context of the person the connection belongs to,
// this site's address and checked input, nothing else.

export type ToolCaller = Caller & {
  /** This site's address as the AI app reached it, for links. */
  origin: string;
};

/** An error the AI app is told about, in plain words. Any other error is logged and hidden. */
export class ToolError extends Error {}

export const TOOL_FAILED = "Something went wrong in Recipe planner. Try again in a little while.";
const missingScope = (title: string) =>
  `This connection isn't allowed to do that (${title}). To change what it's allowed to do, the user can remove it in Recipe planner, under Household → Connect your AI, and connect it again.`;

export type ToolResult = { ok: true; data: Record<string, unknown> } | { ok: false; error: string };

type ToolDefinition<I extends z.ZodObject, O extends z.ZodObject> = {
  /** snake_case. */
  name: string;
  /** For people, e.g. "List recipes". */
  title: string;
  /** For the AI: what it does and when to use it. */
  description: string;
  scope: Scope;
  /** It changes nothing. Any tool with the read scope is. */
  readOnly?: boolean;
  /** It can replace something already saved, so apps ask first. */
  destructive?: boolean;
  /** It fetches something from the web. */
  openWorld?: boolean;
  /** Describe each field with `.describe()`. */
  input: I;
  /** Exactly what may be sent: `z.strictObject`, so anything extra is an error, not a leak. */
  output: O;
  run: (caller: { ctx: HouseholdContext; origin: string }, input: z.output<I>) => Promise<z.input<O>>;
};

export type McpTool = {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly scope: Scope;
  readonly input: z.ZodObject;
  readonly output: z.ZodObject;
  readonly readOnly: boolean;
  readonly destructive: boolean;
  readonly openWorld: boolean;
  /** The only way to use a tool. Never throws. */
  call: (caller: ToolCaller, input: unknown) => Promise<ToolResult>;
};

export function defineTool<I extends z.ZodObject, O extends z.ZodObject>(definition: ToolDefinition<I, O>): McpTool {
  const { run, destructive = false, openWorld = false, readOnly = definition.scope === "read", ...tool } = definition;

  async function attempt(caller: ToolCaller, rawInput: unknown): Promise<ToolResult> {
    if (!caller.scopes.includes(tool.scope)) throw new ToolError(missingScope(tool.title));

    const input = tool.input.safeParse(rawInput ?? {});
    if (!input.success) {
      const [issue] = input.error.issues;
      throw new ToolError(`${issue.path.join(".") || "Input"}: ${issue.message}`);
    }

    const data = await run({ ctx: caller.ctx, origin: caller.origin }, input.data);
    return { ok: true, data: cleanDeep(tool.output.parse(data)) };
  }

  return {
    ...tool,
    destructive,
    openWorld,
    readOnly,
    async call(caller, rawInput) {
      try {
        return await attempt(caller, rawInput);
      } catch (error) {
        if (error instanceof ToolError) return { ok: false, error: cleanDeep(error.message) };
        console.error(`MCP tool ${tool.name} failed:`, errorKind(error));
        return { ok: false, error: TOOL_FAILED };
      }
    },
  };
}

/** What kind of error it was, for the log. Never its message: a database error's holds the query and what was in it. */
export function errorKind(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  const { cause } = error;
  const code = [error, cause].map((e) => (e as { code?: unknown } | undefined)?.code).find((c) => typeof c === "string" || typeof c === "number");
  return [error.name, cause instanceof Error && cause.name, code].filter(Boolean).join(" ");
}
