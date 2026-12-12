import type { Mode } from "@shared/storage/types"
import { GenericProviderSettings } from "./GenericProviderSettings"

export const OllamaProvider = (props: { showModelOptions: boolean; isPopup?: boolean; currentMode: Mode }) => (
	<GenericProviderSettings
		{...props}
		allowsCustomIds
		baseUrlField={{ label: "Server URL", placeholder: "http://localhost:11434" }}
		providerId="ollama"
		providerName="Ollama"
	/>
)
