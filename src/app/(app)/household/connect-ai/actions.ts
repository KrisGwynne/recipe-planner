"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accessKeyName, createAccessKey, MAX_ACCESS_KEYS, removeConnection, requireHousehold, withinRateLimit } from "@/data";
import { scopesFor } from "@/mcp/scopes";

// Keys, and removing a connection (PP-363, designs/src/connect-ai.html G to I).
// Everyone changes only their own; the data layer checks.

const keyInput = z.object({ name: accessKeyName, canWrite: z.boolean() });

export type CreateKeyResult = { key: string } | { error: string };

/** Makes a key and returns it, the only time it can be seen. */
export async function createKeyAction(input: { name: string; canWrite: boolean }): Promise<CreateKeyResult> {
  const { ctx } = await requireHousehold();
  const parsed = keyInput.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    if (!(await withinRateLimit(ctx.userId, "connect-ai"))) return { error: "That's a lot of new connections in one day. Try again tomorrow." };
    const key = await createAccessKey(ctx, { name: parsed.data.name, scopes: scopesFor(parsed.data.canWrite) });
    if (!key) return { error: `You can have ${MAX_ACCESS_KEYS} keys. Remove one to create another.` };
    revalidatePath("/household", "layout");
    return { key };
  } catch {
    return { error: "Couldn't create a key. Try again." };
  }
}

/** Removes a connection. One that's already gone counts: it's what was asked for. */
export async function removeConnectionAction(id: string): Promise<boolean> {
  const { ctx } = await requireHousehold();
  try {
    await removeConnection(ctx, z.string().parse(id));
  } catch {
    return false;
  }
  revalidatePath("/household", "layout");
  return true;
}
