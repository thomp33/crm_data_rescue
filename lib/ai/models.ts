// Which model does which job. Every call goes through AI Gateway, so changing
// a model or its fallback is a one-line edit here, with no provider code.
export const models = {
  // Runs on every extract, so it must be fast and cheap.
  detector: { primary: "anthropic/claude-haiku-5.5", fallbacks: ["google/gemini-3.5-flash-lite"] },
};

// Fallbacks use a different provider, so one provider's outage doesn't stop the check.
export const gatewayOptions = (fallbacks: string[], tag: string) => ({
  gateway: {
    models: fallbacks,
    tags: [tag],
    // Decision: on a Pro or Enterprise plan, add zeroDataRetention: true.
    // It isn't available per request on Hobby. No personal data is sent either way.
    disallowPromptTraining: true,
  },
});
