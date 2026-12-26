import { ApiConfiguration } from "@shared/api"
import { Mode } from "@shared/storage/types"
import { getModeSpecificFields } from "@/components/settings/utils/providerUtils"

export function validateApiConfiguration(currentMode: Mode, apiConfiguration?: ApiConfiguration): string | undefined {
	if (!apiConfiguration) {
		return undefined
	}
	const { apiProvider, openAiModelId, ollamaModelId, lmStudioModelId, liteLlmModelId } = getModeSpecificFields(
		apiConfiguration,
		currentMode,
	)

	switch (apiProvider) {
		case "openai-compatible":
			if (
				!apiConfiguration.openAiBaseUrl ||
				(!apiConfiguration.openAiApiKey && !apiConfiguration.azureIdentity && !apiConfiguration.apiKey) ||
				!openAiModelId
			) {
				return "You must provide a valid base URL, API key, and model ID."
			}
			break
		case "ollama":
			if (!ollamaModelId) {
				return "You must provide a valid model ID."
			}
			break
		case "lmstudio":
			if (!lmStudioModelId) {
				return "You must provide a valid model ID."
			}
			break
		case "litellm":
			if (!apiConfiguration.liteLlmBaseUrl || !liteLlmModelId) {
				return "You must provide a valid base URL and model ID."
			}
			break
		default:
			break
	}
	return undefined
}
