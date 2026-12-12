import type { Mode } from "@shared/storage/types"
import { GenericProviderSettings } from "./GenericProviderSettings"

export const LiteLlmProvider = (props: { showModelOptions: boolean; isPopup?: boolean; currentMode: Mode }) => (
	<GenericProviderSettings
		{...props}
		allowsCustomIds
		baseUrlField={{ label: "Server URL", placeholder: "http://localhost:4000/v1" }}
		providerId="litellm"
		providerName="LiteLLM"
	/>
)
