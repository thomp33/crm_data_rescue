import type { Metadata } from "next";
import Link from "next/link";
import { openDemo } from "@/app/actions";
import { OpenDemoButton } from "@/components/open-demo-button";
import { ThemeButton } from "@/components/theme-button";

export const metadata: Metadata = { title: "Sign in | CRM Data Rescue" };

export default function SignIn() {
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-2">
        <Link href="/" className="font-semibold">CRM Data Rescue</Link>
        <ThemeButton />
      </header>
      <main className="mx-auto max-w-md px-5 py-10 sm:py-16">
        <h1 className="display text-4xl sm:text-5xl">Sign in</h1>
        <form action={openDemo} className="mt-8 border-t-4 border-mended bg-paper p-5">
          <p className="font-semibold">Demo account</p>
          <p className="mt-1">You are the sales operations manager at Halden Instruments. No password needed.</p>
          <OpenDemoButton />
        </form>
        <div className="mt-8">
          <p className="font-semibold">Company account</p>
          <p className="mt-1 text-quiet">A real customer would use one of these. They aren&rsquo;t set up in this demo.</p>
          <ul className="mt-4 space-y-2">
            {["Single sign-on (SSO)", "Email and password", "Email me a sign-in link"].map((label) => (
              <li key={label}>
                <button type="button" disabled className="w-full cursor-not-allowed border border-rule px-5 py-3 text-left font-semibold text-quiet">{label}</button>
              </li>
            ))}
          </ul>
        </div>
      </main>
    </>
  );
}
