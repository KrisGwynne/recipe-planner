import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Lint keeps the MCP server away from the session and the database (PP-364).
// This checks the rules in eslint.config.mjs still catch what they're for.

const eslint = new ESLint();

async function restricted(filePath: string, line: string): Promise<boolean> {
  const [result] = await eslint.lintText(`${line}\nexport const y = x;\n`, { filePath });
  return result.messages.some(({ ruleId }) => ruleId === "no-restricted-imports");
}

describe("imports under src/mcp", () => {
  it.each([
    'import { x } from "@/auth";',
    'import { x } from "../auth";',
    'import { x } from "next-auth";',
    'import { x } from "@/app/(app)/import/actions";',
    'import { requireHousehold as x } from "@/data";',
    'import { x } from "@/data/recipes";',
    'import { x } from "@/db";',
    'import { x } from "@/db/schema";',
    'import { x } from "drizzle-orm";',
  ])("can't have %s", async (line) => {
    expect(await restricted("src/mcp/tools/new-tool.ts", line)).toBe(true);
  }, 30_000);

  it("can use the data layer, and other code can still get the household", async () => {
    expect(await restricted("src/mcp/tools/new-tool.ts", 'import { listRecipes as x } from "@/data";')).toBe(false);
    expect(await restricted("src/app/page.tsx", 'import { requireHousehold as x } from "@/data";')).toBe(false);
  }, 30_000);
});
