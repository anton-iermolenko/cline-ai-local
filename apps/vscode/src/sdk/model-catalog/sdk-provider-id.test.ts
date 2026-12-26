import { describe, expect, it } from "vitest"
import { parseProviderId } from "./provider-id"
import { toSdkProviderId } from "./sdk-provider-id"

describe("toSdkProviderId", () => {
	it("passes through local provider ids unchanged", () => {
		expect(toSdkProviderId(parseProviderId("ollama"))).toBe("ollama")
		expect(toSdkProviderId("litellm")).toBe("litellm")
		expect(toSdkProviderId("openai-compatible")).toBe("openai-compatible")
	})

	it("maps the legacy openai alias to the SDK's openai-compatible built-in", () => {
		expect(toSdkProviderId(parseProviderId("openai"))).toBe("openai-compatible")
		expect(toSdkProviderId("openai")).toBe("openai-compatible")
	})

	it("maps the ninfer alias to the SDK's ninfer-all built-in", () => {
		expect(toSdkProviderId(parseProviderId("ninfer"))).toBe("ninfer-all")
	})
})
