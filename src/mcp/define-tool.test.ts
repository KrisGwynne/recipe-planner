import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineTool, TOOL_FAILED, ToolError, type ToolCaller } from "./define-tool";

vi.mock("@/data", () => ({}));

const caller = { ctx: { userId: "kris" }, scopes: ["read"], origin: "https://recipes.example" } as unknown as ToolCaller;
const run = vi.fn();
const tool = defineTool({
  name: "test_tool",
  title: "Test",
  description: "",
  scope: "read",
  input: z.object({ id: z.string() }),
  output: z.strictObject({ name: z.string() }),
  run,
});

const log = vi.spyOn(console, "error");
beforeEach(() => void log.mockImplementation(() => {}));
afterEach(() => vi.clearAllMocks());

describe("defineTool", () => {
  it("runs with the caller's household and checked input, and cleans the answer", async () => {
    run.mockResolvedValue({ name: "Pas\u200Bta" });
    expect(await tool.call(caller, { id: "x", extra: 1 })).toEqual({ ok: true, data: { name: "Pasta" } });
    expect(run).toHaveBeenCalledWith({ ctx: caller.ctx, origin: caller.origin }, { id: "x" });
  });

  it("refuses without the scope, and bad input, without running", async () => {
    expect(await tool.call({ ...caller, scopes: ["recipes:write"] }, { id: "x" })).toMatchObject({ ok: false, error: expect.stringContaining("isn't allowed") });
    expect(await tool.call(caller, {})).toMatchObject({ ok: false, error: expect.stringMatching(/^id: /) });
    expect(run).not.toHaveBeenCalled();
  });

  it("doesn't send anything it didn't say it would", async () => {
    run.mockResolvedValue({ name: "Pasta", secret: "email" });
    expect(await tool.call(caller, { id: "x" })).toEqual({ ok: false, error: TOOL_FAILED });
  });

  it("passes on its own errors, and hides others, logging what kind but not their text", async () => {
    run.mockRejectedValueOnce(new ToolError("No such recipe"));
    expect(await tool.call(caller, { id: "x" })).toEqual({ ok: false, error: "No such recipe" });
    expect(log).not.toHaveBeenCalled();

    const cause = Object.assign(new Error("params: Gran's secret pie"), { code: "23505" });
    run.mockRejectedValueOnce(new Error("Failed query: insert Gran's secret pie", { cause }));
    expect(await tool.call(caller, { id: "x" })).toEqual({ ok: false, error: TOOL_FAILED });
    expect(JSON.stringify(log.mock.calls)).toContain("23505");
    expect(JSON.stringify(log.mock.calls)).not.toContain("Gran");
  });
});
