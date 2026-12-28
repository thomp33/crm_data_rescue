import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import type { Changes, ChangeSummary } from "../data-api";
import { detectorPrompt } from "./detector-prompt";
import { costOf, gatewayOptions, models } from "./models";

export const detectionSchema = z.object({
  intended: z.string().describe("What was meant to change"),
  happened: z.string().describe("What actually changed"),
  verdict: z.enum(["normal", "suspicious", "unsure"]),
  reason: z.string().max(500).describe("Why, in one sentence"),
});

export type Detection = z.infer<typeof detectionSchema> & { model: string; costUsd: number };

// What the AI sees: counts, the job and its query. No names, emails or record IDs.
// Decision: staff edits are kept apart from the job's changes, with no request
// count. Listed together, a small model blamed the job for ordinary edits.
export function detectorFacts({ run, erasureRequests, summary, history, contactsWithOpenDeals }: Changes) {
  const describe = (c: ChangeSummary) => ({ what: c.object, change: c.changeType, howMany: c.records, details: c.fields });
  return {
    request: erasureRequests.length > 0
      ? { type: "Erase personal data (GDPR)", peopleWhoAsked: erasureRequests.length }
      : "None on record. Nobody logged a request, ticket or plan for what this job changed.",
    job: {
      name: run.jobName,
      query: run.jobQuery,
      changed: summary
        .filter((c) => c.changedBy === run.jobName)
        .map((c) => ({ ...describe(c), coveredByRequest: c.recordsWithARequest })),
    },
    ...(history && {
      sameJobOnEarlierNights: {
        nights: history.nights,
        usuallyChanged: history.usual.map((u) => ({ what: u.object, change: u.changeType, detail: u.field, nights: u.nights, fewest: u.fewest, most: u.most })),
        everythingElse: "never changed by this job before",
      },
    }),
    ...(contactsWithOpenDeals !== undefined && { contactsWithOpenDealsWhoLostDetailsNobodyAskedToErase: contactsWithOpenDeals }),
    staffEditsSameDay: summary.filter((c) => c.changedBy !== run.jobName).map(describe),
  };
}

// The model can be replaced in tests. "off" is the demo's switch: it takes the
// same path as a real outage.
export async function detect(changes: Changes, model: LanguageModel | "off" = models.detector.primary): Promise<Detection> {
  try {
    if (model === "off") throw new Error("AI switched off");
    const result = await generateText({
      model,
      instructions: detectorPrompt,
      prompt: JSON.stringify(detectorFacts(changes), null, 2),
      output: Output.object({ schema: detectionSchema }),
      providerOptions: gatewayOptions(models.detector.fallbacks, "detector"),
      timeout: 30_000,
    });
    return {
      ...result.output,
      model: result.response.modelId,
      costUsd: costOf(result.providerMetadata),
    };
  } catch (error) {
    // Decision: fail safe. If the AI can't answer, the extract is held for a person.
    console.error("detector failed", error instanceof Error ? error.name : "unknown");
    return {
      intended: "",
      happened: "",
      verdict: "unsure",
      reason: "The automatic check couldn't finish, so nothing has been overwritten. Please review the changes.",
      model: "none",
      costUsd: 0,
    };
  }
}
