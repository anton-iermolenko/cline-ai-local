import { StateManager } from "@/core/storage/StateManager"

/**
 * Cloud sessions rollout has been retired in this local build; the feature is
 * permanently unavailable and no Cline control-plane flag is consulted.
 */
export function isCloudSessionsFeatureAvailable(): boolean {
	return false
}

/** Whether cloud sessions are both available and turned on by the user in Settings. */
export function isCloudSessionsFeatureEnabled(): boolean {
	return false
}
