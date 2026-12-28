// A pretend Vercel Blob store for tests: the calls src/photos/store.ts makes,
// on files kept in memory. Use it as:
//
//   vi.mock("@vercel/blob", async () => (await import("@/photos/test-blob")).blobModule);
//   beforeEach(() => resetBlobs());
type File = { body: Uint8Array; contentType: string; uploadedAt: Date };

export const blobs = new Map<string, File>();
/** Makes every call fail, as when the store is down. */
export const store = { down: false };
export const TEST_TOKEN = "vercel_blob_rw_teststore_secret";

export function resetBlobs() {
  blobs.clear();
  store.down = false;
  process.env.BLOB_READ_WRITE_TOKEN = TEST_TOKEN;
  process.env.VERCEL_ENV = "production";
}

/** A file as if the browser had sent it. */
export const upload = (pathname: string, { contentType = "image/webp", age = 0, body = "photo" } = {}) =>
  void blobs.set(pathname, { body: new TextEncoder().encode(body), contentType, uploadedAt: new Date(Date.now() - age) });

function checked(options?: { token?: string }) {
  if (options?.token !== TEST_TOKEN) throw new Error("wrong token");
  if (store.down) throw new Error("store is down");
}

type Options = { token?: string; prefix?: string; cursor?: string; contentType?: string; access?: string };

export const blobModule = {
  async put(pathname: string, body: Uint8Array, options: Options) {
    checked(options);
    if (options.access !== "private") throw new Error("must be private");
    if (blobs.has(pathname)) throw new Error("already exists");
    blobs.set(pathname, { body, contentType: options.contentType!, uploadedAt: new Date() });
  },
  async head(pathname: string, options: Options) {
    checked(options);
    const file = blobs.get(pathname);
    if (!file) throw new Error("not found");
    return { pathname, contentType: file.contentType, size: file.body.length };
  },
  async get(pathname: string, options: Options) {
    checked(options);
    if (options.access !== "private") throw new Error("must be private");
    const file = blobs.get(pathname);
    return file ? { statusCode: 200, stream: new Blob([file.body as Uint8Array<ArrayBuffer>]).stream(), blob: { contentType: file.contentType } } : null;
  },
  /** Two files to a page, so paging is used. */
  async list(options: Options) {
    checked(options);
    const all = [...blobs].filter(([pathname]) => pathname.startsWith(options.prefix ?? "")).sort(([a], [b]) => (a < b ? -1 : 1));
    const start = Number(options.cursor ?? 0);
    return {
      blobs: all.slice(start, start + 2).map(([pathname, { uploadedAt }]) => ({ pathname, uploadedAt })),
      hasMore: start + 2 < all.length,
      cursor: String(start + 2),
    };
  },
  async del(pathnames: string[], options: Options) {
    checked(options);
    for (const pathname of pathnames) blobs.delete(pathname);
  },
};
