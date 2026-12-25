import type { ModelInfo } from "./types";

export interface ClineRecommendedModelEntry {
	id: string;
	name?: string;
	description?: string;
	tags?: string[];
}

export interface ClineRecommendedModelsPayload {
	recommended?: ClineRecommendedModelEntry[];
	free?: ClineRecommendedModelEntry[];
}

/**
 * The local-first provider set has no hosted catalog overlay. Kept for API
 * compatibility with callers that merge the (empty) recommended-model feed.
 */
export function normalizeClineRecommendedProviderModels(
	_payload: ClineRecommendedModelsPayload,
	_providerModels: Record<string, Record<string, ModelInfo>>,
): Record<string, Record<string, ModelInfo>> {
	return {};
}

export async function fetchClineRecommendedModelsPayload(
	_fetcher: typeof fetch = fetch,
): Promise<ClineRecommendedModelsPayload> {
	return { recommended: [], free: [] };
}

export async function fetchClineRecommendedProviderModels(
	_fetcher: typeof fetch = fetch,
	_providerModels: Record<string, Record<string, ModelInfo>>,
): Promise<Record<string, Record<string, ModelInfo>>> {
	return {};
}
