import type { Changes } from "../lib/data-api";
import { explain } from "../lib/ai/explain";
const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}DEMO${String(i).padStart(8, "0")}`);
const changes = {
  run: { id: "x", jobName: "Marketing list import", jobQuery: "UPSERT Contact MATCHING Email\nSET Title = file.job_title,\n    Phone = file.phone\nFROM marketing_list.csv" },
  erasureRequests: [], contactsWithOpenDeals: 15,
  history: { nights: 28, usual: [{ object: "Contact", changeType: "edited", field: "Title", nights: 28, fewest: 14, most: 23 }] },
  summary: [
    { changedBy: "Marketing list import", object: "Contact", changeType: "edited", records: 20, recordsWithARequest: 0, fields: ["Title"] },
    { changedBy: "Marketing list import", object: "Contact", changeType: "wiped", records: 20, recordsWithARequest: 0, fields: ["Phone"] },
    { changedBy: "staff", object: "Contact", changeType: "edited", records: 9, recordsWithARequest: 0, fields: ["Title"] },
  ],
  restorable: ids("003", 20).map((id, i) => ({ object: "Contact", id, accountId: `001${i % 3}` })),
} as unknown as Changes;
const n = Number(process.argv[2] ?? 10);
async function main() {
let ai = 0;
for (let i = 0; i < n; i++) {
  const e = await explain(changes, () => {});
  if (e.by === "ai") ai++;
  console.log(`TRY ${i + 1} ${e.by} | ${e.text}`);
  await new Promise((r) => setTimeout(r, 4000));
}
console.log(`TRY TOTAL ${ai}/${n} by AI`);
}
void main();
