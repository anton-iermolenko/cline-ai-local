import { getLocalModelDefaults, localModelProfileKey } from "@cline/core"
import { isLocalHostingProvider, type LocalInferenceSettings, localInferenceUserOverrides } from "@cline/shared"
import type { ApiConfiguration } from "@shared/api"
import { StateManager } from "@/core/storage/StateManager"
import { getProviderSettingsManager } from "../provider-migration"
import type { AwsProviderConfig, EffectiveProviderConfig, GcpProviderConfig, ProviderId } from "./contracts"
import { toSdkProviderId } from "./sdk-provider-id"

type AuthConfig = NonNullable<EffectiveProviderConfig["auth"]>
type ExtrasConfig = NonNullable<EffectiveProviderConfig["extras"]>
type ConfigParts = Omit<EffectiveProviderConfig, "providerId">
type ConfigKey = keyof ConfigParts

type ProviderSettingsLike = {
	readonly localInference?: LocalInferenceSettings
	readonly localInferenceModelId?: string
	readonly localInferenceScope?: string
	readonly localInferenceProfile?: import("@cline/shared").LocalModelProfileId
	readonly apiKey?: string
	readonly baseUrl?: string
	readonly apiLine?: string
	readonly headers?: Readonly<Record<string, string>>
	readonly region?: string
	readonly aws?: AwsProviderConfig
	readonly gcp?: GcpProviderConfig
	readonly contextWindow?: number
	readonly auth?: AuthConfig
	readonly extras?: ExtrasConfig
}

const apiKeyFields: Partial<Record<string, keyof ApiConfiguration>> = {
	openai: "openAiApiKey",
	"openai-compatible": "openAiApiKey",
	ollama: "ollamaApiKey",
	lmstudio: "apiKey",
	litellm: "liteLlmApiKey",
	"anthropic-compatible": "apiKey",
}

const baseUrlFields: Partial<Record<string, keyof ApiConfiguration>> = {
	openai: "openAiBaseUrl",
	"openai-compatible": "openAiBaseUrl",
	ollama: "ollamaBaseUrl",
	lmstudio: "lmStudioBaseUrl",
	litellm: "liteLlmBaseUrl",
}

const headerFields: Partial<Record<string, keyof ApiConfiguration>> = {
	openai: "openAiHeaders",
	"openai-compatible": "openAiHeaders",
}

const extrasFields: Partial<Record<string, Partial<Record<string, keyof ApiConfiguration>>>> = {
	lmstudio: { lmStudioMaxTokens: "lmStudioMaxTokens" },
	litellm: { liteLlmUsePromptCache: "liteLlmUsePromptCache" },
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readString(record: Record<string, unknown>, key: string): string | undefined {
	const value = record[key]
	return typeof value === "string" && value.length > 0 ? value : undefined
}

function readHeaders(record: Record<string, unknown>, key: string): Readonly<Record<string, string>> | undefined {
	const value = record[key]
	if (!isPlainRecord(value)) return undefined
	const headers: Record<string, string> = {}
	for (const [headerName, headerValue] of Object.entries(value)) {
		if (typeof headerValue !== "string") return undefined
		headers[headerName] = headerValue
	}
	return Object.keys(headers).length > 0 ? headers : undefined
}

function readAuth(record: Record<string, unknown>): AuthConfig | undefined {
	const auth = record.auth
	if (!isPlainRecord(auth)) return undefined
	const accessToken = readString(auth, "accessToken")
	const refreshToken = readString(auth, "refreshToken")
	const accountId = readString(auth, "accountId")
	return accessToken || refreshToken || accountId ? { accessToken, refreshToken, accountId } : undefined
}

function readBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
	const value = record[key]
	return typeof value === "boolean" ? value : undefined
}

function readPositiveInteger(value: unknown): number | undefined {
	const parsed = typeof value === "string" ? Number(value) : value
	if (typeof parsed === "number" && Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed)
	return undefined
}

function readGcp(record: Record<string, unknown>): GcpProviderConfig | undefined {
	const gcp = record.gcp
	if (!isPlainRecord(gcp)) return undefined
	const result: GcpProviderConfig = { projectId: readString(gcp, "projectId"), region: readString(gcp, "region") }
	return Object.values(result).some((value) => value !== undefined) ? result : undefined
}

function readAws(record: Record<string, unknown>): AwsProviderConfig | undefined {
	const aws = record.aws
	if (!isPlainRecord(aws)) return undefined
	const result: AwsProviderConfig = {
		accessKey: readString(aws, "accessKey"),
		secretKey: readString(aws, "secretKey"),
		sessionToken: readString(aws, "sessionToken"),
		authentication: readString(aws, "authentication"),
		profile: readString(aws, "profile"),
		usePromptCache: readBoolean(aws, "usePromptCache"),
		endpoint: readString(aws, "endpoint"),
		customModelBaseId: readString(aws, "customModelBaseId"),
		useCrossRegionInference: readBoolean(aws, "useCrossRegionInference") ?? readBoolean(record, "useCrossRegionInference"),
		useGlobalInference: readBoolean(aws, "useGlobalInference") ?? readBoolean(record, "useGlobalInference"),
	}
	return Object.values(result).some((value) => value !== undefined) ? result : undefined
}

function readProviderSettings(providerId: ProviderId): ConfigParts {
	try {
		const settings: unknown = getProviderSettingsManager().getProviderSettings(toSdkProviderId(providerId))
		if (!isPlainRecord(settings)) return {}
		const savedLocalInference = settings.localInference as LocalInferenceSettings | undefined
		const localDefaults = getLocalModelDefaults(readString(settings, "baseUrl"), readString(settings, "model") ?? "", toSdkProviderId(providerId))
		const localInference = savedLocalInference ?? localDefaults
		return {
			apiKey: readString(settings, "apiKey"),
			localInference: localInference
				? {
						...localInference,
						serverDefaults: localDefaults?.serverDefaults ?? localInference.serverDefaults,
						userOverrides: localInferenceUserOverrides(localInference, localDefaults),
					}
				: undefined,
			localInferenceModelId: readString(settings, "model"),
			localInferenceProfile: isLocalHostingProvider(providerId.toString()) && readString(settings, "model")
				? getProviderSettingsManager().getLocalModelProfileId(toSdkProviderId(providerId))
				: undefined,
			localInferenceScope: isLocalHostingProvider(providerId.toString()) && readString(settings, "model")
				? localModelProfileKey(readString(settings, "baseUrl"), readString(settings, "model") ?? "")
				: undefined,
			baseUrl: readString(settings, "baseUrl"),
			apiLine: readString(settings, "apiLine"),
			headers: readHeaders(settings, "headers"),
			region: readString(settings, "region"),
			aws: readAws(settings),
			gcp: readGcp(settings),
			contextWindow: readPositiveInteger(settings.contextWindow),
			auth: readAuth(settings),
			extras: isPlainRecord(settings.extras) ? settings.extras : undefined,
		} satisfies ProviderSettingsLike
	} catch {
		return {}
	}
}

function readStringFromConfig(config: ApiConfiguration, field: keyof ApiConfiguration | undefined): string | undefined {
	if (!field) return undefined
	const value = config[field]
	return typeof value === "string" && value.length > 0 ? value : undefined
}

function readHeadersFromConfig(config: ApiConfiguration, field: keyof ApiConfiguration | undefined): Readonly<Record<string, string>> | undefined {
	if (!field) return undefined
	const value = config[field]
	return isPlainRecord(value) ? readHeaders({ value }, "value") : undefined
}

function readStateExtras(provider: string, config: ApiConfiguration): ExtrasConfig | undefined {
	const fieldMap = extrasFields[provider]
	if (!fieldMap) return undefined
	const extras: Record<string, unknown> = {}
	for (const [extraName, configField] of Object.entries(fieldMap)) {
		if (configField === undefined) continue
		const value = config[configField]
		if (value !== undefined) extras[extraName] = value
	}
	return Object.keys(extras).length > 0 ? extras : undefined
}

function readStateConfig(providerId: ProviderId, config: ApiConfiguration): ConfigParts {
	const provider = providerId.toString()
	return {
		apiKey: readStringFromConfig(config, apiKeyFields[provider]),
		baseUrl: readStringFromConfig(config, baseUrlFields[provider]),
		headers: readHeadersFromConfig(config, headerFields[provider]),
		contextWindow: provider === "ollama" ? readPositiveInteger(config.ollamaApiOptionsCtxNum) : undefined,
		extras: readStateExtras(provider, config),
	}
}

function mergeExtras(first: ExtrasConfig | undefined, second: ExtrasConfig | undefined): ExtrasConfig | undefined {
	if (!first) return second
	if (!second) return first
	return { ...first, ...second }
}

function assignIfDefined<T extends ConfigKey>(target: Partial<ConfigParts>, key: T, value: ConfigParts[T] | undefined): void {
	if (value !== undefined) target[key] = value
}

export function buildEffectiveProviderConfig(providerId: ProviderId): EffectiveProviderConfig {
	const providerSettings = readProviderSettings(providerId)
	const stateConfig = readStateConfig(providerId, StateManager.get().getApiConfiguration())
	const merged: Partial<ConfigParts> = {
		localInference: providerSettings.localInference,
		localInferenceModelId: providerSettings.localInferenceModelId,
		localInferenceScope: providerSettings.localInferenceScope,
		localInferenceProfile: providerSettings.localInferenceProfile,
	}
	assignIfDefined(merged, "apiKey", stateConfig.apiKey ?? providerSettings.apiKey)
	assignIfDefined(merged, "baseUrl", stateConfig.baseUrl ?? providerSettings.baseUrl)
	assignIfDefined(merged, "headers", stateConfig.headers ?? providerSettings.headers)
	assignIfDefined(merged, "region", providerSettings.region)
	assignIfDefined(merged, "aws", providerSettings.aws)
	assignIfDefined(merged, "gcp", providerSettings.gcp)
	assignIfDefined(merged, "contextWindow", providerSettings.contextWindow ?? stateConfig.contextWindow)
	assignIfDefined(merged, "auth", providerSettings.auth)
	assignIfDefined(merged, "extras", mergeExtras(providerSettings.extras, stateConfig.extras))
	return { providerId, ...merged }
}
