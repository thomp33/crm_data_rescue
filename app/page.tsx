import Link from "next/link";
import { HeroRecord } from "@/components/hero-record";
import { ThemeButton } from "@/components/theme-button";
import { link, primary, secondary } from "@/components/ui";

const REPO = "https://github.com/thomp33/crm_data_rescue";

export default function Home() {
  return (
    <>
      <header className="bg-paper">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-2">
          <p className="font-semibold">CRM Data Rescue</p>
          <div className="flex items-center gap-3">
            <ThemeButton />
            <Link href="/sign-in" className="px-2 py-2 font-semibold hover:text-mended">Sign in</Link>
          </div>
        </div>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-14 lg:grid-cols-[minmax(0,1fr)_25rem] lg:py-24">
          <div>
            <h1 className="display text-5xl sm:text-7xl">A bad job wiped your customers. Have them back before the first call.</h1>
            <p className="mt-6 max-w-[56ch] text-lg leading-relaxed">
              CRM Data Rescue checks every nightly copy of your Salesforce data before it overwrites the last good one.
              When something is wrong, the sales team sees what happened and restores it. No ticket, no waiting for IT.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-in" className={primary}>Open the demo</Link>
              <a href="#how" className={secondary}>See how it works</a>
            </div>
          </div>
          <HeroRecord />
        </section>

        <section className="bg-paper">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <h2 className="display max-w-3xl text-3xl sm:text-5xl">Today, the next copy destroys your only backup</h2>
            <p className="mt-5 max-w-prose text-lg leading-relaxed">
              Many teams copy Salesforce to a database every night, and each copy replaces the one before. If a job wipes
              the wrong people on Monday, Monday night&rsquo;s copy wipes them from the database too. By the time a sales
              rep notices, there is nothing left to restore from.
            </p>
          </div>
        </section>

        <section id="how" className="mx-auto max-w-6xl scroll-mt-6 px-5 py-16">
          <h2 className="display text-3xl sm:text-5xl">From wiped to restored in one morning</h2>
          <ol className="mt-10 grid gap-10 md:grid-cols-3">
            <li>
              <h3 className="text-xl font-semibold">1. The copy is checked first</h3>
              <p className="mt-2 leading-relaxed">AI compares what changed with what was asked for. A copy that looks wrong is held, and the last good one stays.</p>
            </li>
            <li>
              <h3 className="text-xl font-semibold">2. You see it in plain words</h3>
              <p className="mt-2 leading-relaxed">How many contacts and accounts, which deals are at risk, and what the job did. If it was intended, say so and let it through.</p>
            </li>
            <li>
              <h3 className="text-xl font-semibold">3. You choose what comes back</h3>
              <p className="mt-2 leading-relaxed">Review the records, leave any out, and restore the rest to Salesforce and your reports together.</p>
            </li>
          </ol>
        </section>

        <section className="bg-ink text-paper">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-2">
            <h2 className="display text-3xl sm:text-5xl">AI finds it. A person decides. The database enforces it.</h2>
            <ul className="space-y-4 text-lg leading-relaxed">
              <li>AI can only read. It has no way to restore, delete or approve anything.</li>
              <li>AI sees counts and the job&rsquo;s query, never a customer&rsquo;s name or email.</li>
              <li>If AI is unsure or unavailable, the copy is held for a person.</li>
              <li>People who asked to be erased stay erased. The database refuses to restore them.</li>
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="display max-w-3xl text-3xl sm:text-5xl">Your nightly extract, database and reports stay where they are</h2>
          <p className="mt-5 max-w-prose text-lg leading-relaxed">
            The check sits between the extract and the database it already fills, so there is nothing to migrate. Log in
            as a sales operations manager on the morning after a job went wrong.
          </p>
          <Link href="/sign-in" className={`mt-8 ${primary}`}>Open the demo</Link>
        </section>
      </main>
      <footer className="mx-auto max-w-6xl px-5 pb-10 text-sm text-quiet">
        CRM Data Rescue is a demo, not a product on sale. Every company and person in it is invented, and Salesforce is
        simulated. <a href={REPO} className={link}>Read the code on GitHub</a>
      </footer>
    </>
  );
}
