import { describe, expect, it, vi } from "vitest"
import type { EffectiveProviderConfig, ProviderConfigStore } from "@/sdk/model-catalog/contracts"
import { parseProviderId } from "@/sdk/model-catalog/provider-id"
import { normalizeProviderSwitchModel } from "../providerSwitchNormalization"

function makeStore(config: EffectiveProviderConfig): ProviderConfigStore {
	return {
		read: vi.fn(() => config),
		readSelection: vi.fn(() => undefined),
		subscribe: vi.fn(() => ({ dispose: vi.fn() })),
		write: vi.fn(() => config),
		commitSelection: vi.fn(),
	}
}

describe("normalizeProviderSwitchModel", () => {
	it("clears a stale model id when switching to vllm with no concrete default", () => {
		const providerId = parseProviderId("vllm")
		const store = makeStore({ providerId })

		const normalized = normalizeProviderSwitchModel(
			store,
			{ actModeApiProvider: "litellm" as never, actModeApiModelId: "stale-model-id" },
			{ actModeApiProvider: "vllm" as never, actModeApiModelId: undefined },
		)

		expect(normalized.actModeApiProvider).toBe("vllm")
		expect(normalized.actModeApiModelId).toBeUndefined()
	})

	it("restores a previously committed provider selection before falling back to the SDK default", () => {
		const providerId = parseProviderId("vllm")
		const store = makeStore({ providerId })
		vi.mocked(store.readSelection).mockReturnValue({
			providerId,
			modelId: "local-selected-model",
			modelInfo: { name: "Local selected model", contextWindow: 32_000, supportsPromptCache: false },
		})

		const normalized = normalizeProviderSwitchModel(
			store,
			{ actModeApiProvider: "litellm" as never, actModeApiModelId: "stale-model-id" },
			{ actModeApiProvider: "vllm" as never, actModeApiModelId: undefined },
		)

		expect(normalized.actModeApiModelId).toBe("local-selected-model")
	})

	it("does not change model id when switching to a provider the SDK does not know", () => {
		// A custom/unregistered provider has no SDK catalog to resolve against, so
		// the generic model-id slot is left untouched.
		const providerId = parseProviderId("my-custom-provider")
		const store = makeStore({ providerId })

		const normalized = normalizeProviderSwitchModel(
			store,
			{ actModeApiProvider: "litellm" as never, actModeApiModelId: "stale-model-id" },
			{ actModeApiProvider: "my-custom-provider" as never },
		)

		expect(normalized).toEqual({ actModeApiProvider: "my-custom-provider" as never })
		expect(store.readSelection).not.toHaveBeenCalled()
	})

	it("normalizes plan mode independently when no concrete default exists", () => {
		const providerId = parseProviderId("vllm")
		const store = makeStore({ providerId })

		const normalized = normalizeProviderSwitchModel(
			store,
			{ planModeApiProvider: "llamacpp" as never, planModeApiModelId: "stale-plan-model" },
			{ planModeApiProvider: "vllm" as never, planModeApiModelId: undefined },
		)

		expect(normalized.planModeApiProvider).toBe("vllm")
		expect(normalized.planModeApiModelId).toBeUndefined()
	})
})
