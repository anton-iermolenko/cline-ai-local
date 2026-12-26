import type { ApiConfiguration } from "@shared/api"
import { describe, expect, it } from "vitest"
import { getModeSpecificFields } from "../providerUtils"

describe("getModeSpecificFields", () => {
	it("returns undefined provider-specific fields when apiConfiguration is undefined", () => {
		const fields = getModeSpecificFields(undefined, "plan")
		expect(fields.apiProvider).toBeUndefined()
		expect(fields.openAiModelId).toBeUndefined()
		expect(fields.ollamaModelId).toBeUndefined()
		expect(fields.liteLlmModelId).toBeUndefined()
	})

	it("isolates plan and act model selections", () => {
		const apiConfiguration: ApiConfiguration = {
			planModeApiProvider: "openai-compatible",
			planModeOpenAiModelId: "plan-model",
			actModeApiProvider: "ollama",
			actModeOllamaModelId: "act-model",
		}

		const planFields = getModeSpecificFields(apiConfiguration, "plan")
		expect(planFields.apiProvider).toBe("openai-compatible")
		expect(planFields.openAiModelId).toBe("plan-model")
		expect(planFields.ollamaModelId).toBeUndefined()

		const actFields = getModeSpecificFields(apiConfiguration, "act")
		expect(actFields.apiProvider).toBe("ollama")
		expect(actFields.ollamaModelId).toBe("act-model")
		expect(actFields.openAiModelId).toBeUndefined()
	})
})
