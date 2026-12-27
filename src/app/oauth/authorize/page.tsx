import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { HOME } from "@/auth/redirect";
import { Icon } from "@/components/icon";
import { buttonClasses } from "@/components/ui/button";
import { requireHousehold } from "@/data";
import { originFrom } from "@/lib/request-origin";
import { readAuthorizeRequest, type AuthorizeParams } from "@/mcp/oauth/authorize";
import { OAUTH_AUTHORIZE_PATH } from "@/mcp/paths";
import { ApproveApp } from "./approve-app";

export const metadata: Metadata = { title: "Connect an AI app", robots: { index: false } };

/** Where an AI app sends people to ask for their recipes (PP-367, designs/src/connect-ai.html E and F). */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<AuthorizeParams> }) {
  const params = await searchParams;
  if (!(await auth())) {
    // src/proxy.ts does this first; this is for a session that has run out,
    // so that they come back here rather than losing the app's request.
    const query = new URLSearchParams(Object.entries(params).flatMap(([name, value]) => (typeof value === "string" ? [[name, value]] : [])));
    redirect(`/sign-in?${new URLSearchParams({ callbackUrl: `${OAUTH_AUTHORIZE_PATH}?${query}` })}`);
  }
  const { user, household } = await requireHousehold();

  const request = readAuthorizeRequest(params, originFrom(await headers()));
  if (request.kind === "unsafe") return <CannotSignIn />;
  if (request.kind === "invalid") redirect(request.returnUrl);

  return (
    <ApproveApp
      params={params}
      appName={request.appName}
      householdName={household.name}
      email={user.email ?? "your account"}
      returnsTo={request.returnsTo}
      mayWrite={request.mayWrite}
      cancelUrl={request.cancelUrl}
    />
  );
}

/** Nowhere safe to send them back to (design F). */
function CannotSignIn() {
  return (
    <main className="mx-auto max-w-md min-h-dvh px-8 flex flex-col items-center justify-center text-center">
      <span className="size-12 rounded-full bg-warning-soft text-warning grid place-items-center">
        <Icon name="alert" className="size-6" />
      </span>
      <h1 className="mt-3 font-display text-[26px] leading-8 font-semibold">This app can&apos;t sign in here</h1>
      <p className="mt-2 text-ink-muted">
        Either the link is incomplete, or it&apos;s an app Recipe planner doesn&apos;t know. If you were connecting an AI app, go back to
        it and try again.
      </p>
      <Link href={HOME} className={buttonClasses("secondary", "mt-5")}>
        Go to your recipes
      </Link>
    </main>
  );
}
