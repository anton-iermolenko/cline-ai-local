import { type ApiConfiguration, type ModelInfo, openAiModelInfoSafeDefaults } from "@shared/api"
import type { Mode } from "@shared/storage/types"
import { useMemo } from "react"
import { getModeSpecificFields } from "@/components/settings/utils/providerUtils"
import { useProviderUsageCostDisplay } from "./useProviderUsageCostDisplay"

/**
 * Reads the `(modelId, modelInfo)` pair that a dynamic-list provider
 * has committed to its provider-specific slot in `ApiConfiguration`.
 * Dynamic-list providers (openrouter, cline, openai-compatible, ollama,
 * lmstudio, requesty, litellm, hicap, groq, baseten, huggingface,
 * vercel-ai-gateway, aihubmix, oca, huawei-cloud-maas, dify, fireworks,
 * together, vscode-lm) all store the user's commit in their own
 * provider-named field instead of the common `apiModelId` plus a shared
 * catalog. This hook surfaces those fields uniformly so picker
 * components do not need to know which field stores their model id.
 *
 * `hideUsageCost` is sourced from the SDK's
 * `ProviderListing.usage_cost_display` (see `useProviderUsageCostDisplay`)
 * so picker components do not hard-code any per-provider knowledge here.
 *
 * When a provider has not yet been committed (first-time use), the
 * hook falls through to safe defaults so the picker UI renders without
 * undefined-shaped surprises; the real values arrive once the user
 * selects a model from the live picker.
 */
export interface DynamicProviderSelection {
	selectedModelId: string
	selectedModelInfo: ModelInfo
	hideUsageCost: boolean
}

const FALLBACK_INFO_BY_PROVIDER: Partial<Record<string, ModelInfo>> = {}

function readFields(apiConfiguration: ApiConfiguration | undefined, mode: Mode) {
	return getModeSpecificFields(apiConfiguration, mode)
}

export function useDynamicProviderSelection(
	providerId: string,
	apiConfiguration: ApiConfiguration | undefined,
	mode: Mode,
): DynamicProviderSelection {
	const hideUsageCost = useProviderUsageCostDisplay(providerId) !== "show"
	return useMemo(() => {
		const fields = readFields(apiConfiguration, mode)
		const fallbackInfo = FALLBACK_INFO_BY_PROVIDER[providerId] ?? openAiModelInfoSafeDefaults

		const resolve = (id: string | undefined, info: ModelInfo | undefined, defaultId = ""): DynamicProviderSelection => ({
			selectedModelId: id || defaultId,
			selectedModelInfo: info ?? fallbackInfo,
			hideUsageCost,
		})

		switch (providerId) {
			case "openai":
			case "openai-compatible":
				return resolve(fields.openAiModelId, fields.openAiModelInfo)
			case "litellm":
				return resolve(fields.liteLlmModelId, fields.liteLlmModelInfo)
			case "ollama":
				return resolve(fields.ollamaModelId, undefined)
			case "lmstudio":
				return resolve(fields.lmStudioModelId, undefined)
			default:
				return resolve(undefined, undefined)
		}
	}, [providerId, apiConfiguration, mode, hideUsageCost])
}
