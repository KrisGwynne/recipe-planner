import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendPhoto } from "./send";

const put = vi.hoisted(() => vi.fn());
vi.mock("@vercel/blob/client", () => ({ put }));

type Options = { abortSignal: AbortSignal; onUploadProgress: (event: { loaded: number }) => void };
const files = { full: new Blob(["x".repeat(90)]), small: new Blob(["x".repeat(10)]) };
const to = { full: { pathname: "a.webp", token: "t1" }, small: { pathname: "a-small.webp", token: "t2" } };
const progress = vi.fn();
const send = (signal = new AbortController().signal) => sendPhoto("webp", files, to, { signal, onProgress: progress });

/** Never finishes, until it's stopped. */
const hang = (_path: string, _file: Blob, { abortSignal }: Options) =>
  new Promise((_resolve, reject) => abortSignal.addEventListener("abort", () => reject(new Error("stopped"))));

beforeEach(() => {
  vi.useFakeTimers();
  put.mockReset();
  progress.mockReset();
});
afterEach(() => void vi.useRealTimers());

it("sends both files privately, each with its own token, and adds up how far they've got", async () => {
  put.mockImplementation(async (_path, file: Blob, { onUploadProgress }: Options) => onUploadProgress({ loaded: file.size }));
  await send();
  expect(put.mock.calls.map(([path, , { token, access, contentType }]) => [path, token, access, contentType])).toEqual([
    ["a.webp", "t1", "private", "image/webp"],
    ["a-small.webp", "t2", "private", "image/webp"],
  ]);
  expect(progress.mock.calls.flat()).toEqual([90, 100]);
});

it("ignores progress that turns up after it has finished", async () => {
  let late: Options["onUploadProgress"] = () => {};
  put.mockImplementation(async (_path, _file, { onUploadProgress }: Options) => void (late = onUploadProgress));
  await send();
  late({ loaded: 5 });
  expect(progress).not.toHaveBeenCalled();
});

it("needs the full photo, but not the small one", async () => {
  put.mockImplementation(async (path: string) => { if (path === "a-small.webp") throw new Error("lost"); });
  await expect(send()).resolves.toBeUndefined();
  put.mockImplementation(async (path: string) => { if (path === "a.webp") throw new Error("lost"); });
  await expect(send()).rejects.toThrow("lost");
});

it("gives up after 20 seconds with no progress, not 20 seconds in all", async () => {
  let going: Options["onUploadProgress"] = () => {};
  put.mockImplementation((path: string, file: Blob, options: Options) => {
    if (path === "a.webp") going = options.onUploadProgress;
    return hang(path, file, options);
  });
  const settled = vi.fn();
  const sending = send().catch(settled);
  await vi.advanceTimersByTimeAsync(19_000);
  going({ loaded: 10 });
  await vi.advanceTimersByTimeAsync(19_000);
  expect(settled).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  await sending;
  expect(settled).toHaveBeenCalled();
});

it("stops when it's told to", async () => {
  put.mockImplementation(hang);
  const controller = new AbortController();
  const sending = send(controller.signal);
  controller.abort();
  await expect(sending).rejects.toThrow("stopped");
});
