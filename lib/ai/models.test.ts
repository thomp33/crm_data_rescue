import assert from "node:assert/strict";
import { test } from "node:test";
import { modelOf } from "./models";

test("after a fallback, the model that answered is named", () => {
  const routing = { originalModelId: "google/gemini-2.5-flash-lite", canonicalSlug: "google/gemini-2.5-flash-lite" };
  assert.equal(modelOf({ gateway: { routing } }, "openai/gpt-5.4-nano"), "google/gemini-2.5-flash-lite");
  assert.equal(modelOf(undefined, "openai/gpt-5.4-nano"), "openai/gpt-5.4-nano");
});
