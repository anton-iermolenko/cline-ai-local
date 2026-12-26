import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Logger } from "../../shared/services/Logger"
import type { KnownProviderId } from "./contracts"
import { isKnownProviderId, parseProviderId } from "./provider-id"

let warnSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
	warnSpy = vi.spyOn(Logger, "warn").mockImplementation(() => {})
})

afterEach(() => {
	warnSpy.mockRestore()
})

describe("parseProviderId", () => {
	it("trims whitespace and lowercases the provider id", () => {
		expect(parseProviderId("  LiteLLM  ")).toBe("litellm")
		expect(parseProviderId("\tOLLAMA\n")).toBe("ollama")
	})

	it("accepts arbitrary custom provider ids", () => {
		expect(parseProviderId("  Custom-SDK-Provider  ")).toBe("custom-sdk-provider")
	})

	it("folds the legacy openai and ninfer aliases", () => {
		expect(parseProviderId("openai")).toBe("openai-compatible")
		expect(parseProviderId("  OpenAI-Compatible  ")).toBe("openai-compatible")
		expect(parseProviderId("ninfer")).toBe("ninfer-all")
		expect(warnSpy).not.toHaveBeenCalled()
	})

	it("warns once per non-empty unknown provider id", () => {
		parseProviderId("provider-id-test-unknown-a")
		parseProviderId("provider-id-test-unknown-a")
		parseProviderId("provider-id-test-unknown-b")
		parseProviderId("   ")

		const warnings = warnSpy.mock.calls.filter((call: unknown[]) => {
			const message = call[0]
			return typeof message === "string" && message.includes("provider-id-test-unknown-")
		})
		expect(warnings).toHaveLength(2)
	})

	it("does not warn for known local provider ids", () => {
		for (const id of ["ninfer-all", "qengine", "seppia", "omlx", "vllm", "llamacpp", "ollama", "lmstudio", "litellm", "openai-compatible", "anthropic-compatible"]) {
			parseProviderId(id)
		}
		expect(warnSpy).not.toHaveBeenCalled()
	})
})

describe("isKnownProviderId", () => {
	it("returns true for known local provider ids after parsing", () => {
		for (const id of ["vllm", "llamacpp", "qengine", "ollama", "litellm", "anthropic-compatible"]) {
			expect(isKnownProviderId(parseProviderId(id))).toBe(true)
		}
		expect(isKnownProviderId(parseProviderId("openai"))).toBe(true)
		expect(isKnownProviderId(parseProviderId("ninfer"))).toBe(true)
	})

	it("returns false for a custom provider id", () => {
		expect(isKnownProviderId(parseProviderId("provider-id-test-custom-provider"))).toBe(false)
	})

	it("acts as a type predicate", () => {
		const id = parseProviderId("litellm")
		if (!isKnownProviderId(id)) {
			throw new Error("expected litellm to be known")
		}
		const knownProviderId: KnownProviderId = id
		expect(knownProviderId).toBe("litellm")
	})
})
