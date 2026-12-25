import { afterEach, beforeEach, describe, it } from "bun:test"
import { expect } from "chai"
import { HostProvider } from "@/hosts/host-provider"
import { HostRegistryInfo } from "@/registry"
import {
	getDeviceId,
	getDistinctId,
	initializeDistinctId,
	setDistinctId,
} from "@/services/logging/distinctId"

describe("distinctId", () => {
	const MOCK_UUID = "mock-uuid-12345678-1234-1234-1234-123456789012"
	const mockUuidGenerator = () => MOCK_UUID
	let hostProviderInitialized = false

	beforeEach(() => {
		if (!HostProvider.isInitialized()) {
			const mockHostBridge: any = {
				workspaceClient: {},
				envClient: {
					getHostVersion: async () => ({
						clineVersion: "1.0.0",
						platform: "darwin",
						clineType: "vscode",
					}),
				},
				windowClient: {},
				diffClient: {},
			}

			HostProvider.initialize(
				() => null as any,
				() => null as any,
				() => null as any,
				mockHostBridge,
				() => {},
				async () => "http://localhost",
				async () => "",
				"/test/extension",
				"/test/storage",
			)
			hostProviderInitialized = true
		}
		setDistinctId("")
	})

	afterEach(() => {
		if (hostProviderInitialized) {
			HostProvider.reset()
			hostProviderInitialized = false
		}
	})

	it("generates a local identifier during initialization", async () => {
		await initializeDistinctId(undefined, mockUuidGenerator)

		expect(getDistinctId()).to.equal(MOCK_UUID)
		expect(getDeviceId()).to.equal(MOCK_UUID)
		expect(HostRegistryInfo.get()?.distinctId).to.equal(MOCK_UUID)
	})

	it("allows callers to override the in-memory identifier", () => {
		setDistinctId("existing-distinct-id-123")

		expect(getDistinctId()).to.equal("existing-distinct-id-123")
	})
})
