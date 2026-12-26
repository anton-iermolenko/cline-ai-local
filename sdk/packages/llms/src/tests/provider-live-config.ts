
type ProviderConfig = import("../providers").ProviderConfig;

type StoredProviderSettingsLike = {
	providers?: Record<
		string,
		{
			settings?: {
				auth?: {
					accessToken?: string;
					accountId?: string;
				};
				apiKey?: string;
			};
		}
	>;
};

function readObject(input: unknown): Record<string, unknown> {
	return input && typeof input === "object" && !Array.isArray(input)
		? (input as Record<string, unknown>)
		: {};
}

function readEnvValue(envName: unknown, label: string): string | undefined {
	if (typeof envName !== "string" || envName.trim().length === 0) {
		return undefined;
	}
	const value = process.env[envName]?.trim();
	if (!value) {
		throw new Error(
			`${label} references unset or empty environment variable ${envName}`,
		);
	}
	return value;
}

function readStringHeaders(input: unknown): Record<string, string> {
	const record = readObject(input);
	return Object.fromEntries(
		Object.entries(record).filter(
			([key, value]) => typeof key === "string" && typeof value === "string",
		),
	) as Record<string, string>;
}

function readEnvHeaders(input: unknown): Record<string, string> {
	const record = readObject(input);
	return Object.fromEntries(
		Object.entries(record)
			.map(([key, envName]) => [
				key,
				readEnvValue(envName, `headersEnv.${key}`),
			])
			.filter((entry): entry is [string, string] => entry[1] !== undefined),
	);
}

export function toLiveProviderConfig(settingsInput: unknown): ProviderConfig {
	const settings = readObject(settingsInput);
	const provider = settings.provider;
	if (typeof provider !== "string" || provider.trim().length === 0) {
		throw new Error("live provider entry must include a provider string");
	}
	const config: ProviderConfig = {
		providerId: provider,
		modelId: typeof settings.model === "string" ? settings.model : "default",
	};
	const apiKey =
		typeof settings.apiKey === "string"
			? settings.apiKey
			: readEnvValue(settings.apiKeyEnv, "apiKeyEnv");
	if (apiKey) {
		config.apiKey = apiKey;
	}
	const baseUrl =
		typeof settings.baseUrl === "string"
			? settings.baseUrl
			: readEnvValue(settings.baseUrlEnv, "baseUrlEnv");
	if (baseUrl) {
		config.baseUrl = baseUrl;
	}
	const headers = {
		...readStringHeaders(settings.headers),
		...readEnvHeaders(settings.headersEnv),
	};
	if (Object.keys(headers).length > 0) {
		config.headers = headers;
	}
	if (
		settings.reasoning &&
		typeof settings.reasoning === "object" &&
		!Array.isArray(settings.reasoning)
	) {
		const reasoning = settings.reasoning as Record<string, unknown>;
		if (typeof reasoning.enabled === "boolean") {
			config.thinking = reasoning.enabled;
		}
		if (typeof reasoning.effort === "string" && reasoning.effort !== "none") {
			config.reasoningEffort = reasoning.effort as
				| "minimal"
				| "low"
				| "medium"
				| "high"
				| "xhigh"
				| "max";
		}
		if (typeof reasoning.budgetTokens === "number") {
			config.thinkingBudgetTokens = reasoning.budgetTokens;
		}
	}
	return config;
}
