import type { ProviderListing } from "@shared/proto/cline/models"
import { describe, expect, it } from "vitest"
import {
	getFallbackGenericProviderSettings,
	getGenericProviderSettings,
	hasCustomProviderSettings,
	isGenericProviderListing,
} from "./providerSettingsRegistry"

function listing(overrides: Partial<ProviderListing>): ProviderListing {
	return {
		allowsCustomModelIds: false,
		id: "deepseek",
		name: "DeepSeek",
		protocol: "openai-chat",
		...overrides,
	}
}

describe("providerSettingsRegistry", () => {
it("allows future simple SDK providers to use the generic fallback", () => {
		const futureProvider = listing({
			allowsCustomModelIds: true,
			id: "future-simple-provider",
			name: "Future Simple Provider",
			protocol: "openai-chat",
		})

		expect(isGenericProviderListing(futureProvider)).toBe(true)
		expect(getGenericProviderSettings("future-simple-provider", futureProvider)).toEqual({
			allowsCustomIds: true,
			providerId: "future-simple-provider",
			providerName: "Future Simple Provider",
		})
	})

	it("requires listing metadata that proves the provider has a supported simple protocol", () => {
		expect(
			getGenericProviderSettings("unknown", listing({ id: "unknown", name: "Unknown", protocol: undefined })),
		).toBeUndefined()
		expect(
			getGenericProviderSettings("unknown", listing({ id: "unknown", name: "Unknown", protocol: "custom" })),
		).toBeUndefined()
		expect(
			getGenericProviderSettings("other", listing({ id: "unknown", name: "Unknown", protocol: "openai-chat" })),
		).toBeUndefined()
	})

})
