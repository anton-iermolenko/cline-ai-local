import { createAnthropic } from "@ai-sdk/anthropic";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import type {
	GatewayProviderContext,
	GatewayResolvedProviderConfig,
} from "@cline/shared";
import { wrapLanguageModel } from "ai";
import { resolveApiKey } from "../http";
import {
	createMiniMaxThinkingFetch,
	miniMaxThinkingDisabledMiddleware,
} from "./minimax-thinking";
import { qengineReasoningReplayMiddleware } from "./qengine-reasoning";
import type { ProviderFactoryResult } from "./types";

export async function createAnthropicProviderModule(
	config: GatewayResolvedProviderConfig,
	context: GatewayProviderContext,
): Promise<ProviderFactoryResult> {
	const resolvedApiKey = await resolveApiKey(config);
	const apiKey =
		resolvedApiKey ??
		(context.provider.metadata?.apiKeyOptional ? "not-required" : undefined);
	const isMiniMax = context.provider.id === "minimax";
	const provider = createAnthropic({
		apiKey,
		baseURL: config.baseUrl,
		headers: {
			...(context.provider.metadata?.localInferenceEngine === "qengine" &&
			resolvedApiKey
				? { Authorization: `Bearer ${resolvedApiKey}` }
				: {}),
			...config.headers,
		},
		fetch: isMiniMax ? createMiniMaxThinkingFetch(config.fetch) : config.fetch,
		name: context.provider.id,
	});
	return {
		buildModelTools: (tools) => {
			const result: ReturnType<
				NonNullable<ProviderFactoryResult["buildModelTools"]>
			> = {};
			for (const tool of tools) {
				if (tool.name === "web_search") {
					result.web_search = {
						tool: provider.tools.webSearch_20250305({
							maxUses: tool.maxUses,
							allowedDomains: tool.allowedDomains,
							blockedDomains: tool.blockedDomains,
							userLocation: tool.userLocation
								? { type: "approximate", ...tool.userLocation }
								: undefined,
						}),
					};
				}
			}
			return result;
		},
		operations: {
			language: (modelId) => {
				const model = provider(modelId);
				if (context.provider.metadata?.localInferenceEngine === "qengine")
					return wrapLanguageModel({
						model: model as LanguageModelV4,
						middleware: qengineReasoningReplayMiddleware,
					});
				return isMiniMax
					? wrapLanguageModel({
							model: model as LanguageModelV4,
							middleware: miniMaxThinkingDisabledMiddleware,
						})
					: model;
			},
		},
	};
}
