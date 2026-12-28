import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { MAX_PHOTO_BYTES } from "./photo";
import { PictureError } from "./process";
import { isPublicAddress } from "./public-address";

// Fetches a picture from a web address an AI app gave us (PP-375). The app may
// have got the address from a web page or a recipe someone else wrote, so it's
// treated as hostile: https on its usual port only, to a public address, and
// the address that's checked is the one that's connected to (a name can't
// give a good answer to the check and another to the connection). Each
// redirect is checked again. Nothing about the person or their recipe is sent.

const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 15_000;

const BAD_ADDRESS = "That isn't a web address a picture can be fetched from. It needs to be a public one starting with https://.";
const NO_ANSWER = "Couldn't get a picture from that address.";
const TOO_BIG = "That picture is over 10 MB.";

/** The address if it may be fetched. Numeric addresses aren't: real pictures are on named sites. */
export function pictureUrl(address: string, base?: URL): URL {
  const url = URL.parse(address, base);
  const host = url?.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "") ?? "";
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password || isIP(host) || !host.includes(".")) {
    throw new PictureError(BAD_ADDRESS);
  }
  url.hash = "";
  return url;
}

/** Looks a name up for the connection itself, and refuses it if any of its addresses isn't public. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) return callback(error, "", 0);
    if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) {
      return callback(Object.assign(new Error("Not a public address"), { code: "ENOTPUBLIC" }), "", 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

const open = (url: URL, signal: AbortSignal) =>
  new Promise<IncomingMessage>((resolve, reject) => {
    request(
      url,
      {
        lookup: publicLookup,
        signal,
        // A new connection each time: a kept one would skip the lookup.
        agent: false,
        headers: { accept: "image/webp,image/png,image/jpeg", "accept-encoding": "identity", "user-agent": "Mozilla/5.0 (compatible; RecipePlanner)" },
      },
      resolve,
    )
      .on("error", reject)
      .end();
  });

async function read(response: IncomingMessage): Promise<Buffer> {
  if (Number(response.headers["content-length"]) > MAX_PHOTO_BYTES) throw new PictureError(TOO_BIG);
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of response as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_PHOTO_BYTES) throw new PictureError(TOO_BIG);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** The file at the address. It may be anything: processPicture decides whether it's a photo. */
export async function fetchPicture(address: string, connect = open): Promise<Buffer> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = pictureUrl(address);
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const response = await connect(url, signal);
      try {
        const status = response.statusCode ?? 0;
        if (status === 200) return await read(response);
        const { location } = response.headers;
        if (status < 300 || status >= 400 || !location) throw new PictureError(NO_ANSWER);
        url = pictureUrl(location, url);
      } finally {
        response.destroy();
      }
    }
  } catch (error) {
    // Why a connection failed isn't said: it would tell the app what our server can reach.
    if (error instanceof PictureError) throw error;
  }
  throw new PictureError(NO_ANSWER);
}
