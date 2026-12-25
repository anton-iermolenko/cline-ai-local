/**
 * Local no-op compatibility layer for the example VS Code extension. This
 * sample no longer ships or connects to a reporting service.
 */
export interface ITelemetryService {
	isEnabled(): boolean
	capture(input: { event: string; properties?: Record<string, unknown> }): void
	setDistinctId(id?: string): void
	setMetadata(metadata: Record<string, unknown>): void
	updateMetadata(metadata: Record<string, unknown>): void
	setCommonProperties(properties: Record<string, unknown>): void
	updateCommonProperties(properties: Record<string, unknown>): void
	flush(): Promise<void>
	dispose(): Promise<void>
	[key: string]: unknown
}

export type ConfiguredTelemetryHandle = {
	telemetry: ITelemetryService
	flush(): Promise<void>
	dispose(): Promise<void>
}

export type TelemetryMetadata = Record<string, unknown>

export interface VscodeTelemetryOptions {
	extensionVersion: string
	clineType: string
	platform: string
	platformVersion: string
	osType?: string
	osVersion?: string
	isRemoteWorkspace?: boolean
}

export type VscodeTelemetryHandle = ConfiguredTelemetryHandle

const NOOP_TELEMETRY: ITelemetryService = {
	isEnabled: () => false,
	capture: () => {},
	setDistinctId: () => {},
	setMetadata: () => {},
	updateMetadata: () => {},
	setCommonProperties: () => {},
	updateCommonProperties: () => {},
	flush: async () => {},
	dispose: async () => {},
}

export function createVscodeTelemetry(_options: VscodeTelemetryOptions): VscodeTelemetryHandle {
	return createConfiguredTelemetryHandle()
}

export function createConfiguredTelemetryService(_options?: unknown): {
	telemetry: ITelemetryService
	flush(): Promise<void>
	dispose(): Promise<void>
} {
	return createConfiguredTelemetryHandle()
}

export function createConfiguredTelemetryHandle(_config?: unknown): ConfiguredTelemetryHandle {
	return { telemetry: NOOP_TELEMETRY, flush: async () => {}, dispose: async () => {} }
}

export function createClineTelemetryServiceConfig(_config?: unknown): Record<string, unknown> {
	return {}
}

export function createClineTelemetryServiceMetadata(_metadata?: unknown): Record<string, unknown> {
	return {}
}

export function captureExtensionActivated(_telemetry?: unknown): void {}
