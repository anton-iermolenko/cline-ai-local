import {
	COMPACTION_MODEL_PROFILE_ID,
	type LocalInferenceSettings,
} from "@cline/shared";

/** These counters accept typed Messages controls, not arbitrary template kwargs. */
export function normalizeCountedMessagesRequest(
	body: Record<string, unknown>,
	engine: "seppia" | "omlx" | "anthropic-compatible",
	settings: LocalInferenceSettings,
): Record<string, unknown> {
	const out = { ...body };
	const supplied =
		out.max_completion_tokens ?? out.max_tokens ?? settings.maxOutputTokens;
	if (typeof supplied === "number")
		out.max_tokens = Math.min(supplied, settings.maxOutputTokens ?? supplied);
	delete out.max_completion_tokens;
	// SDK defaults must not override an unknown local model's thinking default.
	delete out.thinking;
	delete out.reasoning_effort;
	const format =
		engine === "anthropic-compatible"
			? (settings.reasoningFormat ?? "thinking")
			: "thinking";
	if (engine === "anthropic-compatible") {
		delete out.reasoning;
		if (out.output_config && typeof out.output_config === "object") {
			const outputConfig = {
				...(out.output_config as Record<string, unknown>),
			};
			delete outputConfig.effort;
			if (Object.keys(outputConfig).length) out.output_config = outputConfig;
			else delete out.output_config;
		}
	}
	const kwargs = {
		...((out.chat_template_kwargs as Record<string, unknown>) ?? {}),
	};
	// Compaction's shared serializer may already have supplied this toggle.
	const templateThinking = kwargs.enable_thinking;
	delete kwargs.enable_thinking;
	delete kwargs.reasoning_effort;
	if (Object.keys(kwargs).length)
		throw new Error(
			`${engine} counted Messages does not support per-request chat template overrides`,
		);
	delete out.chat_template_kwargs;

	const locked = settings.profileId === COMPACTION_MODEL_PROFILE_ID;
	const effort = settings.reasoningEffort;
	const enabled = locked
		? false
		: (settings.thinking ??
			(effort === "none" ||
			effort === "off" ||
			settings.thinkingBudgetTokens === 0
				? false
				: typeof templateThinking === "boolean"
					? templateThinking
					: undefined));
	if (format !== "none" && (locked || settings.supportsReasoning !== false)) {
		const budget =
			enabled === false || format === "reasoning-effort"
				? 0
				: settings.thinkingBudgetTokens;
		if (
			engine === "anthropic-compatible" &&
			budget &&
			effort &&
			!["none", "off"].includes(effort)
		)
			throw new Error(
				"Choose either a thinking token budget or a reasoning effort; sending both can override the budget",
			);
		if (
			budget &&
			typeof out.max_tokens === "number" &&
			budget >= out.max_tokens
		)
			throw new Error(
				"Thinking budget must leave room within the total output allowance",
			);
		if (enabled === false) out.thinking = { type: "disabled" };
		else if (budget) out.thinking = { type: "enabled", budget_tokens: budget };
		else if (enabled === true) out.thinking = { type: "adaptive" };
		if (enabled !== false && effort && !["none", "off"].includes(effort)) {
			if (engine === "seppia")
				throw new Error(
					"Seppia Messages supports thinking on/off and a budget, not reasoning effort",
				);
			out.output_config = { ...((out.output_config as object) ?? {}), effort };
		}
	}
	// Generic Messages endpoints and oMLX expose the standard Anthropic samplers.
	const sampling = {
		temperature: "temperature",
		topP: "top_p",
		topK: "top_k",
		minP: "min_p",
		presencePenalty: "presence_penalty",
		frequencyPenalty: "frequency_penalty",
		repeatPenalty: "repeat_penalty",
	} as const;
	for (const [key, wire] of Object.entries(sampling)) {
		const value = settings[key as keyof typeof sampling];
		if (engine !== "seppia" && !["temperature", "topP", "topK"].includes(key)) {
			if (value !== undefined || out[wire] !== undefined)
				throw new Error(
					`${engine === "omlx" ? "oMLX" : "Anthropic-compatible"} Messages does not support ${wire}; configure it on the server instead`,
				);
		} else if (value !== undefined) out[wire] = value;
	}
	return out;
}
