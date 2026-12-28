import type { LookupAddress } from "node:dns";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPicture, pictureUrl, publicLookup } from "./fetch-picture";
import { MAX_PHOTO_BYTES } from "./photo";
import { isPublicAddress } from "./public-address";

const dns = vi.hoisted(() => ({ answer: [] as LookupAddress[] }));
vi.mock("node:dns", () => ({
  lookup: (_name: string, _options: object, done: (error: null, addresses: LookupAddress[]) => void) => done(null, dns.answer),
}));

describe("isPublicAddress", () => {
  it.each(["8.8.8.8", "151.101.0.81", "172.15.255.255", "172.32.0.1", "2606:4700::6810:85e5", "2a00:1450:4009::200e"])("%s is", (address) =>
    expect(isPublicAddress(address)).toBe(true),
  );
  it.each([
    "127.0.0.1", "10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "192.0.0.1",
    "198.18.0.1", "224.0.0.1", "255.255.255.255", "::", "::1", "fe80::1", "fc00::1", "fd00:ec2::254", "ff02::1", "::ffff:127.0.0.1",
    "::ffff:8.8.8.8", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2001::1", "2001:db8::1", "example.com", "",
  ])("%s isn't", (address) => expect(isPublicAddress(address)).toBe(false));
});

describe("pictureUrl", () => {
  it("allows an ordinary https address", () => {
    expect(pictureUrl("https://images.example.com/pasta.jpg?w=1200#top").href).toBe("https://images.example.com/pasta.jpg?w=1200");
  });
  it.each([
    "http://example.com/a.jpg", "https://example.com:8443/a.jpg", "https://user:pass@example.com/a.jpg", "https://127.0.0.1/a.jpg",
    "https://2130706433/a.jpg", "https://0x7f.1/a.jpg", "https://[::1]/a.jpg", "https://localhost/a.jpg", "https://localhost./a.jpg",
    "file:///etc/passwd", "data:image/png;base64,AAAA", "/a.jpg", "nonsense", "",
  ])("refuses %s", (address) => expect(() => pictureUrl(address)).toThrow("It needs to be a public one"));
});

describe("publicLookup", () => {
  const look = (all: boolean) =>
    new Promise((resolve) => publicLookup("example.com", { all }, (error, address, family) => resolve(error ? error.message : [address, family])));
  const good = { address: "8.8.8.8", family: 4 };

  it("gives the address that was checked, in either form", async () => {
    dns.answer = [good];
    expect(await look(false)).toEqual(["8.8.8.8", 4]);
    expect(await look(true)).toEqual([[good], undefined]);
  });
  it("refuses a name if any of its addresses is private, or it has none", async () => {
    dns.answer = [good, { address: "169.254.169.254", family: 4 }];
    expect(await look(true)).toBe("Not a public address");
    expect(await look(false)).toBe("Not a public address");
    dns.answer = [];
    expect(await look(true)).toBe("Not a public address");
  });
});

describe("fetchPicture", () => {
  const asked: string[] = [];
  beforeEach(() => void (asked.length = 0));
  type Answer = { status?: number; headers?: Record<string, string>; body?: Iterable<Buffer> };
  const site = (pages: Record<string, Answer>) => async (url: URL) => {
    asked.push(url.href);
    const { status = 200, headers = {}, body = [] } = pages[url.href];
    return Object.assign(Readable.from(body), { statusCode: status, headers }) as unknown as IncomingMessage;
  };

  it("gives the file, following redirects", async () => {
    const file = await fetchPicture(
      "https://example.com/a.jpg",
      site({
        "https://example.com/a.jpg": { status: 302, headers: { location: "/b.jpg" } },
        "https://example.com/b.jpg": { status: 301, headers: { location: "https://cdn.example.com/b.jpg" } },
        "https://cdn.example.com/b.jpg": { body: [Buffer.from("one"), Buffer.from("two")] },
      }),
    );
    expect(file.toString()).toBe("onetwo");
  });

  it("checks where each redirect goes", async () => {
    for (const location of ["http://example.com/b.jpg", "https://169.254.169.254/latest", "https://localhost/"]) {
      asked.length = 0;
      const answer = fetchPicture("https://example.com/a.jpg", site({ "https://example.com/a.jpg": { status: 302, headers: { location } } }));
      await expect(answer).rejects.toThrow("It needs to be a public one");
      expect(asked).toEqual(["https://example.com/a.jpg"]);
    }
  });

  it("gives up on endless redirects, errors and failed connections, without saying why", async () => {
    const loop = site({ "https://example.com/a.jpg": { status: 302, headers: { location: "https://example.com/a.jpg" } } });
    await expect(fetchPicture("https://example.com/a.jpg", loop)).rejects.toThrow("Couldn't get a picture from that address.");
    expect(asked).toHaveLength(5);
    await expect(fetchPicture("https://example.com/a.jpg", site({ "https://example.com/a.jpg": { status: 404 } }))).rejects.toThrow("Couldn't get");
    const refused = async () => Promise.reject(new Error("ECONNREFUSED 10.0.0.1"));
    await expect(fetchPicture("https://example.com/a.jpg", refused)).rejects.toThrow(/^Couldn't get a picture from that address\.$/);
  });

  it("stops at 10 MB, whether or not the site says how big it is", async () => {
    const says = site({ "https://example.com/a.jpg": { headers: { "content-length": String(MAX_PHOTO_BYTES + 1) } } });
    await expect(fetchPicture("https://example.com/a.jpg", says)).rejects.toThrow("over 10 MB");
    let sent = 0;
    function* endless() {
      for (; sent < 100; sent++) yield Buffer.alloc(1024 * 1024);
    }
    await expect(fetchPicture("https://example.com/a.jpg", site({ "https://example.com/a.jpg": { body: endless() } }))).rejects.toThrow("over 10 MB");
    expect(sent).toBeLessThan(40);
  });
});
