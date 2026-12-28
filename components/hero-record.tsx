"use client";

import { useState } from "react";
import { Value } from "./value";

const ROWS = [
  { name: "Amira Okafor", email: "amira.okafor@example.com", asked: false },
  { name: "Joel Lindqvist", email: "joel.lindqvist@example.com", asked: false },
  { name: "Asked to be erased", email: "stays erased", asked: true },
  { name: "Priya Raman", email: "priya.raman@example.com", asked: false },
];

// The product in one gesture: the bars draw back, except the one that must stay.
export function HeroRecord() {
  const [restored, setRestored] = useState(false);
  return (
    <div className="bg-paper p-5 sm:p-7">
      <p className="font-semibold">Contacts in Salesforce, 8:02 this morning</p>
      <ul className="mt-4">
        {ROWS.map((r, i) => (
          <li key={r.name} className="border-t border-rule py-3">
            <Value now={restored && !r.asked ? r.name : null} before={r.name} delay={i * 120} />
            <span className="block text-sm text-quiet"><Value now={restored && !r.asked ? r.email : null} before={r.email} delay={i * 120 + 80} /></span>
            {r.asked && restored && <span className="mt-1 block text-sm">This person asked to be erased, so nobody can restore them.</span>}
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setRestored(!restored)} className="mt-4 w-full cursor-pointer bg-mended px-5 py-3 font-semibold text-paper hover:bg-ink">
        {restored ? "Wipe them again" : "Restore the 3 wiped by mistake"}
      </button>
    </div>
  );
}
