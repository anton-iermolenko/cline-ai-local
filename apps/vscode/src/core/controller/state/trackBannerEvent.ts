import { Empty } from "@/shared/proto/cline/common"
import type { TrackBannerEventRequest } from "@/shared/proto/cline/state"
import { Logger } from "@/shared/services/Logger"
import type { Controller } from ".."

/**
 * Tracks a banner event (e.g., dismiss, click)
 * @param controller The controller instance
 * @param request The request containing banner ID and event type
 * @returns Empty response
 */
export async function trackBannerEvent(_controller: Controller, _request: TrackBannerEventRequest): Promise<Empty> {
	return {}
}
