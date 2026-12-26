import type { GatewayProviderManifest } from "@cline/shared";
import { describe, expect, it } from "vitest";
import {
	BUILTIN_MODEL_OPERATION_CAPABILITIES,
	BUILTIN_TRANSCRIPTION_TRANSPORTS,
	builtinProviderSupportsModelOperation,
	providerManifestSupportsModelOperation,
} from "./model-operations";

describe("model operation capabilities", () => {
	it("keeps every declared transcription transport paired with a capability", () => {
		for (const [providerId, descriptor] of Object.entries(
			BUILTIN_TRANSCRIPTION_TRANSPORTS,
		)) {
			const capability = BUILTIN_MODEL_OPERATION_CAPABILITIES[providerId]?.find(
				(candidate) => candidate.operation === "transcription",
			);
			expect(capability?.modes).toEqual(descriptor.modes);
		}
		for (const [providerId, capabilities] of Object.entries(
			BUILTIN_MODEL_OPERATION_CAPABILITIES,
		)) {
			if (
				capabilities.some(
					(capability) => capability.operation === "transcription",
				)
			) {
				expect(BUILTIN_TRANSCRIPTION_TRANSPORTS).toHaveProperty(providerId);
			}
		}
	});

	it("fails closed for image operations on kept builtin providers without a transport", () => {
		const imageModel = {
			modelId: "local-model",
			operation: "image-generation" as const,
			modalities: { input: ["text"] as const, output: ["image"] as const },
		};

		for (const providerId of [
			"openai-compatible",
			"anthropic-compatible",
			"ollama",
			"lmstudio",
			"litellm",
			"vllm",
			"llamacpp",
			"ninfer-all",
			"qengine",
			"seppia",
			"omlx",
		]) {
			expect(
				builtinProviderSupportsModelOperation({
					providerId,
					...imageModel,
				}),
			).toBe(false);
		}
		expect(
			builtinProviderSupportsModelOperation({
				providerId: "openai",
				...imageModel,
			}),
		).toBe(false);
	});

	it("fails closed for transcription on kept builtin providers without a transport", () => {
		const transcriptionModel = {
			modelId: "whisper-large-v3",
			operation: "transcription" as const,
			modalities: { input: ["audio"] as const, output: ["text"] as const },
		};

		for (const providerId of ["openai-compatible", "litellm", "ollama"]) {
			expect(
				builtinProviderSupportsModelOperation({
					providerId,
					operationModes: ["batch"],
					...transcriptionModel,
				}),
			).toBe(false);
		}
	});

	it("keeps ordinary text language models available without a special transport", () => {
		expect(
			builtinProviderSupportsModelOperation({
				providerId: "custom-compatible",
				modelId: "chat-model",
				operation: "language",
				modalities: { input: ["text"], output: ["text"] },
			}),
		).toBe(true);
	});

	it("does not reject supported language output because the model accepts additional inputs", () => {
		expect(
			builtinProviderSupportsModelOperation({
				providerId: "openai-compatible",
				modelId: "local-vision-model",
				operation: "language",
				modalities: {
					input: ["text", "image", "pdf"],
					output: ["text"],
				},
			}),
		).toBe(true);
	});

	it("resolves custom operations from manifest capabilities", () => {
		const manifest = {
			id: "custom-media",
			name: "Custom Media",
			defaultModelId: "artist",
			models: [
				{
					id: "artist",
					name: "Artist",
					providerId: "custom-media",
					operation: "image-generation",
					modalities: { input: ["text"], output: ["image"] },
				},
			],
			modelOperationCapabilities: [
				{
					operation: "image-generation",
					inputModalities: ["text"],
					outputModalities: ["image"],
				},
			],
		} satisfies GatewayProviderManifest;

		expect(
			providerManifestSupportsModelOperation(manifest, manifest.models[0]),
		).toBe(true);
	});
});
