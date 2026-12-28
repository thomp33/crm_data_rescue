"use client";

import { useFormStatus } from "react-dom";
import { primary } from "./ui";

export function OpenDemoButton({ label = "Open the demo" }: { label?: string }) {
  const { pending } = useFormStatus();
  return <button disabled={pending} className={`mt-4 w-full ${primary}`}>{pending ? "Opening…" : label}</button>;
}
