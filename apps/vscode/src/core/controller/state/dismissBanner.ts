import type { StringRequest } from "@/shared/proto/cline/common"
import { Empty } from "@/shared/proto/cline/common"
import { Logger } from "@/shared/services/Logger"
import type { Controller } from ".."

/**
 * Dismisses a banner and sends diagnostics
 * @param controller The controller instance
 * @param request The request containing the banner ID to dismiss
 * @returns Empty response
 */
export async function dismissBanner(_controller: Controller, request: StringRequest): Promise<Empty> {
	void request
	return {}
}
