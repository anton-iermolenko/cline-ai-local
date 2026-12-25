import { describe, expect, it } from "vitest";
import {
	hasLocalInferenceTokenCounter,
	isLocalHostingProvider,
	LOCAL_FIRST_PROVIDER_IDS,
	LOCAL_PROVIDER_ALIASES,
	normalizeLocalProviderId,
} from "./local-inference";

describe("local-first provider keep list", () => {
	it("freezes exactly the D2 canonical provider set", () => {
		expect([...LOCAL_FIRST_PROVIDER_IDS].sort()).toEqual(
			[
				"anthropic-compatible",
				"llamacpp",
				"litellm",
				"lmstudio",
				"ninfer-all",
				"ollama",
				"omlx",
				"openai-compatible",
				"qengine",
				"seppia",
				"vllm",
			].sort(),
		);
		expect(LOCAL_FIRST_PROVIDER_IDS).toHaveLength(11);
	});

	it("normalizes only the documented D2 aliases", () => {
		expect(LOCAL_PROVIDER_ALIASES).toEqual({
			openai: "openai-compatible",
			ninfer: "ninfer-all",
		});
		expect(normalizeLocalProviderId("openai")).toBe("openai-compatible");
		expect(normalizeLocalProviderId("ninfer")).toBe("ninfer-all");
		expect(normalizeLocalProviderId("  Ollama ")).toBe("ollama");
	});

	it("accepts only kept providers and their aliases as local hosting", () => {
		for (const id of LOCAL_FIRST_PROVIDER_IDS) {
			expect(isLocalHostingProvider(id)).toBe(true);
		}
		expect(isLocalHostingProvider("openai")).toBe(true);
		expect(isLocalHostingProvider("ninfer")).toBe(true);
		for (const removed of [
			"anthropic",
			"openrouter",
			"gemini",
			"bedrock",
			"vertex",
			"cline",
			"cline-pass",
			"openai-native",
			"openai-codex",
			"mistral",
			"groq",
			"cerebras",
			"deepseek",
		]) {
			expect(isLocalHostingProvider(removed)).toBe(false);
		}
	});

	it("has native token counting for the required local runtimes", () => {
		for (const id of ["ninfer-all", "qengine", "seppia", "omlx", "vllm", "llamacpp"]) {
			expect(hasLocalInferenceTokenCounter(id)).toBe(true);
		}
		expect(hasLocalInferenceTokenCounter("litellm")).toBe(false);
		expect(hasLocalInferenceTokenCounter("litellm", { useServerTokenCounter: true })).toBe(true);
	});
});
