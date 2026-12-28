// Which model does which job. Every call goes through AI Gateway, so changing
// a model or its fallback is a one-line edit here, with no provider code.
// All of these work on the Gateway's free credit.
export const models = {
  // Runs on every extract, so it must be fast and cheap.
  detector: { primary: "openai/gpt-5.4-nano", fallbacks: ["google/gemini-2.5-flash-lite"] },
  // Runs only when an extract is held, so it can be stronger and slower.
  explainer: { primary: "openai/gpt-5-mini", fallbacks: ["google/gemini-2.5-flash-lite"] },
};

// Fallbacks use a different provider, so one provider's outage doesn't stop the check.
export const gatewayOptions = (fallbacks: string[], tag: string) => ({
  gateway: {
    models: fallbacks,
    tags: [tag],
    // Decision: with paid credit, add zeroDataRetention: true. It isn't available
    // on the free credit. No personal data is sent either way.
    disallowPromptTraining: true,
  },
});

// The model that really answered. After a fallback, the response still carries the
// name of the model we asked for, so the Gateway's routing record is used instead.
export function modelOf(metadata: Record<string, Record<string, unknown>> | undefined, asked: string) {
  const routing = metadata?.gateway?.routing as { canonicalSlug?: string } | undefined;
  return routing?.canonicalSlug ?? asked;
}

export function costOf(metadata: Record<string, Record<string, unknown>> | undefined) {
  const cost = Number(metadata?.gateway?.cost ?? 0);
  return Number.isFinite(cost) ? cost : 0;
}
