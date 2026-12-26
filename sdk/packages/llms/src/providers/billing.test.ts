import { describe, expect, it } from "vitest";
import {
	resolveProviderUsageCostDisplay,
	shouldShowProviderUsageCost,
} from "./billing";

describe("provider usage cost display", () => {
	it("shows usage cost by default for kept local-first providers", () => {
		for (const providerId of [
			"ollama",
			"lmstudio",
			"litellm",
			"vllm",
			"llamacpp",
			"ninfer-all",
			"qengine",
			"seppia",
			"omlx",
			"openai-compatible",
			"anthropic-compatible",
		]) {
			expect(resolveProviderUsageCostDisplay(providerId)).toBe("show");
			expect(shouldShowProviderUsageCost(providerId)).toBe(true);
		}
	});

	it("falls back to showing cost for unknown providers", () => {
		expect(resolveProviderUsageCostDisplay("unknown-custom")).toBe("show");
		expect(shouldShowProviderUsageCost("unknown-custom")).toBe(true);
	});
});
