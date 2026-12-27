import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import type { Changes, ChangeSummary } from "../data-api";
import { detectorPrompt } from "./detector-prompt";
import { gatewayOptions, models } from "./models";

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
export function detectorFacts({ run, erasureRequests, summary }: Changes) {
  const describe = (c: ChangeSummary) => ({ what: c.object, change: c.changeType, howMany: c.records, details: c.fields });
  return {
    request: { type: "Erase personal data (GDPR)", peopleWhoAsked: erasureRequests.length },
    job: {
      name: run.jobName,
      query: run.jobQuery,
      changed: summary
        .filter((c) => c.changedBy === run.jobName)
        .map((c) => ({ ...describe(c), coveredByRequest: c.recordsWithARequest })),
    },
    staffEditsSameDay: summary.filter((c) => c.changedBy !== run.jobName).map(describe),
  };
}

// The model can be replaced in tests.
export async function detect(changes: Changes, model: LanguageModel = models.detector.primary): Promise<Detection> {
  try {
    const result = await generateText({
      model,
      instructions: detectorPrompt,
      prompt: JSON.stringify(detectorFacts(changes), null, 2),
      output: Output.object({ schema: detectionSchema }),
      providerOptions: gatewayOptions(models.detector.fallbacks, "detector"),
      timeout: 30_000,
    });
    const cost = Number(result.providerMetadata?.gateway?.cost ?? 0);
    return {
      ...result.output,
      model: result.response.modelId,
      costUsd: Number.isFinite(cost) ? cost : 0,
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
