import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const dataImports = {
  paths: [
    { name: "drizzle-orm", message: "Query household data through @/data (the data-access layer)." },
    { name: "@vercel/blob", message: "Reach photo files through @/data, which knows whose recipe they belong to (PP-373)." },
  ],
  patterns: [
    {
      group: ["@/db/*", "drizzle-orm/*", "**/db", "**/db/*"],
      message: "Query household data through @/data (the data-access layer).",
    },
    {
      group: ["@/data/*", "!@/data/index"],
      message: "Import from @/data, not its files: contexts only come from requireHousehold or a connection's key.",
    },
    {
      group: ["@/photos/store", "**/photos/store"],
      message: "Reach photo files through @/data, which knows whose recipe they belong to (PP-373).",
    },
  ],
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          varsIgnorePattern: "^_",
          argsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  // No debug logging in app code. Tests may log.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  // Household data goes through the data-access layer (src/data, PP-155): only
  // it, the database module and auth may touch the database. Tests may too.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/data/**", "src/db/**", "src/auth/**", "src/photos/store.ts", "**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", dataImports],
    },
  },
  // The MCP server (PP-364) acts for whoever the key belongs to, never the
  // browser's session, so nothing in src/mcp may sign anyone in or call a
  // server action.
  {
    files: ["src/mcp/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...dataImports.paths,
            { name: "@/data", importNames: ["requireHousehold"], message: "MCP tools get their household from the caller." },
          ],
          patterns: [
            ...dataImports.patterns,
            {
              regex: "(^@/auth($|/)|^next-auth|/auth$|/actions$)",
              message: "MCP tools act for the connection's owner, not the browser's session.",
            },
          ],
        },
      ],
    },
  },
  // Everything in src/data runs on the server only: each file imports
  // "server-only", so the build fails if browser code pulls one in. Tests and
  // test helpers (test-*.ts) are exempt.
  {
    files: ["src/data/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}", "src/data/test-*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Program:not(:has(ImportDeclaration[source.value='server-only']))",
          message: 'Files in src/data must import "server-only".',
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "node_modules/**",
    // Agent worktrees (other branches checked out under .claude/worktrees).
    ".claude/**",
    "next-env.d.ts",
    // Built design files (generated from designs/src by npm run designs).
    "designs/**",
    // Generated from schema/recipe.schema.json by npm run schema:types.
    "src/types/recipe.ts",
  ]),
]);
