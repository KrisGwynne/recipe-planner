import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ openRecipePhoto: vi.fn(), ctx: { householdId: "h1" } }));
vi.mock("@/data", () => ({ requireHousehold: async () => ({ ctx: mocks.ctx }), openRecipePhoto: mocks.openRecipePhoto }));
const { GET } = await import("./route");

const get = (query: string) => GET(new Request(`https://recipes.example/api/recipes/r1/photo${query}`), { params: Promise.resolve({ id: "r1" }) });

beforeEach(() => mocks.openRecipePhoto.mockReset().mockImplementation(async () => ({ version: "v1", format: "jpg", stream: new Blob(["photo"]).stream() })));

it("sends the household's photo as a picture and nothing else", async () => {
  const response = await get("?v=v1&size=small");
  expect(mocks.openRecipePhoto).toHaveBeenCalledWith(mocks.ctx, "r1", "small");
  expect(await response.text()).toBe("photo");
  expect(Object.fromEntries(response.headers)).toEqual({
    "content-type": "image/jpeg",
    "cache-control": "private, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "same-origin",
  });
});

it("is only kept by the browser for good under its own version", async () => {
  for (const query of ["", "?v=old"]) expect((await get(query)).headers.get("cache-control")).toBe("private, no-cache");
  expect(mocks.openRecipePhoto).toHaveBeenLastCalledWith(mocks.ctx, "r1", "full");
});

it("gives a plain 404 for no photo and another household's alike", async () => {
  mocks.openRecipePhoto.mockResolvedValue(null);
  const response = await get("?v=v1");
  expect(response.status).toBe(404);
  expect(response.headers.get("cache-control")).toBe("no-store");
});
