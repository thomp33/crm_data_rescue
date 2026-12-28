import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { RunProvider } from "@/components/run";
import { Shell } from "@/components/shell";
import { signedInUser } from "@/lib/session";

export const metadata: Metadata = { title: "Halden Instruments | CRM Data Rescue" };

export default function RunLayout({ params, children }: LayoutProps<"/app/[id]">) {
  return <Suspense><SignedIn params={params}>{children}</SignedIn></Suspense>;
}

async function SignedIn({ params, children }: { params: LayoutProps<"/app/[id]">["params"]; children: React.ReactNode }) {
  const user = await signedInUser();
  if (!user) redirect("/sign-in");
  const { id } = await params;
  // The key gives a new run a clean start.
  return <RunProvider key={id} id={id}><Shell user={user.name}>{children}</Shell></RunProvider>;
}
