import type { Metadata } from "next";
import { LegalPage, Points, Section } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Privacy policy" };

// designs/src/legal.html A. Kris, 2026-10-17: no name or email address; the
// database is with Neon in London; there are no backups. Keep this in step
// with what the app really stores.
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="30 December 2026">
      <p className="mt-4">
        Recipe planner is a personal project run from the UK. This page says what it stores about you, who can see it, and
        how to delete it.
      </p>

      <Section title="What's stored">
        <Points>
          <li>
            <b className="font-semibold">From Google, when you sign in:</b> your name, email address and profile photo, and
            the ID Google gives your account. The app never sees your Google password.
          </li>
          <li>
            <b className="font-semibold">Your household:</b> its name, who&apos;s in it and whether they&apos;re an owner, and
            invite links (stored only in a scrambled form, and they stop working after 7 days).
          </li>
          <li>
            <b className="font-semibold">What you add:</b> the recipes you import, and your household&apos;s favourites,
            ratings, notes, cooking history, meal plans and weekly shop (what you buy every week).
          </li>
          <li>
            <b className="font-semibold">Photos of recipes:</b> photos you or your AI app add to recipes are kept privately
            and shown only to your household. The location a camera stores in a photo is removed.
          </li>
          <li>
            <b className="font-semibold">AI apps you connect:</b> each one&apos;s name, what you let it do, and when it was
            connected and last used. Its keys are stored only in a scrambled form.
          </li>
          <li>
            <b className="font-semibold">To keep it working:</b> a sign-in cookie (it lasts 30 days), how many recipes
            you&apos;ve imported, photos you&apos;ve added and requests your AI apps have made in the last hour, and how many you&apos;ve connected in
            the last day (to stop the app being flooded), and the name of the household you last
            left, to tell you you&apos;re no longer in it.
          </li>
          <li>
            <b className="font-semibold">On your device:</b> a cookie remembering whether you like the library as cards or a
            list, and your last comparison, which stays in your browser.
          </li>
        </Points>
      </Section>

      <Section title="Who can see it">
        <p className="mt-2">
          The people in your household see its recipes, photos, plans, weekly shop and notes, and each other&apos;s names, email addresses and
          photos. Nobody outside your household does, unless someone in it connects an AI app (see below). Nothing is sold,
          and there are no adverts, analytics or trackers.
        </p>
      </Section>

      <Section title="Connecting an AI app" id="connect-ai">
        <p className="mt-2">
          Nothing goes to an AI company unless you, or someone else in your household, connects an AI app such as Claude.
        </p>
        <Points>
          <li>
            <b className="font-semibold">What it can read:</b> every recipe in the household, whoever added it, with its
            favourite, rating and when it was last cooked.
          </li>
          <li>
            <b className="font-semibold">What it can change:</b> it can add recipes, replace ones you have, and add a photo to
            a recipe that has none, if the person connecting it allows that. It can&apos;t delete anything.
          </li>
          <li>
            <b className="font-semibold">What it never sees:</b> photos in the app, notes, meal plans, the freezer, who&apos;s in your household,
            or anyone&apos;s name or email address.
          </li>
          <li>
            <b className="font-semibold">Who gets it:</b> the company behind the app, such as Anthropic for Claude, under its
            own terms and privacy policy.
          </li>
          <li>
            <b className="font-semibold">Stopping:</b> remove it on the Household tab, under Connect your AI, and it can read
            nothing more. What it has already read stays with that company, so delete it there too. Each person sees and
            removes only their own connections.
          </li>
        </Points>
      </Section>

      <Section title="Where it's kept">
        <p className="mt-2">
          The app runs on Vercel, which also keeps the photos, and its database is with Neon, in London. Google handles signing in. Each of them only
          processes your data to run the app.
        </p>
      </Section>

      <Section title="How long it's kept">
        <p className="mt-2">
          Until you delete it. Sign-ins end after 30 days without use, and the counts of imports, photos, requests and connections start
          again after an hour or a day. A connected AI app stops working after 90 days without use, and a key after a year.
          There are no
          backups, so anything deleted is gone for good.
        </p>
      </Section>

      <Section title="Deleting it">
        <p className="mt-2">
          You can delete a recipe, or just its photo, from the recipe&apos;s own page. Changing a photo deletes the old one.
          The rest is on the Household tab, and works straight away:
        </p>
        <Points>
          <li>
            <b className="font-semibold">Download all recipes</b> gives you a copy of every recipe file first, if you want
            one. Photos aren&apos;t in it.
          </li>
          <li>
            <b className="font-semibold">Delete my account</b> deletes your Google details, sign-ins, membership and connected AI apps. Recipes,
            photos, notes, plans and weekly shop items you added to a shared household stay with it, without your name.
          </li>
          <li>
            <b className="font-semibold">Delete household</b> (owners) deletes its recipes, photos, plans, weekly shop, notes, invite links and connected AI
            apps for everyone.
          </li>
        </Points>
      </Section>

      <Section title="Your rights">
        <p className="mt-2">
          You can get a copy of your recipes, change your household&apos;s data, and delete your account at any time, all in
          the app. Your name, email address and photo come from your Google account, so change them there. If you&apos;re
          unhappy with how your data is handled, you can complain to the Information Commissioner&apos;s Office
          (ico.org.uk).
        </p>
      </Section>

      <Section title="Changes">
        <p className="mt-2">If this policy changes, the date at the top changes too. Big changes will be shown in the app first.</p>
      </Section>
    </LegalPage>
  );
}
