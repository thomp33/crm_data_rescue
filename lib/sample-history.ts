// Earlier days for the dashboard. Invented, and labelled as sample data on the
// screen: the demo database holds one night per visitor, not a month.
export type Day = {
  daysAgo: number;
  changed: number;
  result: "through" | "restored" | "intended";
  finding: string;
};

const CHANGED = [14, 11, 17, 9, 13, 16, 12, 44, 10, 15, 13, 8, 18, 12, 11, 14, 16, 9, 37, 13, 12, 15, 10, 17, 11, 14, 12, 16, 13];

export const sampleHistory: Day[] = CHANGED.map((changed, i) => {
  const daysAgo = i + 1;
  if (daysAgo === 8) return { daysAgo, changed, result: "intended", finding: "One account closed, so its 31 contacts were removed. A manager confirmed this was intended." };
  if (daysAgo === 19) return { daysAgo, changed, result: "restored", finding: "An import job cleared the phone number of 26 contacts. All 26 were restored." };
  return { daysAgo, changed, result: "through", finding: "The changes matched what staff and jobs were expected to do." };
});
