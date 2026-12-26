import {
	formatProviderOAuthApiKey,
	getPersistedProviderApiKey as getCorePersistedProviderApiKey,
	isLocalAuthProvider,
	isOAuthProvider,
	Llms,
	type ProviderOAuthCredentials,
	type ProviderSettings,
} from "@cline/core";
import { LOCAL_FIRST_PROVIDER_IDS } from "@cline/shared";

const LOCAL_PROVIDER_ID_SET = new Set<string>(LOCAL_FIRST_PROVIDER_IDS);

export const LOCAL_PROVIDER_IDS = LOCAL_PROVIDER_ID_SET;

/**
 * Resolve the CLI provider id, ignoring saved configs for providers that are
 * no longer part of the local-first provider set. The caller decides whether
 * to surface a notice and whether a non-interactive run should stop.
 */
export function resolveCliProvider(rawProvider: string | undefined): {
	provider: string;
	removedProvider?: string;
} {
	const raw = rawProvider?.trim();
	const normalized = normalizeProviderId(raw || "openai-compatible");
	if (raw && !LOCAL_PROVIDER_ID_SET.has(normalized)) {
		return { provider: "openai-compatible", removedProvider: normalized };
	}
	return { provider: normalized };
}

export type OAuthCredentials = ProviderOAuthCredentials;

export function normalizeProviderId(providerId: string): string {
	return Llms.normalizeProviderId(providerId.trim());
}

export function normalizeAuthProviderId(providerId: string): string {
	return normalizeProviderId(providerId.trim().toLowerCase());
}

export { isLocalAuthProvider, isOAuthProvider };

export function toProviderApiKey(
	providerId: string,
	credentials: Pick<OAuthCredentials, "access">,
): string {
	return formatProviderOAuthApiKey(providerId, credentials);
}

export function getPersistedProviderApiKey(
	providerId: string,
	settings?: ProviderSettings,
): string | undefined {
	return getCorePersistedProviderApiKey(providerId, settings);
}

/**
 * Returns true when the user has previously saved any meaningful credentials
 * or endpoint config for the provider. Used by the picker to decide whether
 * to offer "Use existing configuration?" before opening the configure dialog.
 *
 * Treats OAuth providers as configured when an access token or a manually
 * saved API key is present (the /settings escape hatch for when OAuth isn't
 * working); for everything else, any persisted API key, base URL, or model id
 * counts. We don't enforce required fields here — the runtime no longer
 * pre-flights credentials, so a missing key only matters when the API call
 * actually runs and the provider's own auth error is surfaced.
 */
export function isProviderConfigured(
	providerId: string,
	settings: ProviderSettings | undefined,
): boolean {
	if (!settings) return false;
	if (isOAuthProvider(providerId)) {
		// getPersistedProviderApiKey covers both auth.accessToken and apiKey.
		return Boolean(getPersistedProviderApiKey(providerId, settings));
	}
	if (getPersistedProviderApiKey(providerId, settings)) return true;
	if (settings.baseUrl?.trim()) return true;
	if (settings.model?.trim()) return true;
	return false;
}

export async function ensureOAuthProviderApiKey(
	input: Parameters<
		typeof import("../commands/auth").ensureOAuthProviderApiKey
	>[0],
): Promise<
	Awaited<
		ReturnType<typeof import("../commands/auth").ensureOAuthProviderApiKey>
	>
> {
	const { ensureOAuthProviderApiKey: ensureFromCommand } = await import(
		"../commands/auth"
	);
	return await ensureFromCommand(input);
}
