import type {
	GatewayProviderContext,
	GatewayStreamRequest,
} from "@cline/shared";
import { describe, expect, it } from "vitest";
import {
	composeAiSdkProviderOptions,
	mergeProviderOptionPatches,
} from "./provider-options";
import { inferProviderOptionsTarget } from "./provider-options-types";
import { toProviderOptionsKey } from "./utils";

function makeContext(providerId: string, modelId = "local-model"): GatewayProviderContext {
	return {
		provider: {
			id: providerId,
			name: providerId,
			defaultModelId: modelId,
			models: [{ id: modelId, name: modelId, providerId, capabilities: ["text"] }],
		},
		model: {
			id: modelId,
			name: modelId,
			providerId,
			capabilities: ["text"],
		},
		config: { providerId },
	};
}

function makeRequest(
	providerId: string,
	modelId = "local-model",
	reasoning?: GatewayStreamRequest["reasoning"],
): GatewayStreamRequest {
	return {
		providerId,
		modelId,
		messages: [
			{
				id: "msg-1",
				role: "user",
				content: [{ type: "text", text: "hi" }],
				createdAt: 0,
			},
		],
		reasoning,
	};
}

describe("provider option helpers", () => {
	it("maps known provider ids to their AI SDK options target", () => {
		expect(inferProviderOptionsTarget("openai")).toBe("openai");
		expect(inferProviderOptionsTarget("anthropic-compatible")).toBe("anthropic");
		expect(inferProviderOptionsTarget("ollama")).toBe("ollama");
		expect(inferProviderOptionsTarget("openai-compatible")).toBe(
			"openai-compatible",
		);
		expect(inferProviderOptionsTarget("olllama-custom")).toBe(
			"openai-compatible",
		);
	});

	it("converts hyphenated provider ids to camelCase options keys", () => {
		expect(toProviderOptionsKey("openai-compatible")).toBe("openaiCompatible");
		expect(toProviderOptionsKey("my-custom-server")).toBe("myCustomServer");
	});

	it("merges patches per bucket with later values overriding", () => {
		const merged = mergeProviderOptionPatches([
			{ first: { a: 1, nested: { x: 1 } } },
			undefined,
			{ first: { b: 2 }, second: { c: 3 } },
		]);
		expect(merged).toEqual({
			first: { a: 1, b: 2, nested: { x: 1 } },
			second: { c: 3 },
		});
	});
});

describe("composeAiSdkProviderOptions", () => {
	it("disables strict JSON schema for openai-compatible targets", () => {
		const options = composeAiSdkProviderOptions(
			makeRequest("openai-compatible"),
			makeContext("openai-compatible"),
		);
		expect(options).toMatchObject({
			openaiCompatible: { strictJsonSchema: false },
		});
		expect(options).not.toHaveProperty("openai");
	});

	it("fans out custom openai-compatible provider ids to an alias bucket", () => {
		const options = composeAiSdkProviderOptions(
			makeRequest("my-local-server"),
			makeContext("my-local-server"),
		);
		expect(options).toMatchObject({
			openaiCompatible: { strictJsonSchema: false },
			myLocalServer: { strictJsonSchema: false },
		});
	});

	it("uses the native OpenAI bucket for the OpenAI target", () => {
		const options = composeAiSdkProviderOptions(
			makeRequest("openai", "gpt-5.4"),
			makeContext("openai", "gpt-5.4"),
		);
		expect(options).toMatchObject({
			openai: { strictJsonSchema: false, truncation: "auto" },
		});
	});

	it("forwards Ollama context size through its native options bucket", () => {
		const context = makeContext("ollama", "llama3");
		context.model.contextWindow = 65_536;
		const options = composeAiSdkProviderOptions(
			makeRequest("ollama", "llama3"),
			context,
		);
		expect(options).toMatchObject({
			ollama: { options: { num_ctx: 65_536 } },
		});
	});

	it("forwards Ollama's default context window when the model does not advertise one", () => {
		const options = composeAiSdkProviderOptions(
			makeRequest("ollama", "llama3"),
			makeContext("ollama", "llama3"),
		);
		expect(options).toMatchObject({
			ollama: { options: { num_ctx: 32_768 } },
		});
	});

	it("omits strict JSON schema for non-openai-compatible targets", () => {
		const options = composeAiSdkProviderOptions(
			makeRequest("anthropic-compatible", "claude-sonnet-4-6"),
			makeContext("anthropic-compatible", "claude-sonnet-4-6"),
		);
		expect(options).toHaveProperty("anthropic");
		expect(options).not.toHaveProperty("openaiCompatible.strictJsonSchema");
	});
});
