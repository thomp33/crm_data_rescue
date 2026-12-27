import { Suspense } from "react";
import { Console } from "@/components/console";
import { signedInUser } from "@/lib/session";
import { signIn, signOut } from "./actions";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<Frame />}>
      <Screen searchParams={searchParams} />
    </Suspense>
  );
}

async function Screen({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const user = await signedInUser();
  if (!user) return <Frame><SignIn /></Frame>;
  const { run } = await searchParams;
  return (
    <Frame user={user.name}>
      <Console initialRun={typeof run === "string" ? run : null} />
    </Frame>
  );
}

function Frame({ user, children }: { user?: string; children?: React.ReactNode }) {
  return (
    <>
      <header className="border-b border-rule bg-paper">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3">
          <p className="font-semibold">Halden Instruments <span className="font-normal text-quiet">customer data check</span></p>
          {user && (
            <form action={signOut} className="flex items-center gap-4 text-sm">
              <span>{user}</span>
              <button className="cursor-pointer text-quiet underline underline-offset-4 hover:text-ink">Sign out</button>
            </form>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-10 sm:py-14">{children}</main>
      <footer className="mx-auto max-w-6xl px-5 pb-10 text-sm text-quiet">
        A demo. Halden Instruments, its customers and every person shown are invented, and Salesforce is simulated.
      </footer>
    </>
  );
}

function SignIn() {
  return (
    <section className="max-w-2xl">
      <h1 className="display text-4xl sm:text-6xl">Find wiped customer data tonight, and put it back yourself</h1>
      <p className="mt-6 max-w-prose text-lg leading-relaxed">
        Every night, customer data is copied from Salesforce for reporting. This checks the copy before it replaces
        yesterday&rsquo;s. If something looks wrong, you see what happened and restore it, without a ticket to IT.
      </p>
      <form action={signIn} className="mt-8">
        <button className="cursor-pointer bg-ink px-6 py-3.5 font-semibold text-paper hover:bg-mended">
          Sign in as sales operations manager
        </button>
      </form>
      <p className="mt-3 text-sm text-quiet">A test user. No password or account needed.</p>
    </section>
  );
}
