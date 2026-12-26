import { describe, it } from "bun:test"
import { expect } from "chai"
import { getProviderDefaultModelId, getProviderModelIdKey } from "../provider-keys"

describe("Provider key mapping", () => {
	it("uses provider-specific model keys for local inference providers", () => {
		expect(getProviderModelIdKey("openai-compatible", "act")).to.equal("actModeOpenAiModelId")
		expect(getProviderModelIdKey("ollama", "plan")).to.equal("planModeOllamaModelId")
		expect(getProviderModelIdKey("lmstudio", "act")).to.equal("actModeLmStudioModelId")
		expect(getProviderModelIdKey("litellm", "plan")).to.equal("planModeLiteLlmModelId")
	})

	it("returns generic model keys for other local providers", () => {
		expect(getProviderModelIdKey("vllm", "act")).to.equal("actModeApiModelId")
		expect(getProviderModelIdKey("llamacpp", "plan")).to.equal("planModeApiModelId")
	})

	it("returns empty defaults for local-only providers without a catalog default", () => {
		expect(getProviderDefaultModelId("ollama")).to.equal("")
		expect(getProviderDefaultModelId("lmstudio")).to.equal("")
	})
})
