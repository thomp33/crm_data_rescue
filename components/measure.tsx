"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

// A run's ID is in its address. Leave it out, so visits group by screen and
// nobody can open someone else's run from the analytics page.
const hideRunId = <T extends { url: string }>(event: T): T => ({ ...event, url: event.url.replace(/\/app\/wrun_\w+/, "/app/run") });

export function Measure() {
  return (
    <>
      <Analytics beforeSend={hideRunId} />
      <SpeedInsights beforeSend={hideRunId} />
    </>
  );
}
