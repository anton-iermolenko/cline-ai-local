import type { BasicLogger } from "@cline/core"

export type FeatureFlagsContext = Record<string, unknown>
export type FeatureFlagPayload = boolean | string | number | Record<string, unknown> | undefined

export interface FeatureFlagsService {
	getBooleanFlagEnabled(_flag: string): boolean
	getFlagPayload(_flag: string): FeatureFlagPayload
	poll(): Promise<void>
	setContext(_context: FeatureFlagsContext): void
	dispose(): Promise<void>
	hydrateCache(_cache: unknown): void
}

export type FeatureFlagsSnapshot = {
	flags: Record<string, FeatureFlagPayload>
}

const staticFeatureFlagsService: FeatureFlagsService = {
	getBooleanFlagEnabled: () => false,
	getFlagPayload: () => false,
	poll: async () => {},
	setContext: () => {},
	dispose: async () => {},
	hydrateCache: () => {},
}

export function getDesktopFeatureFlagsContext(): FeatureFlagsContext {
	return { clientName: "cline-code" }
}

export function getDesktopFeatureFlagsService(_options?: {
	logger?: BasicLogger
}): FeatureFlagsService {
	return staticFeatureFlagsService
}

export async function disposeDesktopFeatureFlagsService(): Promise<void> {}

export function setDesktopFeatureFlagsAccountContext(
	_account: { id?: string; email?: string },
	_options?: { logger?: BasicLogger },
): boolean {
	return false
}

export function buildFeatureFlagsSnapshot(_service: FeatureFlagsService): FeatureFlagsSnapshot {
	return { flags: {} }
}

export async function refreshDesktopFeatureFlags(_options?: {
	logger?: BasicLogger
}): Promise<FeatureFlagsSnapshot> {
	return { flags: {} }
}

export async function identifyDesktopFeatureFlagsAccount(
	_account: { id?: string; email?: string },
	_options?: { logger?: BasicLogger },
): Promise<void> {}

export function resetDesktopFeatureFlagsForTesting(): void {}

export function readCloudAgentsEnvOverride(): boolean | undefined {
	return false
}

/** Cloud agents rollout is retired in this local build. */
export function isCloudAgentsEnabled(_options?: {
	logger?: BasicLogger
}): boolean {
	return false
}
