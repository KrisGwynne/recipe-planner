# recipe-planner

Plan recipes and meals. Registry entry: `../registry.yaml` (`recipe-planner`).

Shared conventions (secrets, git, devices) are in `~/Projects/AGENTS.md`.

## Docs

- `docs/handover.md`: the product spec. `docs/decisions.md`: decisions made since; these win where they differ.
- `schema/recipe.schema.json`: the recipe contract, the single source of truth for recipe data. `examples/` holds valid recipes used as seed data and in tests.
- `claude-project/`: the Claude.ai project that turns recipe photos into JSON files (instructions to paste, setup steps). Update it when the schema changes. AI apps that add recipes themselves get the "The file" section of its instructions too (`get_recipe_format`).
- Jira: project PP, component `Recipe Planner` (set it on every ticket). Epics PP-132 to PP-139.

## Workflow

- **Design before code.** Any ticket that changes what a user sees needs an approved design in `designs/` before implementation. Approved means the design ends with a "Decisions" section and has an entry in `docs/decisions.md`. If there isn't one, stop and make one first: don't write UI code against an unapproved or missing design.
- **Skills.** `/pick-up-task PP-NN` runs a ticket end to end (Jira, design check, plan and questions, code, tests, PR, CI, Jira). `/design-screen PP-NN` makes a design and takes it through review to approval. Both are in `.claude/skills/`.
- **Design reviews.** Designs are written in `designs/src/*.html` with Tailwind, built with `pnpm designs`, and checked with `scripts/screenshot.mjs`. Kris then reviews the built file by opening it in a browser (give him the `\\wsl.localhost\Ubuntu\...` path from `wslpath -w`; files can't be shown inline in chat). Each design ends with "Questions for review"; on approval, replace them with a "Decisions" section, add the decisions to `docs/decisions.md`, comment on the Jira ticket and move it to Done.
- **Decisions** go in `docs/decisions.md` (dated). Scope changes also go as comments on the affected Jira tickets.
- **Jira:** every ticket has the `Recipe Planner` component. Move a ticket to In Progress when starting. Comment with what was done when the PR is up, and move it to Done once the PR is merged (design tickets: on approval).
- **Git:** GitHub repo `KrisGwynne/recipe-planner`. One branch per ticket (`feat/PP-NN-...`, `design/PP-NN-...`), stacked on the previous one while earlier PRs are unmerged, and one PR per branch based on the branch below it. CI (`.github/workflows/ci.yml`) runs lint, type check, tests and build on every PR. Vercel is connected (PR previews). Neon: production uses the main branch; each preview deployment gets its own branch (`preview/<git branch>`, copied from production) through the Vercel–Neon integration, and `.github/workflows/neon-cleanup.yml` deletes it when the PR is merged or closed (needs the `NEON_API_KEY` secret and `NEON_PROJECT_ID` variable in the GitHub repo).

## Commands

Node 24 (`.nvmrc`; CI's version is set in `.github/workflows/ci.yml`). Package manager: **pnpm**, version pinned by `packageManager` in `package.json` (CI uses the same). Don't use npm or commit a `package-lock.json`. pnpm settings are in `pnpm-workspace.yaml`.

- `pnpm install`
- `pnpm dev`: start the app at http://localhost:3000
- `pnpm build`: production build (`pnpm start` to serve it)
- `pnpm lint`: ESLint 10 (Next.js core web vitals and TypeScript rules)
- `pnpm typecheck`: type check with TypeScript 7 (`tsc`)
- `pnpm test:run`: run tests once (`pnpm test` to watch). `*.test.ts` runs in Node, `*.test.tsx` (components) in jsdom with Testing Library.
- `pnpm designs`: build `designs/src/*.html` into self-contained `designs/*.html` (Tailwind compiled and inlined). Edit the sources, never the built files. Tokens live in `designs/theme.css`, shared with the app.
- `node scripts/screenshot.mjs <html> <out-prefix> [width] [dark]`: screenshot a design to check it (first run `pnpm exec playwright install --only-shell chromium`).
- `pnpm db:generate`: after changing `src/db/schema/`, write a migration to `drizzle/` (Drizzle Kit). Commit it; never edit applied migrations.
- `pnpm db:migrate`: apply the migrations to `DATABASE_URL` (locally, whatever `.env.local` points at). Every Vercel deploy runs it before building (`vercel.json`): a preview migrates its own Neon branch, production migrates production when the PR is merged. Nothing to run by hand for a PR. Production migrations must still be additive while old code can be running (see `docs/decisions.md`). Tests apply the migrations to an in-memory PGlite (`src/db/test-db.ts`).
- `pnpm schema:types`: regenerate `src/types/recipe.ts` from the schema after changing it. Never edit that file by hand; a test fails if it's out of date.

**TypeScript 7, with the 6.0 API for typescript-eslint.** `typescript` is TypeScript 7 (`tsc`, and `next build`'s type check). typescript-eslint needs the TypeScript API, which 7.0 doesn't have, so `.pnpmfile.cjs` gives it `@typescript/typescript6` instead. Delete that file once typescript-eslint supports 7.x.

**Dependency install scripts** are blocked unless listed under `allowBuilds` in `pnpm-workspace.yaml`; pnpm stops with `ERR_PNPM_IGNORED_BUILDS` when a new one appears. Check whether the package needs it (most ship prebuilt binaries) and add it as `true` or `false`.

**Brand-new releases** aren't installed: pnpm waits a minimum release age before using a version. Don't add `minimumReleaseAgeExclude` entries to get round it; use the previous version.

The app lives in `src/app` (Next.js 16 App Router). Auth (Auth.js v5, Google only, database sessions) is in `src/auth`; `src/proxy.ts` sends signed-out visitors to `/sign-in` (a cookie check only) and the `(app)` layout checks the session. Security headers are in `src/security/headers.ts`: the Content-Security-Policy, with a fresh nonce per request, is set by `src/proxy.ts`, and the fixed headers by `next.config.ts`. Scripts only run with the nonce, so every page renders per request (the root layout calls `connection()`); don't add inline `<script>`s or third-party scripts, images, fonts or API calls without updating the policy. Inline styles are allowed. The database schema is in `src/db/schema`; household data is only queried through `src/data` (see Data access). `src/app/globals.css` imports the design tokens from `designs/theme.css`.

## Data access

All household data goes through the data-access layer in `src/data` (PP-155). It is how one household is kept out of another's data (handover section 4, "Data isolation").

- Pages, layouts and server actions import from `@/data` only. ESLint fails any import of `@/db`, `@/db/schema` or `drizzle-orm` outside `src/data`, `src/db` and `src/auth` (tests excepted).
- Get the signed-in user's household with `requireHousehold()`, which returns `{ user, household, ctx }`. Every household-scoped function takes that `ctx` (a `HouseholdContext`) and filters on `ctx.householdId`. Never take a household id from the client. Ids the client sends (a recipe or plan id) are looked up within `ctx.householdId`, so another household's id finds nothing.
- Owner-only actions call `requireOwner(ctx)`.
- The one exception to `ctx`: invite links (`src/data/invites.ts`). Someone opening a link isn't in the household yet, so `getInvite` and `acceptInvite` take the link's token, and `getInvite` returns only what the invite page may show.
- The other way to a `ctx` is an AI app's key (see Connect your AI).
- Every file in `src/data` (except tests and `test-*.ts` helpers) starts with `import "server-only"`, so the build fails if browser code imports it. ESLint checks this.
- **Every new household table** (recipes, recipe data, meal plans, invites...) gets its functions in `src/data/<area>.ts`, and **isolation tests** using `twoHouseholds()` from `src/data/test-fixtures.ts`: acting as household A, try to read, change and delete B's rows by id, and check that nothing is returned or changed.

## Recipe photos

Private files in Vercel Blob (PP-371; decisions 2026-12-28). `src/data/recipe-photos.ts` decides who may do what, `src/photos/store.ts` is the only file that talks to the store (ESLint checks), and `src/photos/photo.ts` has the rules both sides share.

- Files are named by the server from database ids. Never save, fetch or delete a file by an address or name the client sends.
- Anything that deletes a recipe or household must delete its files too: use the functions in `src/data`, which do. Anything that could leave a file behind notes its folder with `noteTidy` or `tidyLater` (`src/data/photo-tidy.ts`), and a daily Vercel cron job (`/api/tidy-photos`) deletes what nothing uses.
- Every photo is redrawn before it's kept (`redraw.ts` in the browser, `process.ts` on the server), which removes the camera's location. Never keep an original.
- Without `BLOB_READ_WRITE_TOKEN`, `photosAvailable()` is false and no screen mentions photos.
- Fetching anything from an address someone gives us goes through `src/photos/fetch-picture.ts`, which refuses private addresses.
- Tests use the pretend store in `src/photos/test-blob.ts`.

## Connect your AI (MCP)

The MCP server (PP-361) is in `src/mcp`, served at `/api/mcp`. It acts for whoever the key or token belongs to (`callerForAccessKey` and `callerForAppToken` in `src/data`, which give a `ctx`), never the browser's session; ESLint stops `src/mcp` importing auth, actions, `requireHousehold` or the database.

- **Every tool is made with `defineTool`** (`src/mcp/define-tool.ts`) and listed in `src/mcp/tools/index.ts`. It checks the scope and input, checks the answer against a strict schema, strips invisible characters and hides unexpected errors. Throw `ToolError` for anything the AI should be told.
- Never put notes, plans, freezer, members, emails or photos in an answer: the connect page and privacy policy promise that. Nothing may delete.
- Never log recipe text: use `errorKind(error)`, not the error or its message.
- Signing in from an AI app is in `src/mcp/oauth` (what apps call, and checking what they ask for) and `src/data/connected-apps.ts` (codes and tokens). The addresses AI apps call without a session are listed exactly in `src/mcp/paths.ts`.
- Tests: `src/mcp/test-client.ts` calls the real route. Every tool needs a test that another household's recipe can't be reached.

## Secrets

Real values go in the gitignored `.env`. List every variable name, with a blank value, in `.env.example`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
