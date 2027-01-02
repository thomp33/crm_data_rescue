import type { Changes } from "../lib/data-api";
import { explain } from "../lib/ai/explain";
import { toChanges } from "./run";
import cases from "./cases.json";
async function main() {
  for (const [id, n] of [["import-clears-phones", 14], ["erasure-too-many-people", 6], ["erasure-too-many-fields", 6]] as const) {
    const c = cases.find((x) => x.id === id)!;
    let ai = 0;
    for (let i = 0; i < n; i++) {
      const e = await explain(toChanges(c as never) as Changes, () => {});
      if (e.by === "ai") ai++;
      console.log(`TRY ${id} ${i + 1} ${e.by} | ${e.text}`);
      await new Promise((r) => setTimeout(r, 4000));
    }
    console.log(`TRY TOTAL ${id} ${ai}/${n} by AI`);
  }
}
void main();
