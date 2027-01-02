import { draftMessages as now } from "../lib/ai/draft-messages";
import { draftMessages as before } from "./old-draft";
const erasure = { asked: 6, job: "GDPR erasure job", lost: "details", nights: 9, wiped: { contacts: 40, accounts: 3 }, restored: { contacts: 40, accounts: 3 }, leftOut: 0, correctedQuery: "x",
  explanation: "Yesterday's job was meant to erase personal data for 6 people who asked. Instead it wiped details from 46 contacts (6 asked-for and 40 not asked-for) and wiped address and phone on 3 accounts. The account wipes had never happened in the 9 earlier nights, so the change is new and likely caused by the job targeting whole accounts rather than only the people who asked. You can restore 40 contacts and 3 accounts to yesterday's values. The 6 who asked will stay erased." };
const marketing = { asked: 0, job: "Marketing list import", lost: "phone number", nights: 28, wiped: { contacts: 20, accounts: 0 }, restored: { contacts: 20, accounts: 0 }, leftOut: 0, correctedQuery: "x",
  explanation: "Yesterday's job \"Marketing list import\" was meant to update contacts' job title. Nobody asked for this change. Instead it edited job title on 20 contacts and wiped phone number on 20 contacts; that had never happened in the previous 28 nights, so most likely the import file had empty phone values that replaced existing numbers. You can restore 20 contacts to yesterday's values." };
async function main() {
  for (const [name, f, facts, n] of [["before erasure", before, erasure, 8], ["now erasure", now, erasure, 12], ["now leftout", now, { ...erasure, restored: { contacts: 39, accounts: 3 }, leftOut: 1 }, 3], ["now marketing", now, marketing, 10]] as const) {
    let ai = 0;
    for (let i = 0; i < n; i++) {
      const m = await f(facts);
      if (m.by === "ai") ai++;
      console.log(`TRY ${name} ${i + 1} ${m.by} | ${m.administrator}`);
      await new Promise((r) => setTimeout(r, 4000));
    }
    console.log(`TRY TOTAL ${name} ${ai}/${n} by AI`);
  }
}
void main();
