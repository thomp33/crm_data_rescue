import { redirect } from "next/navigation";
import { Suspense } from "react";
import { openDemo } from "@/app/actions";
import { OpenDemoButton } from "@/components/open-demo-button";
import { signedInUser } from "@/lib/session";

export default function NoRun() {
  return <Suspense><Start /></Suspense>;
}

async function Start() {
  if (!(await signedInUser())) redirect("/sign-in");
  return (
    <main className="mx-auto max-w-md px-5 py-16">
      <h1 className="display text-4xl">Last night&rsquo;s check didn&rsquo;t start</h1>
      <p className="mt-4">The data service may be busy. Try again in a moment.</p>
      <form action={openDemo}><OpenDemoButton label="Try again" /></form>
    </main>
  );
}
