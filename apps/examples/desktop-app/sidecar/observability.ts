import { ProviderSettingsManager, setSdkLogger } from "@cline/core"
import { resolveDesktopUserContext } from "./client-context"
import { createDesktopLoggerAdapter, type DesktopLoggerAdapter } from "./logging"

export interface DesktopObservability {
	readonly logger: DesktopLoggerAdapter["core"]
	readonly userContext?: ReturnType<typeof resolveDesktopUserContext>
	dispose(): Promise<void>
}

export function createDesktopObservability(): DesktopObservability {
	const loggerAdapter = createDesktopLoggerAdapter()
	const logger = loggerAdapter.core
	setSdkLogger(logger)

	const auth = new ProviderSettingsManager().getProviderSettings("cline")?.auth
	const userContext = resolveDesktopUserContext({
		accountId: auth?.accountId,
		organizationId: auth?.organizationId,
	})

	let disposed = false
	return {
		logger,
		userContext,
		async dispose() {
			if (disposed) return
			disposed = true
			setSdkLogger(undefined)
			loggerAdapter.dispose()
		},
	}
}
