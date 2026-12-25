import type {
	GatewayModelDefinition,
	GatewayModelOperationCapability,
	GatewayProviderManifest,
	GatewayProviderMetadata,
	GatewayProviderSettings,
	JsonValue,
	ProviderCapability,
	ProviderConfigField,
} from "@cline/shared";
import { getGeneratedModelsForProvider } from "../catalog/catalog.generated-access";
import type {
	ModelCollection,
	ModelInfo,
	ProviderClient,
	ProviderInfo,
	ProviderProtocol,
} from "../catalog/types";
import type {
	BuiltinSpec,
	ProviderApiLine,
} from "./builtin-types";
import { BUILT_IN_PROVIDER, normalizeProviderId } from "./ids";
import { toGatewayModelCapabilities } from "./model-capabilities";
import {
	BUILTIN_MODEL_OPERATION_CAPABILITIES,
	BUILTIN_TRANSCRIPTION_TRANSPORTS,
} from "./model-operations";
import { resolveProviderModelCatalogKeys } from "./provider-keys";
import { GENERATED_PROVIDER_SPECS } from "./providers.generated";

export const OLLAMA_DEFAULT_CONTEXT_WINDOW = 32768;

export type {
	BuiltinSpec,
	ProviderApiLine,
	ProviderFamily,
} from "./builtin-types";

type BuiltinSpecOverride = Pick<BuiltinSpec, "id"> &
	Partial<Omit<BuiltinSpec, "id">>;

const API_KEY_FIELD: ProviderConfigField = {
	path: "apiKey",
	label: "API Key",
	type: "password",
	placeholder: "Enter API key...",
	description: "API key issued by the provider.",
	secret: true,
};

const BASE_URL_FIELD: ProviderConfigField = {
	path: "baseUrl",
	label: "Base URL",
	type: "url",
	placeholder: "https://...",
	description: "Base endpoint used for provider requests.",
};

function defaultConfigFieldsForSpec(
	spec: BuiltinSpec,
): readonly ProviderConfigField[] {
	const fields: ProviderConfigField[] = [];
	if (spec.apiKeyEnv?.length) {
		fields.push(API_KEY_FIELD);
	}
	if (spec.defaults?.baseUrl?.trim()) {
		fields.push(BASE_URL_FIELD);
	}
	return fields;
}

function cloneModels(
	models: Record<string, ModelInfo>,
): Record<string, ModelInfo> {
	return Object.fromEntries(
		Object.entries(models).map(([id, info]) => [id, { ...info }]),
	);
}

function uniqueCapabilities(
	capabilities: readonly ProviderCapability[] | undefined,
): ProviderCapability[] | undefined {
	if (!capabilities?.length) return undefined;
	return [...new Set(capabilities)];
}

function getProviderCapabilities(
	spec: BuiltinSpec,
): ProviderCapability[] | undefined {
	return uniqueCapabilities([
		...(spec.capabilities ?? []),
		...(spec.popular !== undefined ? (["popular"] as const) : []),
	]);
}

function getProviderMetadata(
	spec: BuiltinSpec,
): GatewayProviderMetadata | undefined {
	const configFields = spec.configFields ?? defaultConfigFieldsForSpec(spec);
	const metadata: GatewayProviderMetadata = {
		...spec.metadata,
		configFields,
	};
	if (spec.popular !== undefined) {
		metadata.popularRank = spec.popular;
	}
	return metadata;
}

function mergeDefaults(
	base: GatewayProviderSettings | undefined,
	override: GatewayProviderSettings | undefined,
): GatewayProviderSettings | undefined {
	if (!override) return base;
	if (!base) return override;
	return { ...base, ...override };
}

function mergeBuiltinSpec(
	base: BuiltinSpec | undefined,
	override: BuiltinSpecOverride,
): BuiltinSpec {
	const merged = {
		...base,
		...override,
		defaults: mergeDefaults(base?.defaults, override.defaults),
	};
	if (!merged.name || !merged.description || !merged.family) {
		throw new Error(
			`Builtin provider "${override.id}" is missing required provider metadata.`,
		);
	}
	return merged as BuiltinSpec;
}

function mergeBuiltinSpecs(
	generatedSpecs: readonly BuiltinSpec[],
	overrides: readonly BuiltinSpecOverride[],
): BuiltinSpec[] {
	const generatedById = new Map(
		generatedSpecs.map((spec) => [spec.id, spec] as const),
	);
	const overriddenIds = new Set<string>();
	const mergedOverrides = overrides.map((override) => {
		overriddenIds.add(override.id);
		return mergeBuiltinSpec(generatedById.get(override.id), override);
	});
	const generatedOnlySpecs = generatedSpecs.filter(
		(spec) => !overriddenIds.has(spec.id),
	);
	return [...mergedOverrides, ...generatedOnlySpecs].map((spec) => {
		const transcription = (
			BUILTIN_TRANSCRIPTION_TRANSPORTS as Readonly<
				Record<
					string,
					{ transport: GatewayProviderMetadata["transcriptionTransport"] }
				>
			>
		)[spec.id];
		return {
			...spec,
			modelOperationCapabilities:
				spec.modelOperationCapabilities ??
				BUILTIN_MODEL_OPERATION_CAPABILITIES[spec.id],
			metadata: transcription
				? {
						...spec.metadata,
						transcriptionTransport: transcription.transport,
					}
				: spec.metadata,
		};
	});
}

function generatedModels(providerId: string): Record<string, ModelInfo> {
	return cloneModels(getGeneratedModelsForProvider(providerId));
}

function fallbackModelInfo(id: string, spec?: BuiltinSpec): ModelInfo {
	const info: ModelInfo = { id, name: id };
	if (spec?.family === "openai-compatible") {
		info.contextWindow = 128_000;
		info.maxInputTokens = 128_000;
		info.capabilities = ["streaming", "tools", "images"];
	}
	return info;
}

function modelInfoToGateway(
	providerId: string,
	info: ModelInfo,
): GatewayModelDefinition {
	const metadata: Record<string, JsonValue | undefined> = {};
	if (info.family) metadata.family = info.family;
	if (info.pricing) metadata.pricing = info.pricing;
	if (info.status) metadata.status = info.status;
	if (info.releaseDate) metadata.releaseDate = info.releaseDate;
	if (typeof info.metadata?.reasoningDefaultOn === "boolean") {
		metadata.reasoningDefaultOn = info.metadata.reasoningDefaultOn;
	}
	if (info.metadata?.apiProtocol) {
		metadata.apiProtocol = info.metadata.apiProtocol;
	}
	return {
		id: info.id,
		name: info.name ?? info.id,
		providerId,
		description: info.description,
		contextWindow: info.contextWindow,
		maxInputTokens: info.maxInputTokens,
		maxOutputTokens: info.maxTokens,
		operation: info.operation,
		operationModes: info.operationModes,
		modalities: info.modalities,
		capabilities: toGatewayModelCapabilities(info.capabilities),
		reasoningOptions: info.reasoningOptions,
		metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
	};
}

function inferProtocol(spec: BuiltinSpec): ProviderProtocol {
	if (spec.client === "openai") return "openai-responses";
	switch (spec.family) {
		case "anthropic":
			return "anthropic";
		default:
			return "openai-chat";
	}
}

function inferClient(spec: BuiltinSpec): ProviderClient {
	if (spec.protocol === "openai-responses") return "openai";
	switch (spec.family) {
		case "anthropic":
			return "anthropic";
		case "ollama":
			return "ai-sdk-community";
		default:
			return "openai-compatible";
	}
}

const LOCAL_INFERENCE_SPECS: BuiltinSpecOverride[] = [
	...(
		[
			["vllm", "vLLM", "vllm"],
			["llamacpp", "llama.cpp", "llama.cpp"],
		] as const
	).map(([id, name, engine]) => ({
		id,
		name,
		family: "openai-compatible" as const,
		protocol: "openai-chat" as const,
		client: "openai-compatible" as const,
		description: `${name} native local inference server`,
		modelsSourceUrl: "/v1/models",
		allowsCustomModelIds: true,
		defaults: {
			baseUrl:
				id === "vllm" ? "http://localhost:8000/v1" : "http://localhost:8080/v1",
			timeoutMs: 900000,
		},
		metadata: { apiKeyOptional: true, localInferenceEngine: engine },
	})),
	...(
		[
			[
				"seppia",
				"Seppia",
				"http://localhost:8080/v1",
				"https://github.com/sfumato-ai/seppia",
			],
			[
				"omlx",
				"oMLX",
				"http://localhost:8000/v1",
				"https://github.com/jundot/omlx",
			],
		] as const
	).map(([id, name, baseUrl, docsUrl]) => ({
		id,
		name,
		docsUrl,
		family: "anthropic" as const,
		protocol: "anthropic" as const,
		client: "anthropic" as const,
		description: `${name} native Messages and full-request token counting`,
		modelsSourceUrl: "/v1/models",
		apiKeyEnv: [],
		defaults: { baseUrl, timeoutMs: 900000 },
		metadata: { apiKeyOptional: true, localInferenceEngine: id },
	})),
	{
		id: BUILT_IN_PROVIDER.NINFER_ALL,
		name: "ninfer-all",
		family: "anthropic",
		protocol: "anthropic",
		client: "anthropic",
		description:
			"ninfer-all native local inference and expanded token counting",
		docsUrl:
			"https://github.com/iamwavecut/ninfer-all/blob/master/docs/serving.md",
		modelsSourceUrl: "/v1/models",
		apiKeyEnv: [],
		defaults: { baseUrl: "http://localhost:8080/v1", timeoutMs: 900000 },
		metadata: { apiKeyOptional: true, localInferenceEngine: "ninfer" },
	},
	{
		id: BUILT_IN_PROVIDER.QENGINE,
		name: "QEngine",
		family: "anthropic",
		protocol: "anthropic",
		client: "anthropic",
		description: "QEngine native messages and token-counting API",
		docsUrl: "https://github.com/bpx03/QEngine/blob/main/docs/api.md",
		modelsSourceUrl: "/v1/models",
		apiKeyEnv: [],
		defaults: { baseUrl: "http://localhost:8080/v1", timeoutMs: 900000 },
		metadata: { apiKeyOptional: true, localInferenceEngine: "qengine" },
	},
	{
		id: BUILT_IN_PROVIDER.OPENAI_COMPATIBLE,
		modelsSourceUrl: "/v1/models",
		name: "OpenAI Compatible",
		description: "OpenAI-compatible chat completions endpoint",
		family: "openai-compatible",
		popular: 35,
		capabilities: ["tools"],
		defaultModelId: "gpt-4o",
		apiKeyEnv: ["OPENAI_API_KEY"],
		defaults: { baseUrl: "https://api.openai.com/v1" },
		metadata: {
			apiKeyOptional: true,
			localInferenceEngine: "openai-compatible",
		},
	},
	{
		id: BUILT_IN_PROVIDER.ANTHROPIC_COMPATIBLE,
		name: "Anthropic Compatible",
		description:
			"Anthropic-compatible Messages endpoint with estimated input counting",
		family: "anthropic",
		protocol: "anthropic",
		client: "anthropic",
		modelsSourceUrl: "/v1/models",
		capabilities: ["tools"],
		apiKeyEnv: [],
		defaults: { baseUrl: "http://localhost:8080/v1", timeoutMs: 900000 },
		metadata: {
			apiKeyOptional: true,
			localInferenceEngine: "anthropic-compatible",
		},
	},
	{
		id: BUILT_IN_PROVIDER.LITELLM,
		name: "LiteLLM",
		description: "Self-hosted LLM proxy",
		family: "openai-compatible",
		popular: 40,
		capabilities: ["prompt-cache"],
		defaultModelId: "gpt-5.4",
		apiKeyEnv: ["LITELLM_API_KEY"],
		defaults: { baseUrl: "http://localhost:4000/v1" },
		metadata: { apiKeyOptional: true, localInferenceEngine: "litellm" },
	},
	{
		id: BUILT_IN_PROVIDER.OLLAMA,
		name: "Ollama",
		description: "Local Ollama model hosting",
		family: "ollama",
		popular: 25,
		capabilities: ["tools"],
		defaultModelId: "",
		apiKeyEnv: ["OLLAMA_API_KEY"],
		modelsFactory: () => ({}),
		defaults: { baseUrl: "http://localhost:11434" },
		modelsSourceUrl: "http://localhost:11434/api/tags",
		metadata: { apiKeyOptional: true, localInferenceEngine: "ollama" },
	},
	{
		id: BUILT_IN_PROVIDER.LMSTUDIO,
		name: "LM Studio",
		description: "Local model inference with LM Studio",
		family: "openai-compatible",
		defaultModelId: "",
		apiKeyEnv: ["LMSTUDIO_API_KEY"],
		modelsProviderId: "lmstudio",
		defaults: { baseUrl: "http://localhost:1234/v1" },
		modelsSourceUrl: "http://localhost:1234/v1/models",
		metadata: { apiKeyOptional: true, localInferenceEngine: "lmstudio" },
	},
];

const KEPT_PROVIDER_IDS = new Set(LOCAL_INFERENCE_SPECS.map((spec) => spec.id));

const KEPT_GENERATED_SPECS = GENERATED_PROVIDER_SPECS.filter((spec) =>
	KEPT_PROVIDER_IDS.has(spec.id),
);

export const BUILTIN_SPECS: BuiltinSpec[] = mergeBuiltinSpecs(
	KEPT_GENERATED_SPECS,
	LOCAL_INFERENCE_SPECS,
);

export function getGeneratedModelsForRuntimeProvider(
	providerId: string,
): Record<string, ModelInfo> {
	const models: Record<string, ModelInfo> = Object.assign(
		{},
		...resolveProviderModelCatalogKeys(normalizeProviderId(providerId)).map(
			(catalogKey) => getGeneratedModelsForProvider(catalogKey),
		),
	);
	return models;
}

const API_LINE_BASE_URLS_BY_PROVIDER_ID: ReadonlyMap<
	string,
	Readonly<Partial<Record<ProviderApiLine, string>>>
> = new Map();

export function isProviderApiLine(value: unknown): value is ProviderApiLine {
	return value === "china" || value === "international";
}

export function resolveProviderApiLineBaseUrl(
	providerId: string,
	apiLine: unknown,
): string | undefined {
	if (!isProviderApiLine(apiLine)) return undefined;
	return API_LINE_BASE_URLS_BY_PROVIDER_ID.get(
		normalizeProviderId(providerId),
	)?.[apiLine];
}

function getModels(spec: BuiltinSpec): Record<string, ModelInfo> {
	if (spec.modelsFactory) return spec.modelsFactory();
	if (spec.modelsProviderId) return generatedModels(spec.modelsProviderId);
	return {};
}

function toModelCollection(spec: BuiltinSpec): ModelCollection {
	const sourceModels = getModels(spec);
	const capabilities = getProviderCapabilities(spec);
	const metadata = getProviderMetadata(spec);
	const models: Record<string, ModelInfo> =
		Object.keys(sourceModels).length > 0
			? { ...sourceModels }
			: spec.defaultModelId
				? {
						[spec.defaultModelId]: fallbackModelInfo(spec.defaultModelId, spec),
					}
				: {};
	if (spec.defaultModelId && !models[spec.defaultModelId]) {
		models[spec.defaultModelId] = fallbackModelInfo(spec.defaultModelId, spec);
	}
	const modelIds = Object.keys(models);
	const defaultModelId = spec.defaultModelId || modelIds[0] || "default";
	return {
		provider: {
			id: spec.id,
			name: spec.name,
			description: spec.description,
			protocol: spec.protocol ?? inferProtocol(spec),
			baseUrl: spec.defaults?.baseUrl,
			modelsSourceUrl: spec.modelsSourceUrl,
			docsUrl: spec.docsUrl,
			defaultModelId,
			capabilities,
			env: spec.apiKeyEnv ? [...spec.apiKeyEnv] : undefined,
			client: spec.client ?? inferClient(spec),
			source: "system",
			metadata,
		} as ProviderInfo,
		models,
	};
}

export function toManifest(spec: BuiltinSpec): GatewayProviderManifest {
	const collection = toModelCollection(spec);
	const capabilities = getProviderCapabilities(spec);
	const metadata = getProviderMetadata(spec);
	const models = Object.values(collection.models).map((info) =>
		modelInfoToGateway(spec.id, info),
	);
	const resolvedModels =
		models.length > 0
			? models
			: [
					modelInfoToGateway(spec.id, {
						id: collection.provider.defaultModelId || "default",
						name: collection.provider.defaultModelId || "Default",
					}),
				];
	return {
		id: spec.id,
		name: spec.name,
		description: spec.description,
		defaultModelId:
			collection.provider.defaultModelId || resolvedModels[0]?.id || "default",
		models: resolvedModels,
		modelOperationCapabilities: spec.modelOperationCapabilities?.map(
			(capability: GatewayModelOperationCapability) => ({
				...capability,
				modes: capability.modes ? [...capability.modes] : undefined,
				inputModalities: capability.inputModalities
					? [...capability.inputModalities]
					: undefined,
				outputModalities: capability.outputModalities
					? [...capability.outputModalities]
					: undefined,
				routes: capability.routes?.map((route) => ({ ...route })),
				excludeRoutes: capability.excludeRoutes?.map((route) => ({ ...route })),
			}),
		),
		modelToolCapabilities: spec.modelToolCapabilities?.map((capability) => ({
			...capability,
			routes: capability.routes?.map((route) => ({ ...route })),
			excludeRoutes: capability.excludeRoutes?.map((route) => ({ ...route })),
		})),
		capabilities,
		env: spec.env ?? ["browser", "node"],
		api: spec.defaults?.baseUrl,
		apiKeyEnv: spec.apiKeyEnv,
		docsUrl: spec.docsUrl,
		metadata,
	};
}

export const BUILTIN_PROVIDER_MANIFESTS_BY_ID: Readonly<
	Record<string, GatewayProviderManifest>
> = Object.fromEntries(
	BUILTIN_SPECS.map((spec) => [spec.id, toManifest(spec)] as const),
);

export const BUILTIN_PROVIDER_COLLECTION_LIST: ModelCollection[] =
	BUILTIN_SPECS.map(toModelCollection);

export const BUILTIN_PROVIDER_COLLECTIONS_BY_ID: Record<
	string,
	ModelCollection
> = Object.fromEntries(
	BUILTIN_PROVIDER_COLLECTION_LIST.map((collection) => [
		collection.provider.id,
		collection,
	]),
);
