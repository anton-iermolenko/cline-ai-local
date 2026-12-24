import type {
	GatewayProviderContext,
	GatewayStreamRequest,
	LocalInferenceSettings,
} from "@cline/shared";
import { DEFAULT_GATEWAY_MAX_OUTPUT_TOKENS } from "../gateway";
import { isPositiveFiniteNumber } from "../utils";

// OpenRouter separates total output limits (`max_tokens` / `max_output_tokens`)
// from `reasoning.max_tokens`, which caps only the reasoning-token portion.
// Sources:
// - https://openrouter.ai/docs/api/reference/parameters
// - https://openrouter.ai/docs/api/reference/responses/reasoning
const OPENROUTER_REASONING_BUDGET_FRACTION = 0.6;

/** Explicit compatible-endpoint contract; never inferred from a model or host. */
export function encodeCompatibleNestedReasoning(
	settings: LocalInferenceSettings,
	maxOutputTokens: unknown,
): Record<string, unknown> | undefined {
	if (
		settings.thinking === false ||
		settings.thinkingBudgetTokens === 0 ||
		settings.reasoningEffort === "none" ||
		settings.reasoningEffort === "off"
	)
		return { enabled: false };
	if (settings.thinkingBudgetTokens !== undefined) {
		if (settings.reasoningEffort !== undefined)
			throw new Error(
				"Choose either a thinking token budget or a reasoning effort; sending both can override the budget",
			);
		if (
			typeof maxOutputTokens === "number" &&
			settings.thinkingBudgetTokens >= maxOutputTokens
		)
			throw new Error(
				"Thinking budget must leave room within the total output allowance",
			);
		return { enabled: true, max_tokens: settings.thinkingBudgetTokens };
	}
	if (settings.reasoningEffort !== undefined)
		return { effort: settings.reasoningEffort };
	return settings.thinking === true ? { enabled: true } : undefined;
}

export function hasReasoningControls(
	reasoning: GatewayStreamRequest["reasoning"],
): boolean {
	return (
		reasoning?.enabled !== undefined ||
		typeof reasoning?.budgetTokens === "number"
	);
}

function resolveOpenRouterReasoningMaxTokens(
	request: GatewayStreamRequest,
	context?: GatewayProviderContext,
): number {
	const outputMaxTokens = isPositiveFiniteNumber(request.maxTokens)
		? request.maxTokens
		: isPositiveFiniteNumber(context?.model.maxOutputTokens)
			? context.model.maxOutputTokens
			: DEFAULT_GATEWAY_MAX_OUTPUT_TOKENS;
	return Math.max(
		1,
		Math.floor(outputMaxTokens * OPENROUTER_REASONING_BUDGET_FRACTION),
	);
}

export function buildOpenRouterReasoningOptions(
	request: GatewayStreamRequest,
	context?: GatewayProviderContext,
): Record<string, unknown> | undefined {
	const reasoning = request.reasoning;
	if (!hasReasoningControls(reasoning)) {
		return undefined;
	}

	if (reasoning?.enabled === false) {
		return { effort: "none" };
	}

	// AI SDK `maxOutputTokens` still caps the whole response. This provider option
	// reserves room within that response by capping OpenRouter reasoning tokens.
	// Preserve explicit reasoning budgets when present; otherwise derive the cap
	// from the resolved request budget, model catalog output limit, or default.
	if (typeof reasoning?.budgetTokens === "number") {
		return { max_tokens: reasoning.budgetTokens };
	}

	if (reasoning?.enabled === true) {
		return {
			enabled: true,
			max_tokens: resolveOpenRouterReasoningMaxTokens(request, context),
		};
	}

	return undefined;
}
