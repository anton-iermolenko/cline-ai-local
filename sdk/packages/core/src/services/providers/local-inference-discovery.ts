import { createHash } from "node:crypto";
import type { ModelInfo, ProviderConfig } from "@cline/llms";
import {
	applyLocalModelProfile,
	type LocalInferenceSettings,
	LocalInferenceSettingsSchema,
	type LocalModelProfileId,
	localInferenceEngine,
	localInferenceUrl,
	resolveLocalInferenceInputTokens,
	resolveLocalInferenceSettings,
} from "@cline/shared";

const defaults = new Map<string, LocalInferenceSettings>();
export function localModelProfileKey(
	baseUrl: string | undefined,
	model: string,
): string {
	return JSON.stringify([
		createHash("sha256")
			.update(baseUrl?.replace(/\/+$/, "") ?? "")
			.digest("hex"),
		model,
	]);
}
export function getLocalModelDefaults(
	baseUrl: string | undefined,
	model: string,
	provider = "",
): LocalInferenceSettings | undefined {
	const value = defaults.get(provider + localModelProfileKey(baseUrl, model));
	return value
		? {
				...structuredClone(value),
				...(Object.keys(value).length
					? {
							userOverrides: [],
							serverDefaults: {
								contextWindow: value.contextWindow,
								maxOutputTokens: value.maxOutputTokens,
							},
						}
					: {}),
			}
		: undefined;
}
const positive = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0
		? value
		: undefined;
const record = (value: unknown): Record<string, unknown> =>
	value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};

/** Only values actually reported by the server are initialization defaults. */
export function parseLocalModelDefaults(
	value: unknown,
): LocalInferenceSettings {
	const raw = record(value),
		meta = record(raw.meta);
	const generation = record(
		raw.default_generation_settings ??
			meta.default_generation_settings ??
			raw.generation_config ??
			raw.sampling_defaults,
	);
	const params = { ...generation, ...record(generation.params) };
	const controls: Record<string, unknown> = {};
	const caps = record(raw.capabilities);
	const modalities = record(raw.modalities);
	const declared = Array.isArray(raw.capabilities)
		? raw.capabilities
		: undefined;
	const thinking = record(raw.thinking);
	const reasoning = record(caps.reasoning);
	const supportedParameters = Array.isArray(raw.supported_parameters)
		? raw.supported_parameters
		: [];
	if (supportedParameters.includes("tools")) controls.supportsTools = true;
	if (
		supportedParameters.some((value) =>
			["reasoning", "reasoning_effort", "thinking"].includes(String(value)),
		)
	)
		controls.supportsReasoning = true;
	if (Array.isArray(reasoning.allowed_options))
		controls.supportsReasoning = reasoning.allowed_options.some(
			(v) => v !== "off",
		);
	if (typeof reasoning.default === "string") {
		controls.thinking = reasoning.default !== "off";
		if (!["off", "on"].includes(reasoning.default))
			controls.reasoningEffort = reasoning.default;
	}
	const facts = record(raw.model_info);
	const thinkingDefault = thinking.default;
	if (typeof thinkingDefault === "boolean") controls.thinking = thinkingDefault;
	if (typeof thinkingDefault === "string") {
		controls.reasoningEffort = thinkingDefault;
		controls.thinking = true;
	}
	if (Array.isArray(thinking.values))
		controls.supportsReasoning = thinking.values.some((v) => v !== false);
	if (declared) {
		controls.supportsTools = declared.includes("tools");
		controls.supportsVision = declared.includes("vision");
		controls.supportsReasoning = declared.includes("thinking");
	}
	for (const [key, value] of Object.entries(facts))
		if (key.endsWith(".context_length") && positive(value))
			controls.contextWindow = value;
	if (typeof raw.parameters === "string") {
		for (const line of raw.parameters.split("\n")) {
			const match = line
				.trim()
				.match(
					/^(num_ctx|num_predict|temperature|top_p|top_k|min_p|repeat_penalty|presence_penalty|frequency_penalty)\s+(-?[\d.]+)$/,
				);
			if (match) params[match[1]] = Number(match[2]);
		}
	}
	if (positive(params.num_ctx)) controls.contextWindow = params.num_ctx;
	if (positive(params.num_predict))
		controls.maxOutputTokens = params.num_predict;
	for (const [key, value] of Object.entries({
		supportsVision: raw.supports_vision ?? caps.vision ?? modalities.vision,
		supportsTools:
			raw.supports_tools ??
			caps.function_calling ??
			caps.tools ??
			caps.trained_for_tool_use ??
			raw.supports_function_calling,
		supportsReasoning:
			raw.supports_reasoning ??
			caps.reasoning ??
			raw.supports_reasoning_content,
	}))
		if (typeof value === "boolean") controls[key] = value;
	const context = positive(
		raw.loaded_context_length ??
			raw.max_context_length ??
			raw.max_input_tokens ??
			raw.max_model_len ??
			raw.context_length ??
			raw.context_window ??
			meta.n_ctx ??
			generation.n_ctx,
	);
	if (context) controls.contextWindow = context;
	const mappings = {
		maxOutputTokens: "max_tokens",
		temperature: "temperature",
		topP: "top_p",
		topK: "top_k",
		minP: "min_p",
		repeatPenalty: "repeat_penalty",
		presencePenalty: "presence_penalty",
		frequencyPenalty: "frequency_penalty",
		thinkingBudgetTokens: "thinking_token_budget",
	};
	for (const [key, wire] of Object.entries(mappings))
		if (typeof params[wire] === "number") controls[key] = params[wire];
	const output = positive(
		raw.max_output_tokens ??
			raw.max_output_token_limit ??
			raw.max_tokens ??
			record(raw.top_provider).max_completion_tokens ??
			params.max_tokens ??
			params.n_predict ??
			params.num_predict,
	);
	if (output) controls.maxOutputTokens = output;
	else delete controls.maxOutputTokens;
	if (typeof params.repetition_penalty === "number")
		controls.repeatPenalty = params.repetition_penalty;
	if (typeof params.thinking_budget === "number")
		controls.thinkingBudgetTokens = params.thinking_budget;
	if (typeof params.reasoning_budget_tokens === "number")
		controls.thinkingBudgetTokens = params.reasoning_budget_tokens;
	if (typeof params.reasoning_effort === "string")
		controls.reasoningEffort = params.reasoning_effort;
	const kwargs = record(
		raw.chat_template_kwargs ?? params.chat_template_kwargs,
	);
	if (typeof params.enable_thinking === "boolean")
		controls.thinking = params.enable_thinking;
	if (typeof kwargs.preserve_thinking === "boolean")
		controls.preserveThinking = kwargs.preserve_thinking;
	if (typeof kwargs.enable_thinking === "boolean")
		controls.thinking = kwargs.enable_thinking;
	if (typeof kwargs.reasoning_effort === "string")
		controls.reasoningEffort = kwargs.reasoning_effort;
	if (typeof raw.input_token_counting === "boolean")
		controls.inputTokenCounting = raw.input_token_counting;
	// Parse fields independently: e.g. an unlimited n_predict=-1 must not discard
	// a perfectly usable context length or temperature reported alongside it.
	return Object.fromEntries(
		Object.entries(controls).filter(
			([key, value]) =>
				LocalInferenceSettingsSchema.safeParse({ [key]: value }).success,
		),
	) as LocalInferenceSettings;
}

export async function discoverLocalInferenceModels(
	config: ProviderConfig,
): Promise<Record<string, ModelInfo>> {
	if (!localInferenceEngine(config.providerId) || !config.baseUrl) return {};
	const fetcher = config.fetch ?? globalThis.fetch;
	const headers = {
		...config.headers,
		...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
		...(config.providerId === "anthropic-compatible"
			? {
					"anthropic-version": "2023-06-01",
					...(config.apiKey ? { "x-api-key": config.apiKey } : {}),
				}
			: {}),
	};
	const response = await fetcher(
		config.providerId === "ollama"
			? ollamaUrl(config.baseUrl, "/api/tags")
			: localInferenceUrl(config.baseUrl, "/v1/models"),
		{
			method: "GET",
			...(Object.keys(headers).length ? { headers } : {}),
			signal: AbortSignal.timeout(15000),
		},
	);
	if (!response.ok)
		throw new Error(`Model discovery failed (HTTP ${response.status})`);
	const raw = await response.text();
	if (raw.length > 8 * 1024 * 1024)
		throw new Error("Model catalog is too large");
	const listing = JSON.parse(raw) as {
		data?: unknown[];
		models?: Record<string, unknown>[];
	};
	const data = {
		data:
			config.providerId === "ollama"
				? listing.models?.map((m) => ({ ...m, id: m.name ?? m.model }))
				: listing.data,
	};
	if (!Array.isArray(data.data))
		throw new Error("Invalid native model catalog");
	const result: Record<string, ModelInfo> = Object.create(null);
	for (const value of data.data) {
		const entry = record(value);
		if (typeof entry.id !== "string" || !entry.id) continue;
		const settings = parseLocalModelDefaults(entry);
		if (
			!["vllm", "llamacpp", "qengine", "ninfer", "seppia", "omlx"].includes(
				config.providerId,
			)
		)
			settings.inputTokenCounting = false;
		if (config.providerId === "qengine") {
			settings.inputTokenCounting ??= true;
			settings.supportsTools ??= true;
		}
		if (Array.isArray(entry.input_modalities))
			settings.supportsVision ??= entry.input_modalities.includes("image");
		if (Array.isArray(record(entry.architecture).input_modalities))
			settings.supportsVision = (
				record(entry.architecture).input_modalities as unknown[]
			).includes("image");
		defaults.set(
			config.providerId + localModelProfileKey(config.baseUrl, entry.id),
			settings,
		);
		const capabilities: NonNullable<ModelInfo["capabilities"]> = ["streaming"];
		if (settings.supportsTools === true) capabilities.push("tools");
		if (settings.supportsVision === true) capabilities.push("images");
		if (settings.supportsReasoning === true) capabilities.push("reasoning");
		result[entry.id] = {
			id: entry.id,
			name: typeof entry.name === "string" ? entry.name : entry.id,
			contextWindow: settings.contextWindow,
			maxTokens: settings.maxOutputTokens,
			capabilities,
			metadata: { localInference: settings },
		};
	}
	// Bound process-local discovery state; saved profiles are persisted separately.
	while (defaults.size > 256) defaults.delete(defaults.keys().next().value!);
	return result;
}

/** Enrich a selected model from read-only metadata without loading it. */
export async function refreshLocalModelDefaults(
	config: ProviderConfig,
	model: string,
): Promise<void> {
	if (!config.baseUrl) return;
	const ollama = config.providerId === "ollama";
	const props =
		config.providerId === "llamacpp" || config.providerId === "ninfer";
	const lmstudio = config.providerId === "lmstudio";
	const litellm = config.providerId === "litellm";
	if (!ollama && !props && !lmstudio && !litellm) return;
	const url = new URL(
		ollama
			? ollamaUrl(config.baseUrl, "/api/show")
			: localInferenceUrl(
					config.baseUrl,
					lmstudio ? "/api/v1/models" : litellm ? "/model/info" : "/props",
				),
	);
	if (props) {
		url.searchParams.set("model", model);
		url.searchParams.set("autoload", "false");
	}
	if (litellm) url.searchParams.set("model", model);
	let response = await (config.fetch ?? globalThis.fetch)(url, {
		...(ollama ? { method: "POST", body: JSON.stringify({ model }) } : {}),
		headers: {
			"Content-Type": "application/json",
			...config.headers,
			...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
		},
		signal: AbortSignal.timeout(5000),
	});
	if (lmstudio && [404, 501].includes(response.status))
		response = await (config.fetch ?? globalThis.fetch)(
			localInferenceUrl(config.baseUrl, "/api/v0/models"),
			{
				headers: {
					...config.headers,
					...(config.apiKey
						? { Authorization: `Bearer ${config.apiKey}` }
						: {}),
				},
				signal: AbortSignal.timeout(5000),
			},
		);
	// Missing introspection is not a failed declared counter. Leave unknowns unset.
	if (
		response.status === 401 ||
		response.status === 403 ||
		response.status === 404 ||
		response.status === 409 ||
		response.status === 501 ||
		response.status === 503
	)
		return;
	if (!response.ok)
		throw new Error(
			`Selected model settings discovery failed (HTTP ${response.status})`,
		);
	const raw = await response.text();
	if (raw.length > 1024 * 1024)
		throw new Error("Model properties are too large");
	let value = JSON.parse(raw);
	if (lmstudio || litellm) {
		const entries = value.data ?? value.models;
		const entry = Array.isArray(entries)
			? entries.find(
					(m: Record<string, unknown>) =>
						m.id === model ||
						m.model_name === model ||
						m.key === model ||
						(Array.isArray(m.loaded_instances) &&
							m.loaded_instances.some((i) => record(i).id === model)),
				)
			: undefined;
		if (!entry) return;
		value = litellm ? { ...record(entry.model_info), ...entry } : entry;
		if (lmstudio && Array.isArray(entry.loaded_instances)) {
			const instances = entry.loaded_instances as Record<string, unknown>[];
			const instance =
				instances.find((i) => i.id === model) ??
				(instances.length === 1 ? instances[0] : undefined);
			if (instance)
				value = {
					...entry,
					loaded_context_length: record(instance.config).context_length,
				};
		}
	}
	const settings = parseLocalModelDefaults(value);
	if (ollama || lmstudio || litellm) settings.inputTokenCounting = false;
	defaults.set(
		config.providerId + localModelProfileKey(config.baseUrl, model),
		{
			...defaults.get(
				config.providerId + localModelProfileKey(config.baseUrl, model),
			),
			...settings,
		},
	);
}

/** Project one saved native profile into runtime model metadata. */
export function localInferenceModelInfo(
	model: string,
	settings: LocalInferenceSettings,
	previous?: ModelInfo,
): ModelInfo {
	settings = resolveLocalInferenceSettings(settings);
	const capabilities = new Set<NonNullable<ModelInfo["capabilities"]>[number]>(
		previous?.capabilities ?? ["streaming"],
	);
	for (const [flag, capability] of [
		["supportsVision", "images"],
		["supportsTools", "tools"],
		["supportsReasoning", "reasoning"],
	] as const) {
		if (settings[flag] === true) capabilities.add(capability);
		if (settings[flag] === false) capabilities.delete(capability);
	}
	return {
		...previous,
		id: model,
		contextWindow: settings.contextWindow,
		maxInputTokens: resolveLocalInferenceInputTokens({
			contextWindow: settings.contextWindow,
			maxOutputTokens: settings.maxOutputTokens,
			nativeCounting: settings.inputTokenCounting !== false,
		}),
		maxTokens: settings.maxOutputTokens,
		capabilities: [...capabilities],
		metadata: { ...previous?.metadata, localInference: settings },
	};
}

/** Project a saved slot without changing the provider's active chat selection. */
export function localModelProfileConfig(
	config: ProviderConfig,
	settings: LocalInferenceSettings,
	profileId: LocalModelProfileId,
): ProviderConfig {
	const previous = config.modelInfo ?? config.knownModels?.[config.modelId];
	const local = resolveLocalInferenceSettings(
		applyLocalModelProfile(
			{
				...settings,
				contextWindow:
					settings.contextWindow ??
					settings.serverDefaults?.contextWindow ??
					previous?.contextWindow,
			},
			profileId,
		),
	);
	const modelInfo = localInferenceModelInfo(config.modelId, local, previous);
	return {
		...config,
		localInference: local,
		modelInfo,
		knownModels: { ...config.knownModels, [config.modelId]: modelInfo },
		maxOutputTokens: local.maxOutputTokens,
		maxInputTokens: modelInfo.maxInputTokens,
		temperature: local.temperature,
		thinking: local.thinking,
		thinkingBudgetTokens: local.thinkingBudgetTokens,
		reasoningEffort: undefined,
	};
}

function ollamaUrl(baseUrl: string, route: string): string {
	const url = new URL(baseUrl);
	url.pathname =
		url.pathname.replace(/\/+$/, "").replace(/\/(?:api|v1)$/, "") + route;
	url.search = "";
	url.hash = "";
	return url.toString();
}
