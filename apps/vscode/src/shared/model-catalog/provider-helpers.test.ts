import { describe, expect, it } from "vitest"
import { toLegacyApiProvider } from "./provider-helpers"

describe("toLegacyApiProvider", () => {
	it("folds the legacy openai alias to openai-compatible", () => {
		expect(toLegacyApiProvider("openai")).toBe("openai-compatible")
		expect(toLegacyApiProvider("OpenAI")).toBe("openai-compatible")
	})

	it("folds the ninfer alias to ninfer-all", () => {
		expect(toLegacyApiProvider("ninfer")).toBe("ninfer-all")
	})

	it("passes through canonical local provider ids unchanged", () => {
		expect(toLegacyApiProvider("ollama")).toBe("ollama")
		expect(toLegacyApiProvider("litellm")).toBe("litellm")
		expect(toLegacyApiProvider("anthropic-compatible")).toBe("anthropic-compatible")
	})
})
