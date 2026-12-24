import { createHash } from "node:crypto";
import {
	COMPACTION_MODEL_PROFILE_ID,
	DEFAULT_COMPACTION_BUFFER_TOKENS,
	DEFAULT_NATIVE_COMPACTION_BUFFER_TOKENS,
	hasLocalInferenceTokenCounter,
	type LocalInferenceEngine,
	type LocalInferenceSettings,
	localInferenceUrl,
	type RequestInputTokenCount,
	resolveLocalInferenceInputTokens,
	resolveLocalInferenceSettings,
	resolveLocalModelBudget,
} from "@cline/shared";
import { normalizeCountedMessagesRequest } from "./local-messages";
import { encodeCompatibleNestedReasoning } from "./routing/reasoning-codecs";

export interface NativeCountOptions {
	continueAssistantMessage?: boolean;
	engine: LocalInferenceEngine;
	baseUrl: string;
	settings: LocalInferenceSettings;
	timeoutMs?: number;
}

/** A single codec is used by the real transport and its count-only transport. */
export function normalizeLocalInferenceRequest(
	body: Record<string, unknown>,
	engine: LocalInferenceEngine,
	settings: LocalInferenceSettings,
	continueAssistantMessage = false,
): Record<string, unknown> {
	settings = resolveLocalInferenceSettings({
		...settings,
		inputTokenCounting: hasLocalInferenceTokenCounter(engine, settings),
	});
	resolveLocalModelBudget(settings);
	if (
		engine === "seppia" ||
		engine === "omlx" ||
		engine === "anthropic-compatible"
	)
		return normalizeCountedMessagesRequest(body, engine, settings);
	if (engine === "ollama") return normalizeOllamaRequest(body, settings);
	const out = { ...body };
	if (engine === "ninfer") delete out.thinking;
	if (engine === "qengine") {
		// Count and generate the same native Messages payload. Server loop recovery
		// can rewrite the prompt only during generation; Cline owns that recovery.
		out.loop_guard = false;
		// Native controls below own reasoning; avoid conflicting Anthropic SDK defaults.
		delete out.thinking;
	}
	if (continueAssistantMessage) {
		const messages = out.messages as
			| { role?: string; content?: unknown }[]
			| undefined;
		const last = messages?.at(-1);
		if (
			engine !== "vllm" ||
			last?.role !== "assistant" ||
			typeof last.content !== "string" ||
			!last.content
		)
			throw new Error(
				"Assistant continuation requires an intact final assistant text prefix on native vLLM",
			);
		out.continue_final_message = true;
		out.add_generation_prompt = false;
	}

	const kwargs = {
		...((body.chat_template_kwargs as Record<string, unknown>) ?? {}),
	};
	for (const [key, wire] of Object.entries({
		temperature: "temperature",
		topP: "top_p",
		topK: "top_k",
		minP: "min_p",
		presencePenalty: "presence_penalty",
		frequencyPenalty: "frequency_penalty",
		repeatPenalty: engine === "vllm" ? "repetition_penalty" : "repeat_penalty",
	})) {
		if (
			["qengine", "ninfer", "seppia", "omlx"].includes(engine ?? "") &&
			key === "repeatPenalty"
		)
			continue;
		const value = settings[key as keyof LocalInferenceSettings];
		if (value !== undefined && out[wire] === undefined) out[wire] = value;
	}
	const supplied =
		out.max_completion_tokens ?? out.max_tokens ?? settings.maxOutputTokens;
	if (typeof supplied === "number")
		out.max_tokens = Math.min(supplied, settings.maxOutputTokens ?? supplied);
	delete out.max_completion_tokens;
	const generic = ["lmstudio", "litellm", "openai-compatible"].includes(engine);
	const format =
		settings.reasoningFormat ??
		(engine === "litellm" ? "thinking" : "chat-template");
	if (settings.supportsReasoning === false || (generic && format === "none")) {
		// Keep stored controls recoverable without sending unsupported parameters.
		delete out.thinking;
		delete out.reasoning_effort;
		delete out.reasoning;
		delete out.thinking_token_budget;
		delete out.thinking_budget;
		delete out.reasoning_budget_tokens;
		delete kwargs.enable_thinking;
		delete kwargs.reasoning_effort;
	} else if (generic && format === "reasoning-max-tokens") {
		delete out.thinking;
		delete out.reasoning_effort;
		delete out.thinking_token_budget;
		delete out.thinking_budget;
		delete out.reasoning_budget_tokens;
		delete kwargs.enable_thinking;
		delete kwargs.reasoning_effort;
		delete out.reasoning;
		const reasoning = encodeCompatibleNestedReasoning(settings, out.max_tokens);
		if (reasoning) out.reasoning = reasoning;
	} else {
		const effort =
			settings.reasoningEffort ??
			(settings.thinking === true && out.reasoning_effort === "none"
				? undefined
				: out.reasoning_effort);
		const enabled =
			settings.thinking ??
			(effort === "none" || settings.thinkingBudgetTokens === 0
				? false
				: undefined);
		if (enabled !== undefined && (!generic || format === "chat-template"))
			kwargs.enable_thinking = enabled;
		if (effort !== undefined) {
			out.reasoning_effort = enabled === false ? "none" : effort;
			// vLLM merges this field during chat inference; tokenize has no top-level effort.
			if (!generic || format === "chat-template")
				kwargs.reasoning_effort = out.reasoning_effort;
		}
		if (enabled === false) {
			out.reasoning_effort = "none";
			if (!generic || format === "chat-template")
				kwargs.reasoning_effort = "none";
		}
		if (
			generic &&
			format === "thinking" &&
			enabled === true &&
			settings.thinkingBudgetTokens === undefined
		)
			throw new Error(
				"Thinking-object format requires a positive token budget to enable thinking",
			);
		if (
			generic &&
			format === "reasoning-effort" &&
			enabled === true &&
			effort === undefined
		)
			throw new Error(
				"Choose a supported reasoning effort to enable thinking on this server",
			);
		if (settings.thinkingBudgetTokens !== undefined || enabled === false) {
			const budget = enabled === false ? 0 : settings.thinkingBudgetTokens!;
			if (
				typeof out.max_tokens === "number" &&
				budget >= out.max_tokens &&
				budget > 0
			)
				throw new Error(
					"Thinking budget must leave room within the total output allowance",
				);
			if (engine === "ninfer") {
				if (budget > 0) {
					if (budget < 1024)
						throw new Error(
							"ninfer-all Messages thinking budget must be at least 1,024 tokens",
						);
					out.thinking = { type: "enabled", budget_tokens: budget };
				} else out.thinking = { type: "disabled" };
			} else if (generic) {
				if (format === "thinking")
					out.thinking =
						enabled === false
							? { type: "disabled" }
							: { type: "enabled", budget_tokens: budget };
				else if (
					settings.thinkingBudgetField &&
					settings.thinkingBudgetField !== "none"
				)
					out[settings.thinkingBudgetField] = budget;
				else if (budget > 0)
					throw new Error(
						"Select a supported provider thinking budget field before setting a token budget",
					);
			} else
				out[
					engine === "qengine"
						? "thinking_budget"
						: engine === "vllm"
							? "thinking_token_budget"
							: "reasoning_budget_tokens"
				] = budget;
		}
	}
	if (engine === "ninfer") {
		delete out.reasoning_effort;
		if (settings.thinking === false) out.thinking = { type: "disabled" };
		if (settings.preserveThinking !== undefined)
			kwargs.preserve_thinking = settings.preserveThinking;
	}
	if (generic && format === "thinking") delete out.reasoning_effort;
	if (
		settings.profileId === COMPACTION_MODEL_PROFILE_ID &&
		(!generic || format === "chat-template")
	)
		kwargs.enable_thinking = false;
	if (Object.keys(kwargs).length) out.chat_template_kwargs = kwargs;
	else delete out.chat_template_kwargs;
	if (engine === "vllm" && Array.isArray(out.tools) && out.tools.length === 0) {
		if (out.tool_choice && out.tool_choice !== "none")
			throw new Error("Tool choice requires nonempty tools");
		delete out.tools;
	}
	if (
		["truncate_prompt_tokens", "kv_transfer_params", "ec_transfer_params"].some(
			(key) => out[key] != null,
		)
	)
		throw new Error(
			"Prompt truncation and transferred prompt inputs are unsupported by native preflight counting",
		);
	return out;
}

export function nativeCountingEnabled(options: NativeCountOptions): boolean {
	return hasLocalInferenceTokenCounter(options.engine, options.settings);
}

/** Native controls still apply when a deployment declares no counting API. */
export function createLocalInferenceFetch(
	delegate: typeof fetch,
	options: NativeCountOptions,
): typeof fetch {
	return (async (input, init) => {
		const request =
			input instanceof Request
				? new Request(input, init)
				: new Request(String(input), init);
		if (
			!new URL(request.url).pathname.endsWith(
				[
					"qengine",
					"ninfer",
					"seppia",
					"omlx",
					"anthropic-compatible",
				].includes(options.engine ?? "")
					? "/messages"
					: options.engine === "ollama"
						? "/chat"
						: "/chat/completions",
			)
		)
			return delegate(input, init);
		const body = normalizeLocalInferenceRequest(
			(await request.json()) as Record<string, unknown>,
			options.engine,
			options.settings,
			options.continueAssistantMessage,
		);
		return delegate(new Request(request, { body: JSON.stringify(body) }));
	}) as typeof fetch;
}

function integer(value: unknown, name: string, minimum = 1): number {
	if (!Number.isSafeInteger(value) || (value as number) < minimum)
		throw new Error(`Native counter returned invalid ${name}`);
	return value as number;
}

export async function countLocalInferenceRequest(
	fetcher: typeof fetch,
	body: Record<string, unknown>,
	headers: Headers,
	signal: AbortSignal,
	options: NativeCountOptions,
): Promise<RequestInputTokenCount> {
	signal = AbortSignal.any([
		signal,
		AbortSignal.timeout(options.timeoutMs ?? 900000),
	]);
	signal.throwIfAborted();
	const { engine } = options;
	const settings = resolveLocalInferenceSettings(options.settings);
	resolveLocalModelBudget(settings);
	const countBody =
		engine === "vllm"
			? Object.fromEntries(
					Object.entries(body).filter(([key]) =>
						[
							"model",
							"messages",
							"tools",
							"add_generation_prompt",
							"continue_final_message",
							"add_special_tokens",
							"chat_template",
							"chat_template_kwargs",
							"media_io_kwargs",
							"mm_processor_kwargs",
						].includes(key),
					),
				)
			: body;
	if (engine === "vllm")
		countBody.messages = (body.messages as Record<string, unknown>[]).map(
			(message) => {
				const { reasoning_content, ...rest } = message;
				return reasoning_content !== undefined && rest.reasoning === undefined
					? { ...rest, reasoning: reasoning_content }
					: message;
			},
		);
	const route =
		engine === "litellm"
			? "/utils/token_counter"
			: ["qengine", "ninfer", "seppia", "omlx"].includes(engine ?? "")
				? "/v1/messages/count_tokens"
				: engine === "vllm"
					? "/tokenize"
					: "/v1/chat/completions/input_tokens";
	const response = await fetcher(localInferenceUrl(options.baseUrl, route), {
		method: "POST",
		headers,
		body: JSON.stringify(countBody),
		signal,
	});
	if (!response.ok) {
		let detail = await response.text().catch(() => "");
		try {
			const error = JSON.parse(detail) as {
				error?: string | { message?: unknown };
				message?: unknown;
				detail?: unknown;
			};
			const message =
				typeof error.error === "string"
					? error.error
					: (error.error?.message ?? error.message ?? error.detail);
			if (typeof message === "string") detail = message;
		} catch {
			// Proxies and older servers can return plain-text errors.
		}
		detail = detail.trim().slice(0, 1500);
		throw new Error(
			`Declared ${engine} input counter failed (HTTP ${response.status}); request was not sent${detail ? `: ${detail}` : ""}`,
		);
	}
	const text = await response.text();
	signal.throwIfAborted();
	if (text.length > 16 * 1024 * 1024)
		throw new Error("Native counter response is too large");
	const raw = JSON.parse(text) as Record<string, unknown>;
	const inputTokens = integer(
		raw[
			engine === "vllm"
				? "count"
				: engine === "litellm"
					? "total_tokens"
					: "input_tokens"
		],
		"input tokens",
		0,
	);
	if (
		engine === "vllm" &&
		(!Array.isArray(raw.tokens) ||
			raw.tokens.length !== inputTokens ||
			raw.tokens.some((t) => !Number.isSafeInteger(t) || t < 0))
	)
		throw new Error("Native counter returned invalid token IDs");
	let liveContext =
		(engine === "litellm" ? settings.contextWindow : undefined) ??
		raw.max_model_len ??
		raw.context_window ??
		raw.contextWindow;
	let serverInputLimit: number | undefined;
	if (
		(engine === "llama.cpp" ||
			["qengine", "ninfer", "seppia", "omlx"].includes(engine ?? "")) &&
		liveContext === undefined
	) {
		const catalog = await fetcher(
			localInferenceUrl(options.baseUrl, "/v1/models"),
			{ headers, signal },
		);
		if (!catalog.ok)
			throw new Error("Cannot verify native model context capacity");
		const catalogText = await catalog.text();
		signal.throwIfAborted();
		if (catalogText.length > 8 * 1024 * 1024)
			throw new Error("Model catalog is too large");
		const listing = JSON.parse(catalogText) as {
			data?: Record<string, unknown>[];
		};
		const model = listing.data?.find((m) => m.id === body.model);
		if (["qengine", "ninfer", "seppia", "omlx"].includes(engine ?? "")) {
			liveContext = model?.max_model_len;
			if (model?.max_prompt_tokens != null)
				serverInputLimit = integer(model.max_prompt_tokens, "prompt capacity");
		}
		const meta = model?.meta as Record<string, unknown> | undefined;
		const args = (model?.status as { args?: string[] })?.args ?? [];
		const arg = (key: string) =>
			args.includes(key) ? Number(args[args.indexOf(key) + 1]) : undefined;
		// Catalog context may be a per-model total; reject ambiguous parallel slots.
		if (arg("--parallel") !== undefined && arg("--parallel") !== 1)
			throw new Error("Cannot verify single-slot native context capacity");
		liveContext ??= meta?.n_ctx ?? model?.context_window ?? arg("--ctx-size");
		const slot = arg("--kv-unified-per-slot");
		if (slot && typeof liveContext === "number")
			liveContext = Math.min(slot, liveContext);
	}
	const contextWindow = Math.min(
		integer(liveContext, "context capacity"),
		settings.contextWindow ?? Infinity,
	);
	const maxOutputTokens = integer(body.max_tokens, "output allowance");
	const serverBoundaryTokens = 1;
	const maxInputTokens = integer(
		resolveLocalInferenceInputTokens({
			contextWindow,
			maxOutputTokens,
			nativeCounting: true,
			maxInputTokens: serverInputLimit,
		}),
		"input allowance",
	);
	const digest = (value: unknown) =>
		createHash("sha256").update(JSON.stringify(value)).digest("hex");
	return {
		inputTokens,
		source: engine === "litellm" ? "bounded" : "tokenized",
		fingerprint: digest(countBody),
		budgetRevision: digest({
			engine,
			model: body.model,
			contextWindow,
			maxOutputTokens,
			maxInputTokens,
			revision: raw.budget_revision ?? raw.model_revision,
			settings,
		}),
		contextWindow,
		maxInputTokens,
		maxOutputTokens,
		compactionBufferTokens:
			settings.compaction?.bufferTokens ??
			(engine === "litellm"
				? DEFAULT_COMPACTION_BUFFER_TOKENS
				: DEFAULT_NATIVE_COMPACTION_BUFFER_TOKENS),
		serverBoundaryTokens,
	};
}

/** Ollama's options object is independent of the OpenAI sampler fields. */
function normalizeOllamaRequest(
	body: Record<string, unknown>,
	settings: LocalInferenceSettings,
): Record<string, unknown> {
	const out = { ...body };
	const options = { ...((body.options as Record<string, unknown>) ?? {}) };
	for (const [key, wire] of Object.entries({
		contextWindow: "num_ctx",
		maxOutputTokens: "num_predict",
		temperature: "temperature",
		topP: "top_p",
		topK: "top_k",
		minP: "min_p",
		repeatPenalty: "repeat_penalty",
		presencePenalty: "presence_penalty",
		frequencyPenalty: "frequency_penalty",
	})) {
		const value = settings[key as keyof LocalInferenceSettings];
		if (value !== undefined) options[wire] = value;
	}
	if (settings.supportsReasoning !== false) {
		if (
			settings.thinking === false ||
			settings.reasoningEffort === "none" ||
			settings.thinkingBudgetTokens === 0
		)
			out.think = false;
		else if (settings.reasoningEffort) out.think = settings.reasoningEffort;
		else if (settings.thinking !== undefined) out.think = settings.thinking;
		if (settings.thinkingBudgetTokens && settings.thinking !== false)
			throw new Error(
				"Ollama does not expose a thinking token budget; use thinking or reasoning effort",
			);
	} else delete out.think;
	return { ...out, options };
}
