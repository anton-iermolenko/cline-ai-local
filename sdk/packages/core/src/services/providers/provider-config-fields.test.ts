import * as LlmsModels from "@cline/llms";
import { afterEach, describe, expect, it } from "vitest";
import { registerCustomProvider } from "./local-provider-registry";
import { getProviderConfigFields } from "./provider-config-fields";

afterEach(() => {
	LlmsModels.resetRegistry();
});

describe("getProviderConfigFields", () => {
;

	it("returns api-key auth with apiKey + baseUrl for ollama", () => {
		const result = getProviderConfigFields("ollama");
		expect(result.authMethod).toBe("api-key");
		expect(result.fields.apiKey).toEqual({
			note: "Keep empty if no API key for local inference.",
		});
		// The native-API vendor appends /api itself; the default is a bare host.
		expect(result.fields.baseUrl?.defaultValue).toBe("http://localhost:11434");
	});

	it("returns api-key auth with apiKey + baseUrl for LM Studio", () => {
		const result = getProviderConfigFields("lmstudio");
		expect(result.authMethod).toBe("api-key");
		expect(result.fields.apiKey).toEqual({});
		expect(result.fields.baseUrl?.defaultValue).toBe(
			"http://localhost:1234/v1",
		);
	});

	it("returns api-key auth with apiKey + baseUrl for LiteLLM", () => {
		const result = getProviderConfigFields("litellm");
		expect(result.authMethod).toBe("api-key");
		expect(result.fields.apiKey).toEqual({});
		expect(result.fields.baseUrl?.defaultValue).toBe(
			"http://localhost:4000/v1",
		);
	});

	it("returns api-key auth with apiKey + baseUrl for user-added providers", () => {
		registerCustomProvider("internal-router", {
			provider: {
				name: "Internal Router",
				baseUrl: "https://llm.internal.example/v1",
				defaultModelId: "alpha",
				protocol: "openai-responses",
			},
			models: {
				alpha: { name: "Alpha" },
			},
		});

		const result = getProviderConfigFields("internal-router");
		expect(result.authMethod).toBe("api-key");
		expect(result.fields.apiKey).toEqual({});
		expect(result.fields.baseUrl?.defaultValue).toBe(
			"https://llm.internal.example/v1",
		);
	});

;

;

;

;

	it("returns api-key auth with a local default baseUrl for OpenAI Compatible", () => {
		const result = getProviderConfigFields("openai-compatible");
		expect(result.providerId).toBe("openai-compatible");
		expect(result.authMethod).toBe("api-key");
		expect(result.fields.apiKey).toEqual({});
		expect(result.fields.baseUrl?.defaultValue).toBe(
			"http://localhost:8000/v1",
		);
	});

;

;

;

	it("falls back to a single api-key field for unknown providers", () => {
		const result = getProviderConfigFields("not-a-real-provider");
		expect(result.authMethod).toBe("api-key");
		expect(result.fields).toEqual({ apiKey: {} });
	});
});
