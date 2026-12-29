import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import type { Changes, ChangeSummary } from "../data-api";
import { againstRequest, missingWords, mustHold, plainName } from "../evidence";
import { detectorPrompt } from "./detector-prompt";
import { costOf, gatewayOptions, modelOf, models } from "./models";

export const detectionSchema = z.object({
  intended: z.string().describe("What was meant to change"),
  happened: z.string().describe("What actually changed"),
  verdict: z.enum(["normal", "suspicious", "unsure"]),
  reason: z.string().max(500).describe("Why, in one sentence"),
});

export type Detection = z.infer<typeof detectionSchema> & { model: string; costUsd: number; aiVerdict: string | null };

// What the AI sees: counts, the job and its query. No names, emails or record IDs.
// Decision: staff edits are kept apart from the job's changes, with no request
// count. Listed together, a small model blamed the job for ordinary edits.
export function detectorFacts(changes: Changes) {
  const { run, erasureRequests, summary, history, contactsWithOpenDeals } = changes;
  const describe = (c: ChangeSummary) => ({ what: c.object, change: c.changeType, howMany: c.records, details: c.fields.map(plainName) });
  // Code works out what is new for this job. In the evals, the AI overlooked it.
  const neverBefore = (c: ChangeSummary) => {
    const fields = c.fields.filter((f) => !history?.usual.some((u) => u.object === c.object && u.changeType === c.changeType && u.field === f));
    return history && fields.length > 0 ? { neverDoneByThisJobBefore: fields.map(plainName) } : {};
  };
  return {
    request: erasureRequests.length > 0
      ? { type: "Erase personal data (GDPR)", peopleWhoAsked: erasureRequests.length, peopleWhoAskedButWereMissed: againstRequest(changes).missed }
      : "None on record. Nobody logged a request, ticket or plan for what this job changed.",
    job: {
      name: run.jobName,
      query: run.jobQuery,
      changed: summary
        .filter((c) => c.changedBy === run.jobName)
        .map((c) => ({ ...describe(c), ...(erasureRequests.length > 0 && { askedFor: c.recordsWithARequest, notAskedFor: c.records - c.recordsWithARequest }), ...neverBefore(c) })),
    },
    ...(history && {
      sameJobOnEarlierNights: {
        nights: history.nights,
        usuallyChanged: history.usual.map((u) => ({ what: u.object, change: u.changeType, detail: plainName(u.field), nights: u.nights, fewest: u.fewest, most: u.most })),
      },
    }),
    ...(contactsWithOpenDeals !== undefined && { contactsWithOpenDealsWhoLostDetailsNobodyAskedToErase: contactsWithOpenDeals }),
    ...(missingWords(changes) && { deletedSinceTheLastGoodCopyWithNoRequest: missingWords(changes) }),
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
    // Code has the final say on anything that only needs counting.
    const reason = result.output.verdict === "normal" ? mustHold(changes) : null;
    return {
      ...result.output,
      ...(reason && { verdict: "suspicious" as const, reason }),
      aiVerdict: result.output.verdict,
      model: modelOf(result.providerMetadata, result.response.modelId),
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
      aiVerdict: null,
      model: "none",
      costUsd: 0,
    };
  }
}
