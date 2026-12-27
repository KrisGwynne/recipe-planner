import { describe, expect, it } from "vitest";
import { canReturnTo, describeRedirect, isAllowedRedirect, readClient, registerClient } from "./client";

const CLAUDE = "https://claude.ai/api/mcp/auth_callback";

describe("isAllowedRedirect", () => {
  it.each([
    CLAUDE, "https://claude.com/api/mcp/auth_callback",
    "https://chatgpt.com/connector_platform_oauth_redirect", "https://chatgpt.com/connector/oauth/abc",
    "http://localhost:51234/callback", "http://127.0.0.1/callback", "http://[::1]:9/x",
  ])("allows %s", (uri) => expect(isAllowedRedirect(uri)).toBe(true));

  it.each([
    "https://evil.example/api/mcp/auth_callback", "https://claude.ai.evil.example/api/mcp/auth_callback",
    "https://evil.example@claude.ai/api/mcp/auth_callback", "https://claude.ai/public/artifacts/x", "https://claude.ai:8443/api/mcp/auth_callback",
    "http://claude.ai/api/mcp/auth_callback", `${CLAUDE}#x`, "https://claude.ai/api/mcp/auth_callback/../../../x",
    "https://chatgpt.com/share/x", "http://localhost.evil.example/", "https://localhost/", "javascript:alert(1)", "myapp://callback", "", "nonsense",
  ])("refuses %s", (uri) => expect(isAllowedRedirect(uri)).toBe(false));
});

describe("registering", () => {
  it("gives an id that says who it is, different for each install", () => {
    const [one, two] = [1, 2].map(() => registerClient({ client_name: "Claude", redirect_uris: [CLAUDE] })!);
    expect(readClient(one.clientId)).toEqual({ name: "Claude", redirectUris: [CLAUDE] });
    expect(one.clientId).not.toBe(two.clientId);
  });

  it.each([null, {}, { redirect_uris: [] }, { redirect_uris: ["https://evil.example/"] }, { redirect_uris: [CLAUDE, "https://evil.example/"] }])(
    "refuses %j",
    (input) => expect(registerClient(input)).toBeNull()
  );

  it("tidies a name made to mislead, and copes without one", () => {
    const named = (client_name: unknown) => registerClient({ client_name, redirect_uris: [CLAUDE] })!.name;
    expect(named("Cla\u202Eude\n")).toBe("Claude");
    expect(named("x".repeat(500))).toHaveLength(60);
    expect(named(undefined)).toBe("An AI app");
  });

  it("checks a client id someone wrote themselves as strictly as registering", () => {
    const forged = (value: unknown) => `rpapp_${Buffer.from(JSON.stringify(value)).toString("base64url")}`;
    expect(readClient(forged({ n: "Claude", r: ["https://evil.example/"] }))).toBeNull();
    expect(readClient("rpapp_nonsense")).toBeNull();
    expect(readClient("")).toBeNull();
  });

  it("lets an app on this device use another port, and nothing else", () => {
    const local = { name: "Claude Code", redirectUris: ["http://localhost:1111/callback"] };
    expect(canReturnTo(local, "http://localhost:2222/callback")).toBe(true);
    expect(canReturnTo(local, "http://localhost:2222/other")).toBe(false);
    expect(canReturnTo(local, CLAUDE)).toBe(false);
    expect(canReturnTo({ name: "Claude", redirectUris: [CLAUDE] }, `${CLAUDE}?x=1`)).toBe(false);
  });

  it("says where it goes in words", () => {
    expect(describeRedirect(CLAUDE)).toBe("claude.ai");
    expect(describeRedirect("http://127.0.0.1:1/")).toBe("an app on this device");
  });
});
