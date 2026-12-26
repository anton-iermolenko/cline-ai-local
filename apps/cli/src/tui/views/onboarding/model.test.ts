import { describe, expect, it } from "vitest";
import {
	getMainMenuOptions,
	resolveProviderSetupRoute,
	toModelEntriesFromKnownModels,
	toModelEntry,
	toProviderEntry,
} from "./model";

describe("onboarding model helpers", () => {
	it("offers provider-first setup without account steps", () => {
		const menu = getMainMenuOptions();
		expect(menu.map((option) => option.value)).toEqual(["byo"]);
		expect(menu[0]?.label).toBe("Choose a model provider");
	});

	it("maps kept local provider catalog entries into onboarding provider entries", () => {
		expect(
			toProviderEntry({
				id: "openai-compatible",
				name: "OpenAI Compatible",
				apiKey: "",
				capabilities: ["tools", "popular"],
				models: 12,
				defaultModelId: "local-model",
			}),
		).toEqual({
			id: "openai-compatible",
			name: "OpenAI Compatible",
			hasAuth: false,
			capabilities: ["tools", "popular"],
			models: 12,
			defaultModelId: "local-model",
		});
	});

	it("treats configured providers as authenticated when an API key exists", () => {
		expect(
			toProviderEntry({
				id: "ollama",
				name: "Ollama",
				apiKey: "sk-test",
				models: null,
			}),
		).toMatchObject({
			id: "ollama",
			hasAuth: true,
			models: null,
		});
	});

	it("kept local providers use the configuration route", () => {
		expect(resolveProviderSetupRoute("ollama")).toBe("api_key");
		expect(resolveProviderSetupRoute("openai-compatible")).toBe("api_key");
	});

	it("maps model names and reasoning support strictly", () => {
		expect(
			toModelEntry({
				id: "local-model",
				supportsReasoning: false,
			}),
		).toEqual({
			id: "local-model",
			name: "local-model",
			supportsReasoning: false,
		});

		expect(
			toModelEntry({
				id: "qwen3-coder",
				name: "Qwen3 Coder",
				supportsReasoning: true,
			}),
		).toEqual({
			id: "qwen3-coder",
			name: "Qwen3 Coder",
			supportsReasoning: true,
		});
	});

	it("maps resolved known models into sorted onboarding model entries", () => {
		expect(
			toModelEntriesFromKnownModels({
				"model-b": {
					name: "Model B",
					capabilities: ["tools"],
				},
				"model-a": {
					name: "Model A",
					capabilities: ["tools", "reasoning"],
				},
			}),
		).toEqual([
			{
				id: "model-a",
				name: "Model A",
				supportsReasoning: true,
			},
			{
				id: "model-b",
				name: "Model B",
				supportsReasoning: false,
			},
		]);
	});

	it("keeps non-chat models out of the onboarding model picker", () => {
		expect(
			toModelEntriesFromKnownModels({
				"operation-only-whisper": {
					name: "Operation-only Whisper",
					operation: "transcription",
				},
				"whisper-large-v3": {
					name: "Whisper Large V3",
					modalities: { input: ["audio"], output: ["text"] },
				},
				"llama-chat": {
					name: "Llama Chat",
					modalities: { input: ["text"], output: ["text"] },
				},
			}),
		).toEqual([
			{
				id: "llama-chat",
				name: "Llama Chat",
				supportsReasoning: false,
			},
		]);
	});
});
