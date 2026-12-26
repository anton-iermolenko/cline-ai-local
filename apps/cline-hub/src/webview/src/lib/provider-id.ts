const PROVIDER_ID_ALIASES: Record<string, string> = {
	openai: "openai-compatible",
	ninfer: "ninfer-all",
};

export function normalizeProviderId(providerId: string): string {
	const trimmed = providerId.trim();
	if (!trimmed) {
		return "";
	}
	const lowered = trimmed.toLowerCase();
	return PROVIDER_ID_ALIASES[lowered] ?? lowered;
}
