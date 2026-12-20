import {
	hasLocalInferenceTokenCounter,
	isLocalHostingProvider,
} from "@cline/shared";
import { describe, expect, it } from "vitest";
import { normalizeLocalInferenceRequest } from "./local-inference";

const settings = { contextWindow: 40000, maxOutputTokens: 8000 };
const body = {
	model: "fixture",
	messages: [{ role: "user", content: "hello" }],
	max_tokens: 8000,
};

describe.each([
	"seppia",
	"omlx",
] as const)("%s counted Messages controls", (engine) => {
	it("is available in Local Only and declares a counter", () => {
		expect(isLocalHostingProvider(engine)).toBe(true);
		expect(hasLocalInferenceTokenCounter(engine)).toBe(true);
		expect(
			hasLocalInferenceTokenCounter(engine, { inputTokenCounting: false }),
		).toBe(false);
	});
	it("uses typed thinking controls without changing prompt content", () => {
		const normalized = normalizeLocalInferenceRequest(body, engine, {
			...settings,
			thinking: true,
			thinkingBudgetTokens: 2048,
		});
		expect(normalized.thinking).toEqual({
			type: "enabled",
			budget_tokens: 2048,
		});
		expect(normalized.messages).toBe(body.messages);
		expect(normalized).not.toHaveProperty("chat_template_kwargs");
	});
	it("leaves an unknown model's thinking default to the server", () => {
		expect(
			normalizeLocalInferenceRequest(
				{ ...body, thinking: { type: "enabled", budget_tokens: 1024 } },
				engine,
				settings,
			),
		).not.toHaveProperty("thinking");
	});
	it("locks compaction thinking off despite saved effort and budget", () => {
		const normalized = normalizeLocalInferenceRequest(body, engine, {
			...settings,
			profileId: "p2",
			thinking: true,
			reasoningEffort: "high",
			thinkingBudgetTokens: 2048,
		});
		expect(normalized.thinking).toEqual({ type: "disabled" });
		expect(normalized).not.toHaveProperty("reasoning_effort");
	});
	it("refuses template overrides that the count API would omit", () => {
		expect(() =>
			normalizeLocalInferenceRequest(
				{ ...body, chat_template_kwargs: { custom: true } },
				engine,
				settings,
			),
		).toThrow("chat template overrides");
	});
});

it("maps oMLX effort into the field its counter and generation both accept", () => {
	expect(
		normalizeLocalInferenceRequest(body, "omlx", {
			...settings,
			reasoningEffort: "high",
		}),
	).toMatchObject({ output_config: { effort: "high" } });
});
it("rejects unsupported oMLX samplers and Seppia Messages effort", () => {
	expect(() =>
		normalizeLocalInferenceRequest(body, "omlx", { ...settings, minP: 0.1 }),
	).toThrow("min_p");
	expect(() =>
		normalizeLocalInferenceRequest(body, "seppia", {
			...settings,
			reasoningEffort: "high",
		}),
	).toThrow("not reasoning effort");
});
