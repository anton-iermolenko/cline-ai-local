import { applyLocalModelProfile } from "@cline/shared";
import { describe, expect, it, vi } from "vitest";
import {
	countLocalInferenceRequest,
	createLocalInferenceFetch,
	nativeCountingEnabled,
	normalizeLocalInferenceRequest,
} from "./local-inference";

const settings = { contextWindow: 40000, maxOutputTokens: 8000 };
const body = {
	model: "fixture",
	messages: [{ role: "user", content: "hello" }],
	max_tokens: 8000,
};
describe("local provider controls", () => {
	it("encodes ninfer-all thinking with its native Messages budget and preserves history", () => {
		expect(
			normalizeLocalInferenceRequest(body, "ninfer", {
				...settings,
				thinking: true,
				thinkingBudgetTokens: 2048,
				preserveThinking: true,
				reasoningEffort: "high",
				repeatPenalty: 1.2,
			}),
		).toMatchObject({
			thinking: { type: "enabled", budget_tokens: 2048 },
			chat_template_kwargs: {
				enable_thinking: true,
				preserve_thinking: true,
				reasoning_effort: "high",
			},
		});
		expect(
			normalizeLocalInferenceRequest(body, "ninfer", settings),
		).not.toHaveProperty("repeat_penalty");
		expect(() =>
			normalizeLocalInferenceRequest(body, "ninfer", {
				...settings,
				thinkingBudgetTokens: 100,
			}),
		).toThrow(/1,024/);
	});
	it("locks ninfer compaction off without a zero or invalid native budget", () => {
		const result = normalizeLocalInferenceRequest(
			body,
			"ninfer",
			applyLocalModelProfile(
				{ ...settings, thinking: true, thinkingBudgetTokens: 3000 },
				"p2",
			),
		);
		expect(result.thinking).toEqual({ type: "disabled" });
		expect(result).not.toHaveProperty("thinking_budget");
		expect(result.chat_template_kwargs).toMatchObject({
			enable_thinking: false,
		});
	});
	it.each([
		"ollama",
		"lmstudio",
		"litellm",
		"openai-compatible",
	] as const)("does not claim a native counter for %s", (engine) => {
		expect(
			nativeCountingEnabled({ engine, baseUrl: "http://fixture/v1", settings }),
		).toBe(false);
	});
	it("maps Ollama profiles at the real native API boundary", async () => {
		const delegate = vi.fn(async (request: RequestInfo | URL) => {
			const sent = await (request as Request).json();
			expect(sent.options).toMatchObject({
				num_ctx: 40000,
				num_predict: 8000,
				top_k: 12,
				repeat_penalty: 1.1,
			});
			expect(sent.think).toBe(false);
			expect(sent).not.toHaveProperty("chat_template_kwargs");
			return new Response("ok");
		});
		await createLocalInferenceFetch(delegate as typeof fetch, {
			engine: "ollama",
			baseUrl: "http://fixture/api",
			settings: { ...settings, thinking: false, topK: 12, repeatPenalty: 1.1 },
		})("http://fixture/api/chat", {
			method: "POST",
			body: JSON.stringify(body),
		});
		expect(delegate).toHaveBeenCalledOnce();
	});
	it("rejects an Ollama token budget instead of pretending it works", () => {
		expect(() =>
			normalizeLocalInferenceRequest(body, "ollama", {
				...settings,
				thinkingBudgetTokens: 2000,
			}),
		).toThrow(/does not expose/);
	});
	it("uses a declared compatible-server budget field", () => {
		const configured = {
			...settings,
			thinking: true,
			thinkingBudgetTokens: 2048,
			thinkingBudgetField: "thinking_budget" as const,
		};
		expect(
			normalizeLocalInferenceRequest(body, "lmstudio", configured),
		).toMatchObject({
			thinking_budget: 2048,
			chat_template_kwargs: { enable_thinking: true },
		});
		expect(() =>
			normalizeLocalInferenceRequest(body, "openai-compatible", {
				...configured,
				thinkingBudgetField: "none",
			}),
		).toThrow(/supported provider/);
	});
	it("encodes LiteLLM thinking separately from effort", () => {
		const result = normalizeLocalInferenceRequest(body, "litellm", {
			...settings,
			thinking: true,
			thinkingBudgetTokens: 2048,
		});
		expect(result.thinking).toEqual({ type: "enabled", budget_tokens: 2048 });
		expect(result).not.toHaveProperty("chat_template_kwargs");
	});
	it("counts ninfer Messages with media/tools unchanged and verifies live context", async () => {
		const nativeBody = {
			...body,
			tools: [{ name: "inspect", input_schema: { type: "object" } }],
			messages: [
				{
					role: "user",
					content: [
						{
							type: "image",
							source: {
								type: "base64",
								media_type: "image/png",
								data: "fixture",
							},
						},
					],
				},
			],
		};
		const fetcher = vi.fn(
			async (url: RequestInfo | URL, init?: RequestInit) => {
				if (String(url).endsWith("/messages/count_tokens")) {
					expect(JSON.parse(String(init?.body))).toEqual(nativeBody);
					return Response.json({ input_tokens: 1234 });
				}
				expect(String(url)).toBe("http://fixture/mount/v1/models");
				return Response.json({
					data: [{ id: "fixture", max_model_len: 32000 }],
				});
			},
		);
		const count = await countLocalInferenceRequest(
			fetcher as typeof fetch,
			nativeBody,
			new Headers(),
			new AbortController().signal,
			{ engine: "ninfer", baseUrl: "http://fixture/mount/v1", settings },
		);
		expect(count).toMatchObject({
			inputTokens: 1234,
			contextWindow: 32000,
			maxOutputTokens: 8000,
			source: "tokenized",
		});
		expect(count.maxInputTokens).toBeLessThan(24000);
	});
});

it("uses LiteLLM's full-request counter with conservative estimated margins", async () => {
	const fetcher = vi.fn(
		async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
			expect(String(url)).toBe("http://proxy/mount/utils/token_counter");
			expect(JSON.parse(String(init?.body))).toEqual(body);
			return Response.json({ total_tokens: 1234, request_model: "fixture" });
		},
	);
	const opts = {
		engine: "litellm" as const,
		baseUrl: "http://proxy/mount/v1",
		settings: {
			...settings,
			inputTokenCounting: false,
			useServerTokenCounter: true,
		},
	};
	expect(nativeCountingEnabled(opts)).toBe(true);
	const count = await countLocalInferenceRequest(
		fetcher as typeof fetch,
		body,
		new Headers(),
		new AbortController().signal,
		opts,
	);
	expect(count).toMatchObject({
		inputTokens: 1234,
		source: "bounded",
		contextWindow: 40000,
		compactionBufferTokens: 2048,
	});
});
