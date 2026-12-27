"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { createAppCode, requireHousehold, withinRateLimit } from "@/data";
import { originFrom } from "@/lib/request-origin";
import { readAuthorizeRequest, type AuthorizeParams } from "@/mcp/oauth/authorize";
import { scopesFor } from "@/mcp/scopes";

const input = z.object({
  params: z.record(z.string(), z.union([z.string(), z.array(z.string())]).optional()),
  canWrite: z.boolean(),
});

export type ApproveResult = { returnUrl: string } | { error: string };

/**
 * Says yes to an app that asked to connect (PP-367), and gives the address to
 * send the person back to, with the app's code. The request is checked again
 * from scratch.
 */
export async function approveAppAction(asked: { params: AuthorizeParams; canWrite: boolean }): Promise<ApproveResult> {
  const { ctx } = await requireHousehold();
  const parsed = input.safeParse(asked);
  const request = parsed.success ? readAuthorizeRequest(parsed.data.params, originFrom(await headers())) : null;
  if (!parsed.success || request?.kind !== "ok") return { error: "That didn't work. Go back to your AI app and connect again." };
  try {
    if (!(await withinRateLimit(ctx.userId, "connect-ai"))) return { error: "That's a lot of new connections in one day. Try again tomorrow." };
    const { clientId, redirectUri, codeChallenge, mayWrite, allowUrl } = request;
    const code = await createAppCode(ctx, { clientId, redirectUri, codeChallenge, scopes: scopesFor(parsed.data.canWrite && mayWrite) });
    revalidatePath("/household", "layout");
    return { returnUrl: allowUrl(code) };
  } catch {
    return { error: "Couldn't connect it. Try again." };
  }
}
