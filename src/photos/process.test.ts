import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { processPicture } from "./process";
import { fitWithin, photoProblem } from "./photo";

const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "tomato" } });

describe("processPicture", () => {
  it.each(["jpeg", "png", "webp"] as const)("redraws a %s in two sizes, as WebP", async (format) => {
    const { full, small } = await processPicture(await picture(3000, 2000).toFormat(format).toBuffer());
    expect(await sharp(full).metadata()).toMatchObject({ format: "webp", width: 1600, height: 1067 });
    expect(await sharp(small).metadata()).toMatchObject({ format: "webp", width: 640, height: 427 });
  });

  it("doesn't enlarge a small one", async () => {
    const { full, small } = await processPicture(await picture(500, 400).jpeg().toBuffer());
    for (const file of [full, small]) expect(await sharp(file).metadata()).toMatchObject({ width: 500, height: 400 });
  });

  it("turns it the right way up and removes everything the camera stored", async () => {
    const file = await picture(800, 600)
      .withExif({ IFD0: { Make: "Phone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(file).metadata()).exif).toBeDefined();
    const { full, small } = await processPicture(file);
    for (const drawn of [full, small]) {
      const metadata = await sharp(drawn).metadata();
      expect(metadata).toMatchObject({ width: expect.any(Number) });
      expect(metadata.height!).toBeGreaterThan(metadata.width!);
      expect([metadata.exif, metadata.xmp, metadata.iptc, metadata.orientation]).toEqual([undefined, undefined, undefined, undefined]);
    }
  });

  it.each([
    ["a web page", Buffer.from("<html>")],
    ["an SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"/>')],
    ["a GIF", Buffer.from("GIF89a")],
    ["nothing", Buffer.alloc(0)],
    ["a damaged photo", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50)])],
  ])("refuses %s", async (_what, file) => {
    await expect(processPicture(file)).rejects.toThrow("isn't a JPEG, PNG or WebP photo");
  });

  it("refuses an icon, and a small file holding a huge picture", async () => {
    await expect(processPicture(await picture(199, 900).png().toBuffer())).rejects.toThrow("too small");
    await expect(processPicture(await picture(9000, 9000).png().toBuffer())).rejects.toThrow("isn't a JPEG");
  });
});

it("says why a file can't be a photo", () => {
  expect(photoProblem({ type: "image/jpeg", size: 10 * 1024 * 1024 })).toBeNull();
  expect(photoProblem({ type: "image/heic", size: 1 })).toBe("Choose a JPEG, PNG or WebP photo.");
  expect(photoProblem({ type: "image/png", size: 10 * 1024 * 1024 + 1 })).toBe("Choose a photo of 10 MB or less.");
});

it("fits a photo's longest side, never enlarging it", () => {
  expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
  expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  expect(fitWithin(300, 200, 1600)).toEqual({ width: 300, height: 200 });
  expect(fitWithin(10000, 2, 640)).toEqual({ width: 640, height: 1 });
});
