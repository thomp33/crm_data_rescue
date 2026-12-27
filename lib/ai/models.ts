// Which model does which job. Every call goes through AI Gateway, so changing
// a model or its fallback is a one-line edit here, with no provider code.
export const models = {
  // Runs on every extract, so it must be fast and cheap.
  // The primary works on the Gateway's free credit; the fallback needs paid credit.
  detector: { primary: "openai/gpt-5.4-nano", fallbacks: ["anthropic/claude-haiku-5.5"] },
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
