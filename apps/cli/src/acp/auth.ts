export const ACP_AUTH_METHODS: readonly { id: string; name: string }[] = [];

export type AcpAuthMethodId = string;

export function isAcpAuthMethodId(id: string): id is AcpAuthMethodId {
	return ACP_AUTH_METHODS.some((m) => m.id === id);
}

export interface AcpAuthResult {
	providerId: AcpAuthMethodId;
	apiKey: string;
}

/**
 * OAuth sign-in is not available for the local-first provider set. ACP clients
 * configure providers through their API key / base URL settings instead.
 */
export async function authenticateAcpProvider(
	methodId: AcpAuthMethodId,
	_providerSettingsManager: unknown,
): Promise<AcpAuthResult> {
	throw new Error(`Authentication method "${methodId}" is not supported.`);
}
