/** This site's own address as the visitor reached it, e.g. "https://recipes.example". Previews have their own. */
export function originFrom(requestHeaders: Pick<Headers, "get">): string {
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  return `${requestHeaders.get("x-forwarded-proto")?.split(",")[0] ?? (local ? "http" : "https")}://${host}`;
}
