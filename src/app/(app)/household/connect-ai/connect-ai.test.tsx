import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";

// The Connect your AI page (PP-363, designs/src/connect-ai.html B to D, G to I).

const mocks = vi.hoisted(() => ({ listConnections: vi.fn(), createKeyAction: vi.fn(), removeConnectionAction: vi.fn() }));
vi.mock("@/data", () => ({
  requireHousehold: async () => ({ ctx: {} }),
  listConnections: mocks.listConnections,
  MAX_ACCESS_KEYS: 5,
  KEY_NAME_MAX: 40,
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "recipes.example" }) }));
vi.mock("./actions", () => ({ createKeyAction: mocks.createKeyAction, removeConnectionAction: mocks.removeConnectionAction }));

const { default: ConnectAiPage } = await import("./page");

const NOW = new Date("2026-12-27T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
const app = { id: "app", kind: "app", name: "Claude", canWrite: true, createdAt: daysAgo(3), lastUsedAt: daysAgo(0) };
const key = { id: "key", kind: "key", name: "Script", canWrite: false, createdAt: daysAgo(4), lastUsedAt: null, keyHint: "x7Qa", expiresAt: new Date("2027-12-27T12:00:00Z") };
const old = { ...key, id: "old", name: "Old laptop", canWrite: true, lastUsedAt: daysAgo(21), expiresAt: daysAgo(1) };

const writeText = vi.fn();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  writeText.mockResolvedValue(undefined);
  mocks.listConnections.mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const show = async () => render(<ToastProvider>{await ConnectAiPage()}</ToastProvider>);
const click = (name: string | RegExp) => act(async () => fireEvent.click(screen.getByRole("button", { name })));

describe("with nothing connected", () => {
  it("says how to connect, with this site's address to copy", async () => {
    await show();
    expect(screen.queryByRole("heading", { name: "Connected" })).not.toBeInTheDocument();
    expect(screen.getByText("https://recipes.example/api/mcp")).toBeInTheDocument();
    await click("Copy address");
    expect(writeText).toHaveBeenCalledWith("https://recipes.example/api/mcp");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("says so when copying fails", async () => {
    writeText.mockRejectedValue(new Error());
    await show();
    await click("Copy address");
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't copy");
  });
});

describe("with connections", () => {
  beforeEach(() => mocks.listConnections.mockResolvedValue([app, key, old]));

  it("lists each with what it can do and when it was used", async () => {
    await show();
    const [first, second, third] = within(screen.getByRole("region", { name: "Connected" })).getAllByRole("listitem");
    expect(first).toHaveTextContent("ClaudeReads and adds recipesLast used today");
    expect(second).toHaveTextContent("ScriptReads recipes · key ending x7QaNot used yet · stops working 27 Dec 2027");
    expect(third).toHaveTextContent("Old laptopExpiredReads and adds recipes · key ending x7QaLast used 3 weeks ago");
  });

  it("asks before removing one", async () => {
    mocks.removeConnectionAction.mockResolvedValue(true);
    await show();
    await click("Remove Claude");
    expect(screen.getByRole("dialog", { name: "Remove Claude?" })).toHaveTextContent("connect it again");
    expect(mocks.removeConnectionAction).not.toHaveBeenCalled();
    await click("Remove");
    expect(mocks.removeConnectionAction).toHaveBeenCalledWith("app");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Removed");
  });

  it("says when removing didn't work", async () => {
    mocks.removeConnectionAction.mockRejectedValue(new Error("offline"));
    await show();
    await click("Remove Script");
    expect(screen.getByRole("dialog")).toHaveTextContent("you'd need a new key");
    await click("Remove");
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't remove it");
  });
});

describe("creating a key", () => {
  it("needs a name, can add recipes unless switched off, and shows the key once", async () => {
    mocks.createKeyAction.mockResolvedValue({ key: "rp_secret" });
    await show();
    await click("Create a key");
    expect(screen.getByRole("button", { name: "Create key" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Let it add and update recipes" })).toBeChecked();
    fireEvent.change(screen.getByRole("textbox", { name: "What's it for?" }), { target: { value: "Script" } });
    fireEvent.click(screen.getByRole("switch"));
    await click("Create key");
    expect(mocks.createKeyAction).toHaveBeenCalledWith({ name: "Script", canWrite: false });
    expect(screen.getByRole("dialog", { name: "Copy your key now" })).toHaveTextContent("rp_secret");
    await click("Copy key");
    expect(writeText).toHaveBeenCalledWith("rp_secret");
    await click("Done");
    await click("Create a key");
    expect(screen.queryByText("rp_secret")).not.toBeInTheDocument();
  });

  it("can't be closed by accident while the key is being made or shown", async () => {
    let made!: (result: { key: string }) => void;
    mocks.createKeyAction.mockReturnValue(new Promise((resolve) => (made = resolve)));
    await show();
    await click("Create a key");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Script" } });
    await click("Create key");
    const stays = () => {
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    };
    stays();
    await act(async () => made({ key: "rp_secret" }));
    expect(screen.getByRole("dialog", { name: "Copy your key now" })).toHaveFocus();
    stays();
    await click("Done");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows why it couldn't", async () => {
    mocks.createKeyAction.mockResolvedValue({ error: "Not today" });
    await show();
    await click("Create a key");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Script" } });
    await click("Create key");
    expect(screen.getByRole("alert")).toHaveTextContent("Not today");
  });

  it("is off at five keys", async () => {
    mocks.listConnections.mockResolvedValue([app, ...[1, 2, 3, 4, 5].map((id) => ({ ...key, id: String(id) }))]);
    await show();
    expect(screen.getByRole("button", { name: "Create a key" })).toBeDisabled();
    expect(screen.getByText(/You have 5 keys/)).toBeInTheDocument();
  });
});
