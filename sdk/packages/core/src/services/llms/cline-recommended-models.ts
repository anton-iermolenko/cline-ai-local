import type { ProviderModel } from "@cline/shared";
import type { ModelInfo } from "./provider-settings";

export interface ClineRecommendedModel {
	id: string;
	name: string;
	description: string;
	tags: string[];
}

export interface ClineRecommendedModelsData {
	recommended: ClineRecommendedModel[];
	free: ClineRecommendedModel[];
}

export interface FetchClineRecommendedModelsOptions {
	baseUrl?: string;
	fetchImpl?: typeof fetch;
	providerSettingsManager?: unknown;
	timeoutMs?: number;
	catalogLoader?: () => Promise<Record<string, Record<string, ModelInfo>>>;
}

export const FALLBACK_CLINE_RECOMMENDED_MODELS: ClineRecommendedModelsData = {
	recommended: [],
	free: [],
};

function emptyRecommendedModels(): ClineRecommendedModelsData {
	return { recommended: [], free: [] };
}

export async function fetchClineRecommendedModels(
	_options: FetchClineRecommendedModelsOptions = {},
): Promise<ClineRecommendedModelsData> {
	return emptyRecommendedModels();
}

export async function getCachedClineRecommendedModels(
	_options: FetchClineRecommendedModelsOptions = {},
): Promise<ClineRecommendedModelsData> {
	return emptyRecommendedModels();
}

export function peekClineRecommendedModels(): ClineRecommendedModelsData {
	return emptyRecommendedModels();
}

export function resetClineRecommendedModelsCacheForTests(): void {}

export function idSlug(modelId: string): string {
	return modelId.split("/").at(-1) ?? modelId;
}

export function applyClineFeaturedModels(
	_providerId: string,
	models: ProviderModel[],
	_data: ClineRecommendedModelsData,
): ProviderModel[] {
	return models;
}
