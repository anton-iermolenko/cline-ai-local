import type { Mode } from "@shared/storage/types"
import { GenericProviderSettings } from "./GenericProviderSettings"

export const LMStudioProvider = (props: { showModelOptions: boolean; isPopup?: boolean; currentMode: Mode }) => (
	<GenericProviderSettings
		{...props}
		allowsCustomIds
		baseUrlField={{ label: "Server URL", placeholder: "http://localhost:1234/v1" }}
		providerId="lmstudio"
		providerName="LM Studio"
	/>
)
