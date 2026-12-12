import { isLocalHostingProvider } from "@cline/shared"
import { fromProtobufModelOverrides } from "@shared/proto-conversions/models/modelOverrides"
import { Mode } from "@shared/storage/types"
import { useState } from "react"
import { type ProviderId, useExtensionState } from "@/context/ExtensionStateContext"
import { type ProviderConfigWritePatch, useProviderConfig } from "@/hooks/useProviderConfig"
import { useProviderModelSelection } from "@/hooks/useProviderModelSelection"
import { useProviderModels } from "@/hooks/useProviderModels"
import { ApiKeyField } from "../common/ApiKeyField"
import { BaseUrlField } from "../common/BaseUrlField"
import { DebouncedTextField } from "../common/DebouncedTextField"
import { ModelInfoView } from "../common/ModelInfoView"
import ReasoningEffortSelector from "../ReasoningEffortSelector"
import { useApiConfigurationHandlers } from "../utils/useApiConfigurationHandlers"
import { useProviderApiKeyField } from "../utils/useProviderApiKeyField"
import { LocalInferenceSettingsForm } from "./LocalInferenceSettingsForm"
import { LocalModelCostSettings } from "./LocalModelCostSettings"
import { type ModelPickerSelection, ModelPickerWithManualEntry } from "./ModelPickerWithManualEntry"

interface GenericProviderBaseUrlFieldConfig {
	label?: string
	placeholder?: string
}

export interface GenericProviderSettingsProps {
	providerId: ProviderId
	providerName: string
	signupUrl?: string
	baseUrlField?: GenericProviderBaseUrlFieldConfig
	allowsCustomIds: boolean
	showModelOptions: boolean
	isPopup?: boolean
	currentMode: Mode
}

/**
 * Shared settings shell for providers whose configuration is the common
 * catalog-backed shape: API key, optional base URL, model picker, and model
 * info. Provider-specific wrappers should pass metadata while custom providers
 * keep their own components.
 */
export const GenericProviderSettings = ({
	providerId,
	providerName,
	signupUrl,
	baseUrlField,
	allowsCustomIds,
	showModelOptions,
	isPopup,
	currentMode,
}: GenericProviderSettingsProps) => {
	const [connectionError, setConnectionError] = useState<string>()
	const { remoteConfigSettings, apiConfiguration } = useExtensionState()
	const { handleFieldChange } = useApiConfigurationHandlers()
	const { models, defaultModelId, isLoading, isStale, error, refresh } = useProviderModels(providerId)
	const { config, write, commitSelection } = useProviderConfig(providerId)
	const isLocalInference = isLocalHostingProvider(providerId.toString())
	const nativeConfig = config?.providerId === providerId ? config : undefined
	const { committedSelection, selectedModel, commitModelSelection } = useProviderModelSelection(providerId, currentMode, {
		models,
		defaultModelId,
		config: isLocalInference ? nativeConfig : config,
		commitSelection,
	})

	const nativeModelIsActive = nativeConfig?.localInferenceModelId === selectedModel.modelId && Boolean(selectedModel.modelId)
	// A catalog default has not activated a native profile. Leave the picker
	// unselected so choosing even the only advertised model fires a change.
	const pickerSelection = isLocalInference && !nativeModelIsActive ? { ...selectedModel, modelId: "" } : selectedModel

	const handleModelSelect = (selection: ModelPickerSelection) => {
		void commitModelSelection(selection).catch((err) =>
			console.error(`Failed to commit ${providerName} model selection:`, err),
		)
	}

	const writeConnection = async (patch: Pick<ProviderConfigWritePatch, "apiKey" | "baseUrl">) => {
		if (
			providerId === "litellm" &&
			((patch.baseUrl !== undefined && remoteConfigSettings?.liteLlmBaseUrl !== undefined) ||
				(patch.apiKey !== undefined && remoteConfigSettings?.configuredApiKeys?.litellm))
		)
			throw new Error("This LiteLLM connection is managed by your organization")
		await write(patch)
		if (isLocalInference) void refresh()
	}

	const { savedApiKeyMask, handleApiKeyChange } = useProviderApiKeyField({
		apiKeyLength: config?.apiKeyLength,
		providerName,
		write: writeConnection,
	})
	const handleBaseUrlChange = (value: string) => {
		void writeConnection({ baseUrl: value }).catch((err) => console.error(`Failed to update ${providerName} base URL:`, err))
	}
	const handleBaseUrlClear = async () => {
		try {
			await writeConnection({ baseUrl: "" })
		} catch (error) {
			console.error(`Failed to clear ${providerName} base URL:`, error)
			throw error
		}
	}

	return (
		<div>
			{providerId === "litellm" && remoteConfigSettings?.configuredApiKeys?.litellm ? (
				<p>API key managed by your organization</p>
			) : (
				<ApiKeyField
					initialValue={savedApiKeyMask}
					onChange={handleApiKeyChange}
					placeholder="Enter API Key..."
					providerName={providerName}
					signupUrl={signupUrl}
				/>
			)}

			{baseUrlField && (
				<BaseUrlField
					disabled={providerId === "litellm" && remoteConfigSettings?.liteLlmBaseUrl !== undefined}
					initialValue={config?.baseUrl}
					label={baseUrlField.label}
					onChange={handleBaseUrlChange}
					onClear={handleBaseUrlClear}
					placeholder={baseUrlField.placeholder}
				/>
			)}

			{isLocalInference && (
				<details style={{ marginTop: 12 }}>
					<summary>Provider-specific connection settings</summary>
					{providerId === "ollama" && (
						<DebouncedTextField
							initialValue={String(apiConfiguration?.requestTimeoutMs ?? 300000)}
							onChange={(value) => {
								const timeout = Number(value)
								if (
									Number.isSafeInteger(timeout) &&
									timeout > 0 &&
									timeout !== (apiConfiguration?.requestTimeoutMs ?? 300000)
								)
									handleFieldChange("requestTimeoutMs", timeout)
							}}>
							<span>Request timeout (ms)</span>
						</DebouncedTextField>
					)}
					<DebouncedTextField
						initialValue={JSON.stringify(config?.headers ?? {}, null, 2)}
						onChange={(value) => {
							try {
								const headers = JSON.parse(value || "{}")
								if (
									!headers ||
									typeof headers !== "object" ||
									Array.isArray(headers) ||
									Object.values(headers).some((value) => typeof value !== "string")
								)
									throw new Error("Headers must be a JSON object of strings")
								if (JSON.stringify(headers) !== JSON.stringify(config?.headers ?? {}))
									void write({ headers })
										.then(() => setConnectionError(undefined))
										.catch((error) =>
											setConnectionError(error instanceof Error ? error.message : String(error)),
										)
							} catch (error) {
								setConnectionError(error instanceof Error ? error.message : String(error))
							}
						}}>
						<span>Custom headers (JSON)</span>
					</DebouncedTextField>
					{connectionError && <p role="alert">{connectionError}</p>}
				</details>
			)}
			{(showModelOptions || isLocalInference) && (
				<>
					<ModelPickerWithManualEntry
						allowsCustomIds={allowsCustomIds}
						error={error}
						isLoading={isLoading}
						isStale={isStale}
						models={models}
						onSelect={handleModelSelect}
						selectedModel={pickerSelection}
						selectedModelSuffix={
							isLocalInference && nativeModelIsActive
								? nativeConfig?.localInferenceProfile === "p1"
									? " (P1)"
									: nativeConfig?.localInferenceProfile === "p2"
										? " (C)"
										: ""
								: ""
						}
					/>

					{isLocalInference && (
						<LocalInferenceSettingsForm
							config={nativeConfig}
							selectedModelId={pickerSelection.modelId}
							write={write}
						/>
					)}
					{isLocalInference && (
						<LocalModelCostSettings
							disabled={!committedSelection || !nativeModelIsActive}
							key={`${providerId}:${selectedModel.modelId}`}
							modelInfo={selectedModel.modelInfo}
							onSave={(overrides) => commitModelSelection({ modelId: selectedModel.modelId, overrides })}
							overrides={fromProtobufModelOverrides(committedSelection?.overrides)}
						/>
					)}
					{!isLocalInference && selectedModel.modelInfo.supportsReasoning === true && (
						<ReasoningEffortSelector
							currentMode={currentMode}
							onEffortChange={(effort) => {
								void write({
									reasoning: {
										enabled: effort !== "none",
										effort: effort !== "none" ? effort : undefined,
									},
								}).catch((err) => console.error(`Failed to update ${providerName} reasoning effort:`, err))
							}}
						/>
					)}

					{!isLocalInference && (
						<ModelInfoView
							isPopup={isPopup}
							modelInfo={selectedModel.modelInfo}
							selectedModelId={selectedModel.modelId}
						/>
					)}
				</>
			)}
		</div>
	)
}
