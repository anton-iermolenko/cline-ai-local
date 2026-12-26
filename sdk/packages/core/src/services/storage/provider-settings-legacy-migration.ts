import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as LlmsModels from "@cline/llms";
import { ReasoningLevelSchema } from "@cline/shared";
import { resolveClineDataDir } from "@cline/shared/storage";
import {
	emptyStoredProviderSettings,
	type ProviderSettings,
	ProviderSettingsSchemaTyped as ProviderSettingsSchema,
} from "../../types/provider-settings";
import {
	readModelsFileSync,
	type StoredModelEntry,
	type StoredModelsFile,
	writeModelsFileSync,
} from "../providers/local-provider-registry";
import type { ProviderSettingsManager } from "./provider-settings-manager";

type LegacyMode = "plan" | "act";

interface LegacyOpenAiModelInfo {
	maxTokens?: number;
	contextWindow?: number;
	supportsImages?: boolean;
	supportsPromptCache?: boolean;
	inputPrice?: number;
	outputPrice?: number;
	temperature?: number;
}

interface LegacyGlobalState {
	mode?: LegacyMode;
	planModeApiProvider?: string;
	actModeApiProvider?: string;
	planModeApiModelId?: string;
	actModeApiModelId?: string;
	planModeReasoningEffort?: string;
	actModeReasoningEffort?: string;
	planModeThinkingBudgetTokens?: number;
	actModeThinkingBudgetTokens?: number;
	openAiBaseUrl?: string;
	ollamaBaseUrl?: string;
	lmStudioBaseUrl?: string;
	liteLlmBaseUrl?: string;
	openAiHeaders?: Record<string, string>;
	requestTimeoutMs?: number;
	azureApiVersion?: string;
	azureIdentity?: boolean;
	planModeOpenAiModelId?: string;
	actModeOpenAiModelId?: string;
	planModeOpenAiModelInfo?: LegacyOpenAiModelInfo;
	actModeOpenAiModelInfo?: LegacyOpenAiModelInfo;
	planModeOllamaModelId?: string;
	actModeOllamaModelId?: string;
	planModeLmStudioModelId?: string;
	actModeLmStudioModelId?: string;
	planModeLiteLlmModelId?: string;
	actModeLiteLlmModelId?: string;
}

interface LegacySecrets {
	"cline:clineAccountId"?: string;
	clineAccountId?: string;
	openAiApiKey?: string;
	ollamaApiKey?: string;
	liteLlmApiKey?: string;
}

interface LegacyProviderStorage {
	globalState: LegacyGlobalState;
	secrets: LegacySecrets;
}

const LEGACY_OPENAI_COMPATIBLE_PROVIDER_ID = "openai";
const OPENAI_COMPATIBLE_PROVIDER_ID = LlmsModels.BUILT_IN_PROVIDER.OPENAI_COMPATIBLE;
const LEGACY_OPENAI_COMPATIBLE_CONTEXT_WINDOW = 128_000;
const LOCAL_PROVIDER_IDS = new Set<string>([
	LEGACY_OPENAI_COMPATIBLE_PROVIDER_ID,
	OPENAI_COMPATIBLE_PROVIDER_ID,
	"ollama",
	"lmstudio",
	"litellm",
	"anthropic-compatible",
	"vllm",
	"llamacpp",
	"ninfer-all",
	"qengine",
	"seppia",
	"omlx",
]);

export interface MigrateLegacyProviderSettingsOptions {
	providerSettingsManager: ProviderSettingsManager;
	dataDir?: string;
	globalStatePath?: string;
	secretsPath?: string;
}

export interface MigrateLegacyProviderSettingsResult {
	migrated: boolean;
	providerCount: number;
	lastUsedProvider?: string;
}

export type LegacyClineUserInfo = {
	idToken: string;
	expiresAt: number;
	refreshToken: string;
	userInfo?: { id?: string };
};

/**
 * Resolves legacy managed-provider auth data from a stored account secret.
 * Kept as a read-only parser for legacy state compatibility.
 */
export function resolveLegacyClineAuth(
	rawAccountData: string | undefined,
): ProviderSettings["auth"] | undefined {
	const trimmed = rawAccountData?.trim();
	if (!trimmed) return undefined;
	try {
		const data = JSON.parse(trimmed) as LegacyClineUserInfo;
		if (!data) return undefined;
		const expiresAt =
			typeof data.expiresAt === "number" && Number.isFinite(data.expiresAt)
				? data.expiresAt < 10_000_000_000
					? data.expiresAt * 1000
					: data.expiresAt
				: undefined;
		return {
			accessToken: data.idToken,
			refreshToken: data.refreshToken,
			expiresAt,
			accountId: data.userInfo?.id,
		};
	} catch {
		return undefined;
	}
}

function trimNonEmpty(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

function readJsonObject<T extends object>(filePath: string): T | undefined {
	if (!existsSync(filePath)) return undefined;
	try {
		const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
		return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
			? (parsed as T)
			: undefined;
	} catch {
		return undefined;
	}
}

function resolveLegacyStorage(
	options: MigrateLegacyProviderSettingsOptions,
): LegacyProviderStorage | undefined {
	const dataDir = options.dataDir ?? resolveClineDataDir();
	const globalStatePath = options.globalStatePath ?? join(dataDir, "globalState.json");
	const secretsPath = options.secretsPath ?? join(dataDir, "secrets.json");
	const globalState = readJsonObject<LegacyGlobalState>(globalStatePath);
	const secrets = readJsonObject<LegacySecrets>(secretsPath);
	if (!globalState && !secrets) return undefined;
	return { globalState: globalState ?? {}, secrets: secrets ?? {} };
}

function resolveMigratedProviderId(providerId: string): string {
	return LlmsModels.normalizeProviderId(providerId);
}

function normalizeLegacyProviderId(providerId: string): string {
	if (providerId === LEGACY_OPENAI_COMPATIBLE_PROVIDER_ID) return providerId;
	return LlmsModels.normalizeProviderId(providerId);
}

function resolveModelForProvider(
	legacy: LegacyGlobalState,
	providerId: string,
	mode: LegacyMode,
	activeProviderForMode: string | undefined,
): string | undefined {
	const modePrefix = mode === "plan" ? "planMode" : "actMode";
	const fallbackModel =
		providerId === activeProviderForMode
			? trimNonEmpty(mode === "plan" ? legacy.planModeApiModelId : legacy.actModeApiModelId)
			: undefined;
	const providerModelKeyById: Record<string, keyof LegacyGlobalState> = {
		openai: `${modePrefix}OpenAiModelId` as keyof LegacyGlobalState,
		ollama: `${modePrefix}OllamaModelId` as keyof LegacyGlobalState,
		lmstudio: `${modePrefix}LmStudioModelId` as keyof LegacyGlobalState,
		litellm: `${modePrefix}LiteLlmModelId` as keyof LegacyGlobalState,
	};
	const providerModelKey = providerModelKeyById[providerId];
	const providerModel = providerModelKey
		? trimNonEmpty(
				typeof legacy[providerModelKey] === "string" ? (legacy[providerModelKey] as string) : undefined,
			)
		: undefined;
	return providerModel ?? fallbackModel;
}

function resolveReasoning(legacy: LegacyGlobalState, mode: LegacyMode): ProviderSettings["reasoning"] | undefined {
	const budgetTokens = mode === "plan" ? legacy.planModeThinkingBudgetTokens : legacy.actModeThinkingBudgetTokens;
	const rawEffort = [legacy.actModeReasoningEffort, legacy.planModeReasoningEffort]
		.map(trimNonEmpty)
		.find(Boolean);
	const parsedEffort = ReasoningLevelSchema.safeParse(rawEffort);
	const effort = parsedEffort.success ? parsedEffort.data : undefined;
	const normalizedBudget =
		typeof budgetTokens === "number" && Number.isInteger(budgetTokens) && budgetTokens > 0
			? budgetTokens
			: undefined;
	if (!effort && normalizedBudget === undefined) return undefined;
	return {
		...(effort ? { effort } : {}),
		...(normalizedBudget !== undefined ? { budgetTokens: normalizedBudget } : {}),
	};
}

function getDefaultModelForProvider(providerId: string): string | undefined {
	const builtInModels = LlmsModels.getGeneratedModelsForProvider(providerId);
	const providerCollection = LlmsModels.getProviderCollectionSync(providerId);
	const defaultModelId = providerCollection?.provider.defaultModelId;
	if (defaultModelId && (builtInModels[defaultModelId] || providerCollection?.models?.[defaultModelId])) {
		return defaultModelId;
	}
	return Object.keys(builtInModels)[0] ?? undefined;
}

function buildLegacyProviderSettings(
	providerId: string,
	legacyGlobalState: LegacyGlobalState,
	legacySecrets: LegacySecrets,
	mode: LegacyMode,
): ProviderSettings | undefined {
	const targetProviderId = resolveMigratedProviderId(providerId);
	if (!LOCAL_PROVIDER_IDS.has(targetProviderId)) return undefined;
	const rawActiveProviderForMode = trimNonEmpty(
		mode === "plan" ? legacyGlobalState.planModeApiProvider : legacyGlobalState.actModeApiProvider,
	);
	const activeProviderForMode = rawActiveProviderForMode ? normalizeLegacyProviderId(rawActiveProviderForMode) : undefined;
	const model = resolveModelForProvider(legacyGlobalState, providerId, mode, activeProviderForMode) ?? getDefaultModelForProvider(targetProviderId);
	const reasoning = resolveReasoning(legacyGlobalState, mode);
	const timeout =
		typeof legacyGlobalState.requestTimeoutMs === "number" &&
		Number.isInteger(legacyGlobalState.requestTimeoutMs) &&
		legacyGlobalState.requestTimeoutMs > 0
			? legacyGlobalState.requestTimeoutMs
			: undefined;
	const secretByProvider: Record<string, string | undefined> = {
		openai: legacySecrets.openAiApiKey,
		ollama: legacySecrets.ollamaApiKey,
		litellm: legacySecrets.liteLlmApiKey,
	};
	const baseUrlByProvider: Record<string, string | undefined> = {
		openai: legacyGlobalState.openAiBaseUrl,
		ollama: legacyGlobalState.ollamaBaseUrl,
		lmstudio: legacyGlobalState.lmStudioBaseUrl,
		litellm: legacyGlobalState.liteLlmBaseUrl,
	};
	const providerSpecific: Partial<ProviderSettings> = {};
	if (providerId === LEGACY_OPENAI_COMPATIBLE_PROVIDER_ID && legacyGlobalState.openAiHeaders) {
		providerSpecific.headers = legacyGlobalState.openAiHeaders;
	}
	if (
		providerId === LEGACY_OPENAI_COMPATIBLE_PROVIDER_ID &&
		(legacyGlobalState.azureApiVersion || legacyGlobalState.azureIdentity !== undefined)
	) {
		providerSpecific.azure = {
			apiVersion: trimNonEmpty(legacyGlobalState.azureApiVersion),
			useIdentity: legacyGlobalState.azureIdentity,
		};
	}
	const apiKey = trimNonEmpty(secretByProvider[providerId]);
	const baseUrl = trimNonEmpty(baseUrlByProvider[providerId]);
	const settings: ProviderSettings = {
		provider: targetProviderId as ProviderSettings["provider"],
		...(apiKey ? { apiKey } : {}),
		...(model ? { model } : {}),
		...(baseUrl ? { baseUrl } : {}),
		...(reasoning ? { reasoning } : {}),
		...(timeout ? { timeout } : {}),
		...providerSpecific,
	};
	const parsed = ProviderSettingsSchema.safeParse(settings);
	if (!parsed.success) return undefined;
	const hasNonProviderFields = Object.keys(settings).filter((key) => key !== "provider").length > 0;
	return hasNonProviderFields ? parsed.data : undefined;
}

function positiveFiniteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function resolveLegacyCustomProviderRegistration(
	providerId: string,
	settings: ProviderSettings,
	legacyModelInfo?: LegacyOpenAiModelInfo,
): StoredModelsFile["providers"][string] | undefined {
	if (providerId !== OPENAI_COMPATIBLE_PROVIDER_ID) return undefined;
	if (!settings.baseUrl || !settings.model) return undefined;
	const contextWindow = positiveFiniteNumber(legacyModelInfo?.contextWindow) ?? LEGACY_OPENAI_COMPATIBLE_CONTEXT_WINDOW;
	const maxTokens = positiveFiniteNumber(legacyModelInfo?.maxTokens);
	const inputPrice = positiveFiniteNumber(legacyModelInfo?.inputPrice);
	const outputPrice = positiveFiniteNumber(legacyModelInfo?.outputPrice);
	const temperature = positiveFiniteNumber(legacyModelInfo?.temperature);
	const capabilities: NonNullable<StoredModelEntry["capabilities"]> = ["streaming", "tools"];
	if (legacyModelInfo?.supportsImages !== false) capabilities.push("images");
	if (legacyModelInfo?.supportsPromptCache === true) capabilities.push("prompt-cache");
	return {
		provider: { name: "OpenAI Compatible", baseUrl: settings.baseUrl, defaultModelId: settings.model },
		models: {
			[settings.model]: {
				id: settings.model,
				name: settings.model,
				contextWindow,
				maxInputTokens: contextWindow,
				capabilities,
				...(maxTokens !== undefined ? { maxTokens } : {}),
				...(inputPrice !== undefined ? { inputPrice } : {}),
				...(outputPrice !== undefined ? { outputPrice } : {}),
				...(temperature !== undefined ? { temperature } : {}),
			},
		},
	};
}

function collectCandidateProviderIds(globalState: LegacyGlobalState, secrets: LegacySecrets): string[] {
	const candidates = new Set<string>();
	for (const raw of [globalState.planModeApiProvider, globalState.actModeApiProvider]) {
		const provider = trimNonEmpty(raw);
		if (provider) {
			const normalized = normalizeLegacyProviderId(provider);
			if (LOCAL_PROVIDER_IDS.has(normalized) || LOCAL_PROVIDER_IDS.has(resolveMigratedProviderId(normalized))) candidates.add(normalized);
		}
	}
	if (trimNonEmpty(secrets.openAiApiKey)) candidates.add("openai");
	if (trimNonEmpty(secrets.ollamaApiKey)) candidates.add("ollama");
	if (trimNonEmpty(secrets.liteLlmApiKey)) candidates.add("litellm");
	return [...candidates];
}

export function migrateLegacyProviderSettings(
	options: MigrateLegacyProviderSettingsOptions,
): MigrateLegacyProviderSettingsResult {
	const existing = options.providerSettingsManager.read();
	const legacyStorage = resolveLegacyStorage(options);
	if (!legacyStorage) {
		return {
			migrated: false,
			providerCount: Object.keys(existing.providers).length,
			lastUsedProvider: existing.lastUsedProvider,
		};
	}
	const { globalState, secrets } = legacyStorage;
	const mode: LegacyMode = globalState.mode === "plan" ? "plan" : "act";
	const otherMode: LegacyMode = mode === "plan" ? "act" : "plan";
	const rawCurrentModeProvider = trimNonEmpty(mode === "plan" ? globalState.planModeApiProvider : globalState.actModeApiProvider);
	const currentModeProvider = rawCurrentModeProvider ? normalizeLegacyProviderId(rawCurrentModeProvider) : undefined;
	const rawOtherModeProvider = trimNonEmpty(mode === "plan" ? globalState.actModeApiProvider : globalState.planModeApiProvider);
	const otherModeProvider = rawOtherModeProvider ? normalizeLegacyProviderId(rawOtherModeProvider) : undefined;
	const candidates = collectCandidateProviderIds(globalState, secrets);
	const next = emptyStoredProviderSettings();
	next.providers = { ...existing.providers };
	next.lastUsedProvider = existing.lastUsedProvider;
	next.modes = existing.modes;
	next.repairs = existing.repairs;
	const now = new Date().toISOString();
	let addedProviderCount = 0;
	const modelsPath = join(dirname(options.providerSettingsManager.getFilePath()), "models.json");
	const modelsState = readModelsFileSync(modelsPath);
	let addedCustomProviderCount = 0;
	for (const legacyProviderId of candidates) {
		const providerId = resolveMigratedProviderId(legacyProviderId);
		if (next.providers[providerId]) continue;
		const modeForProvider = legacyProviderId !== currentModeProvider && legacyProviderId === otherModeProvider ? otherMode : mode;
		const settings = buildLegacyProviderSettings(legacyProviderId, globalState, secrets, modeForProvider);
		if (!settings) continue;
		next.providers[providerId] = { settings, updatedAt: now, tokenSource: "migration" };
		addedProviderCount += 1;
		const registration = resolveLegacyCustomProviderRegistration(
			providerId,
			settings,
			modeForProvider === "plan" ? globalState.planModeOpenAiModelInfo : globalState.actModeOpenAiModelInfo,
		);
		if (registration && !modelsState.providers[providerId]) {
			modelsState.providers[providerId] = registration;
			addedCustomProviderCount += 1;
		}
	}
	if (addedProviderCount === 0 && addedCustomProviderCount === 0) {
		return {
			migrated: false,
			providerCount: Object.keys(existing.providers).length,
			lastUsedProvider: existing.lastUsedProvider,
		};
	}
	const preferredProvider = trimNonEmpty(mode === "plan" ? globalState.planModeApiProvider : globalState.actModeApiProvider);
	const migratedPreferredProvider = preferredProvider ? resolveMigratedProviderId(preferredProvider) : undefined;
	next.lastUsedProvider =
		existing.lastUsedProvider ??
		(migratedPreferredProvider && next.providers[migratedPreferredProvider] ? migratedPreferredProvider : Object.keys(next.providers)[0]);
	options.providerSettingsManager.write(next);
	if (addedCustomProviderCount > 0) writeModelsFileSync(modelsPath, modelsState);
	return {
		migrated: addedProviderCount > 0 || addedCustomProviderCount > 0,
		providerCount: Object.keys(next.providers).length,
		lastUsedProvider: next.lastUsedProvider,
	};
}
