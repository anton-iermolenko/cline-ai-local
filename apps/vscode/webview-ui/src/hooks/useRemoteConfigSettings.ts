export interface RemoteConfigSetting {
	type: "rule" | "workflow" | "skill"
	name: string
	content: string
	enabled: boolean
	locked: boolean
	toggle: (enabled: boolean) => void
}

export interface RemoteConfigSettingsState {
	settings: RemoteConfigSetting[]
	isLoading: boolean
	error?: string
}

/**
 * Managed remote configuration has been retired in this local build. The
 * settings surface reports an empty, unloaded state and makes no requests.
 */
export default function useRemoteConfigSettings(_isVisible: boolean): RemoteConfigSettingsState {
	return { settings: [], isLoading: false }
}
