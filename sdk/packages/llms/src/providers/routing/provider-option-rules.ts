import { OLLAMA_DEFAULT_CONTEXT_WINDOW } from "../builtins";
import { buildOpenAINativeProviderOptions } from "./generic-compatible";
import type {
	MatchedProviderOptionRule,
	ProviderOptionBuildInput,
	ProviderOptionMatchInput,
	ProviderOptionRule,
	ProviderOptionSuppression,
} from "./provider-options-types";
import { buildProviderAndAliasPatch, type ProviderOptionsPatch } from "./utils";

const openAiAdapterRule: ProviderOptionRule = {
	id: "adapter.openai",
	phase: "adapter",
	description:
		"OpenAI adapter targets the AI SDK openai bucket, not provider-id buckets.",
	applies: (input) => input.target === "openai",
	build: (input) => ({
		openai: {
			strictJsonSchema: false,
			...(["openai", "openai-compatible"].includes(input.request.providerId)
				? buildOpenAINativeProviderOptions()
				: {}),
		},
	}),
};

const genericProviderFanoutRule: ProviderOptionRule = {
	id: "provider.generic-fanout",
	phase: "provider-fanout",
	description:
		"Default OpenAI-compatible providers receive provider-id and camelCase alias buckets.",
	applies: (input) => input.target !== "openai",
	build: (input) =>
		input.suppressions.genericFanout
			? undefined
			: buildProviderAndAliasPatch({
					providerId: input.request.providerId,
					providerOptionsKey: input.providerOptionsKey,
					bucketOptions: input.compatibleOptions,
				}),
};

const ollamaNativeOptionsRule: ProviderOptionRule = {
	id: "provider.ollama.native-options",
	phase: "provider-reasoning",
	description:
		"Ollama receives only its context window through native provider options; reasoning is top-level.",
	applies: (input) => input.target === "ollama",
	suppresses: { genericThinking: true },
	build: (input) => {
		const contextWindow =
			input.context.model.contextWindow ??
			input.context.model.maxInputTokens ??
			OLLAMA_DEFAULT_CONTEXT_WINDOW;
		const numCtx =
			typeof contextWindow === "number" &&
			Number.isFinite(contextWindow) &&
			contextWindow > 0
				? Math.floor(contextWindow)
				: OLLAMA_DEFAULT_CONTEXT_WINDOW;
		const bucketOptions = {
			options: { num_ctx: numCtx },
		};
		return {
			ollama: bucketOptions,
		};
	},
};

export const PROVIDER_OPTION_RULES: ReadonlyArray<ProviderOptionRule> = [
	openAiAdapterRule,
	genericProviderFanoutRule,
	ollamaNativeOptionsRule,
];

export function matchProviderOptionRules(
	rules: ReadonlyArray<ProviderOptionRule>,
	input: ProviderOptionMatchInput,
): Array<MatchedProviderOptionRule> {
	const matched: Array<MatchedProviderOptionRule> = [];
	for (const rule of rules) {
		if (rule.applies(input)) {
			matched.push({ rule });
		}
	}
	return matched;
}

export function resolveProviderOptionSuppressions(
	matchedRules: ReadonlyArray<MatchedProviderOptionRule>,
): ProviderOptionSuppression {
	return matchedRules.reduce<ProviderOptionSuppression>((result, { rule }) => {
		if (!rule.suppresses) return result;
		return {
			genericThinking:
				result.genericThinking || rule.suppresses.genericThinking || undefined,
			genericFanout:
				result.genericFanout || rule.suppresses.genericFanout || undefined,
		};
	}, {});
}

export function buildProviderOptionRulePatches(
	matchedRules: ReadonlyArray<MatchedProviderOptionRule>,
	input: ProviderOptionBuildInput,
): Array<ProviderOptionsPatch | undefined> {
	return matchedRules.map(({ rule }) => rule.build(input));
}
