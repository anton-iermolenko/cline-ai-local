import type { GatewayProviderManifest } from "@cline/shared";
import { describe, expect, it } from "vitest";
import {
	providerManifestSupportsModelTool,
	providerOffersModelTool,
	supportsModelTool,
} from "./model-tools";

describe("supportsModelTool", () => {
	it("normalizes aliases before resolving support", () => {
		expect(
			supportsModelTool(
				{ providerId: "openai-compatible", modelId: "custom" },
				"web_search",
			),
		).toBe(false);
		// "openai" is an alias for "openai-compatible", not native OpenAI.
		expect(supportsModelTool({ providerId: "openai" }, "web_search")).toBe(
			false,
		);
	});

	it("does not advertise native model tools for kept local providers", () => {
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
			expect(providerOffersModelTool(providerId, "web_search")).toBe(false);
			expect(providerOffersModelTool(providerId, "image_generation")).toBe(
				false,
			);
		}
		expect(
			supportsModelTool({ providerId: "anthropic" }, "web_search"),
		).toBe(false);
	});

	it("resolves custom provider support from manifest metadata", () => {
		const manifest = {
			id: "custom",
			name: "Custom",
			defaultModelId: "alpha",
			models: [{ id: "alpha", name: "Alpha", providerId: "custom" }],
			modelToolCapabilities: [{ name: "web_search" }],
		} satisfies GatewayProviderManifest;

		expect(
			providerManifestSupportsModelTool(manifest, "alpha", "web_search"),
		).toBe(true);
	});

	it("falls back to the manifest default model when no model id is given", () => {
		const manifest = {
			id: "custom",
			name: "Custom",
			defaultModelId: "excluded",
			models: [
				{ id: "excluded", name: "Excluded", providerId: "custom" },
				{ id: "allowed", name: "Allowed", providerId: "custom" },
			],
			modelToolCapabilities: [
				{
					name: "web_search",
					excludeRoutes: [{ matcher: "model-id", modelId: "excluded" }],
				},
			],
		} satisfies GatewayProviderManifest;

		expect(
			providerManifestSupportsModelTool(manifest, undefined, "web_search"),
		).toBe(false);
		expect(
			providerManifestSupportsModelTool(manifest, "allowed", "web_search"),
		).toBe(true);
	});
});
