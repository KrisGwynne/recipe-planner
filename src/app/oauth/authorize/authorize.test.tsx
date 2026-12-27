import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerClient } from "@/mcp/oauth/client";

// Letting an AI app in (PP-367, designs/src/connect-ai.html E and F).

const mocks = vi.hoisted(() => ({ signedIn: true, approveAppAction: vi.fn() }));
vi.mock("@/auth", () => ({ auth: async () => (mocks.signedIn ? { user: { id: "kris" } } : null) }));
vi.mock("@/data", () => ({ requireHousehold: async () => ({ user: { email: "kris@example.com" }, household: { name: "The Gwynnes" } }) }));
vi.mock("./actions", () => ({ approveAppAction: mocks.approveAppAction }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "recipes.example" }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));

const { default: AuthorizePage } = await import("./page");

const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const { clientId } = registerClient({ client_name: "Claude", redirect_uris: [CLAUDE] })!;
const params = { client_id: clientId, redirect_uri: CLAUDE, response_type: "code", code_challenge: "c".repeat(43), code_challenge_method: "S256", state: "s" };
const open = (over: Record<string, string | string[] | undefined> = {}) => AuthorizePage({ searchParams: Promise.resolve({ ...params, ...over }) });
const allow = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Allow" })));

const assign = vi.fn();
beforeEach(() => {
  mocks.signedIn = true;
  vi.stubGlobal("location", { ...window.location, assign });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("the approval page", () => {
  it("says which app, household and account, and where it goes next", async () => {
    render(await open());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Let Claude into The Gwynnes?");
    expect(screen.getByText("kris@example.com")).toBeInTheDocument();
    expect(screen.getByText("claude.ai")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", expect.stringMatching(/^https:\/\/claude\.ai\/.*error=access_denied&state=s/));
  });

  it("lets it add recipes unless that's switched off, then goes back to the app", async () => {
    mocks.approveAppAction.mockResolvedValue({ returnUrl: `${CLAUDE}?code=x` });
    render(await open());
    expect(screen.getByRole("switch")).toBeChecked();
    fireEvent.click(screen.getByRole("switch"));
    await allow();
    expect(mocks.approveAppAction).toHaveBeenCalledWith({ params, canWrite: false });
    expect(assign).toHaveBeenCalledWith(`${CLAUDE}?code=x`);
  });

  it("has no switch when the app only asked to read", async () => {
    render(await open({ scope: "read" }));
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByText("Delete anything")).toBeInTheDocument();
    expect(screen.getByText(/goes to the company behind the app/)).toBeInTheDocument();
  });

  it("says when it didn't work, and lets them try again", async () => {
    mocks.approveAppAction.mockResolvedValue({ error: "Couldn't connect it." });
    render(await open());
    await allow();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't connect it.");
    expect(screen.getByRole("button", { name: "Allow" })).toBeEnabled();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("a request that isn't right", () => {
  it.each([
    ["an address we don't know", { redirect_uri: "https://evil.example/" }],
    ["two addresses", { redirect_uri: [CLAUDE, "https://evil.example/"] }],
    ["no app", { client_id: undefined }],
  ])("never sends anyone anywhere with %s", async (_what, over) => {
    render(await open(over));
    expect(screen.getByRole("heading", { name: "This app can't sign in here" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });

  it("goes back to the app to be told, when it's one we know", async () => {
    await expect(open({ code_challenge: undefined })).rejects.toThrow(/REDIRECT https:\/\/claude\.ai\/api\/mcp\/auth_callback\?error=invalid_request.*state=s/);
  });

  it("comes back here after signing in", async () => {
    mocks.signedIn = false;
    await expect(open()).rejects.toThrow(/REDIRECT \/sign-in\?callbackUrl=%2Foauth%2Fauthorize%3Fclient_id/);
  });
});
