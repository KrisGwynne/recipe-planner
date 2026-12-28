import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { CanList } from "@/components/connect-ai/can-list";
import { Icon } from "@/components/icon";
import { CopyButton } from "@/components/ui/copy-button";
import { KEY_NAME_MAX, listConnections, MAX_ACCESS_KEYS, requireHousehold } from "@/data";
import { originFrom } from "@/lib/request-origin";
import { MCP_PATH } from "@/mcp/paths";
import { Step } from "../../import/help/step";
import { ConnectionList, CreateKey } from "./connections";
import { connectionRow } from "./wording";

export const metadata: Metadata = { title: "Connect your AI" };

/**
 * Connecting an AI app that adds recipes (PP-363, designs/src/connect-ai.html
 * B to D and L). Everyone connects their own and sees only their own.
 */
export default async function ConnectAiPage() {
  const { ctx } = await requireHousehold();
  const connections = await listConnections(ctx);
  const address = `${originFrom(await headers())}${MCP_PATH}`;

  return (
    <main className="mx-auto max-w-xl lg:max-w-5xl px-5 pt-3 pb-6 md:p-6">
      <Link
        href="/household"
        className="-ml-3 h-11 pl-2.5 pr-3 inline-flex items-center gap-1.5 rounded-control text-sm text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Icon name="arrow-left" className="size-6 lg:size-4" />
        <span className="sr-only">Back to</span> Household
      </Link>
      <h1 className="font-display text-[26px] leading-8 lg:text-[28px] font-semibold">Connect your AI</h1>
      <p className="mt-2 text-ink-muted max-w-2xl">
        Send Claude a photo of a recipe and it adds it here for you. It uses your own Claude account.
      </p>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-8 lg:items-start">
        <div className="space-y-6">
          {connections.length > 0 && (
            <section aria-labelledby="connected">
              <h2 id="connected" className="text-[17px] font-semibold">
                Connected
              </h2>
              <ConnectionList connections={connections.map((c) => connectionRow(c))} />
            </section>
          )}

          <section aria-labelledby="connect">
            <h2 id="connect" className="text-[17px] font-semibold">
              Connect Claude
            </h2>
            <ol className="mt-2 space-y-3">
              <Step n={1} title="Add a custom connector">
                <p className="mt-1 text-sm text-ink-muted">
                  On{" "}
                  <a
                    href="https://claude.ai/customize/connectors"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary font-semibold hover:underline"
                  >
                    Claude&apos;s Connectors page
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  , press Add, then Add custom connector, and give it this address:
                </p>
                <p className="mt-3 rounded-control bg-surface-2 px-3 py-2.5 font-mono text-sm break-all select-all">{address}</p>
                <CopyButton
                  text={address}
                  label="Copy address"
                  className="mt-2 h-11 px-4 rounded-control border border-line bg-surface hover:bg-surface-2 font-semibold inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-primary"
                />
              </Step>
              <Step n={2} title="Say yes here">
                <p className="mt-1 text-sm text-ink-muted">
                  If Claude shows Connect, press it. It brings you back here to choose what Claude can do.
                </p>
              </Step>
              <Step n={3} title="Send it a recipe">
                <p className="mt-1 text-sm text-ink-muted">Upload a photo in Claude and say &ldquo;Add this to my recipes&rdquo;.</p>
              </Step>
            </ol>
            <p className="mt-3 text-sm text-ink-subtle">Claude&apos;s free plan allows one custom connector.</p>
          </section>
        </div>

        <div className="space-y-6">
          <section aria-labelledby="can">
            <h2 id="can" className="text-[17px] font-semibold">
              What it can do
            </h2>
            <div className="mt-2 rounded-card bg-surface border border-line p-4 pt-2 text-sm">
              <CanList can>
                {[
                  "Read your household's recipes, with their favourites, ratings and when they were last cooked",
                  "Add recipes and update them, if you let it",
                  "Add a photo to a recipe that has none, if you let it add recipes. It can't see, change or remove photos",
                ]}
              </CanList>
              <h3 className="mt-4 font-semibold">Never</h3>
              <CanList can={false}>
                {["Delete anything", "See your notes on recipes, meal plans or freezer", "See who's in your household, or anyone's email"]}
              </CanList>
              <p className="mt-4 border-t border-line pt-4 text-ink-muted">
                What it reads goes to the company behind your AI app, under its terms. Removing a connection stops it reading more, but
                doesn&apos;t delete what it already has.{" "}
                <Link href="/privacy#connect-ai" className="text-primary font-semibold hover:underline">
                  Privacy policy
                </Link>
              </p>
            </div>
          </section>

          <section aria-labelledby="key">
            <h2 id="key" className="text-[17px] font-semibold">
              Using a key instead
            </h2>
            <div className="mt-2 rounded-card bg-surface border border-line p-4 text-sm">
              <p className="text-ink-muted">For apps that ask for an API key rather than bringing you here to sign in.</p>
              <CreateKey full={connections.filter((c) => c.kind === "key").length >= MAX_ACCESS_KEYS} max={MAX_ACCESS_KEYS} nameMax={KEY_NAME_MAX} />
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
