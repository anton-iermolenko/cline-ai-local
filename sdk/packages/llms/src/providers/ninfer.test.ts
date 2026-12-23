import type { AgentModelRequest } from "@cline/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGateway } from "./gateway";

const baseUrl = "http://ninfer-fixture/mount/v1";
const settings = {
	contextWindow: 40000,
	maxOutputTokens: 8000,
	thinking: true,
	thinkingBudgetTokens: 2048,
	topK: 12,
};
const request: AgentModelRequest = {
	systemPrompt: "System instructions",
	messages: [
		{
			id: "u1",
			createdAt: 0,
			role: "user",
			content: [
				{ type: "text", text: "Inspect this" },
				{
					type: "image",
					image: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
					mediaType: "image/png",
				},
			],
		},
		{
			id: "a1",
			createdAt: 0,
			role: "assistant",
			content: [
				{ type: "reasoning", text: "Use the tool" },
				{
					type: "tool-call",
					toolCallId: "call1",
					toolName: "probe",
					input: { key: "value" },
				},
			],
		},
		{
			id: "t1",
			createdAt: 0,
			role: "tool",
			content: [
				{
					type: "tool-result",
					toolCallId: "call1",
					toolName: "probe",
					output: "result",
				},
			],
		},
	],
	tools: [
		{
			name: "probe",
			description: "Inspect a value",
			inputSchema: {
				type: "object",
				properties: { key: { type: "string" } },
				required: ["key"],
			},
		},
	],
};
function streamResponse() {
	const events = [
		{
			type: "message_start",
			message: {
				id: "fixture",
				type: "message",
				role: "assistant",
				model: "fixture",
				content: [],
				stop_reason: null,
				stop_sequence: null,
				usage: { input_tokens: 1234, output_tokens: 0 },
			},
		},
		{
			type: "content_block_start",
			index: 0,
			content_block: { type: "text", text: "" },
		},
		{
			type: "content_block_delta",
			index: 0,
			delta: { type: "text_delta", text: "hello" },
		},
		{ type: "content_block_stop", index: 0 },
		{
			type: "message_delta",
			delta: { stop_reason: "end_turn", stop_sequence: null },
			usage: { output_tokens: 7 },
		},
		{ type: "message_stop" },
	];
	return new Response(
		events
			.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
			.join(""),
		{ headers: { "Content-Type": "text/event-stream" } },
	);
}
function createFixture(
	providerId: "ninfer" | "seppia" | "omlx" | "anthropic-compatible",
	options: {
		count?: unknown;
		status?: number;
		apiKey?: string;
		profileId?: "p2";
	} = {},
) {
	const calls: {
		url: string;
		body?: Record<string, unknown>;
		headers: Headers;
	}[] = [];
	const fetcher = vi.fn(
		async (input: RequestInfo | URL, init?: RequestInit) => {
			const req = input instanceof Request ? input : new Request(input, init);
			const body =
				req.method === "POST"
					? ((await req.json()) as Record<string, unknown>)
					: undefined;
			calls.push({ url: req.url, body, headers: req.headers });
			if (req.url === `${baseUrl}/messages/count_tokens`)
				return Response.json(
					{ input_tokens: options.count ?? 1234 },
					{ status: options.status ?? 200 },
				);
			if (req.url === `${baseUrl}/models`)
				return Response.json({
					data: [
						{ id: "fixture", max_model_len: 40000, max_prompt_tokens: 30000 },
					],
				});
			if (req.url === `${baseUrl}/messages`) return streamResponse();
			throw new Error(`Unexpected endpoint ${req.url}`);
		},
	) as typeof fetch;
	const gateway = createGateway({
		fetch: fetcher,
		providerConfigs: [
			{
				providerId,
				apiKey: options.apiKey,
				baseUrl,
				options: {
					localInference: {
						...settings,
						...(options.profileId ? { profileId: options.profileId } : {}),
					},
				},
				models: [
					{
						id: "fixture",
						contextWindow: 40000,
						maxOutputTokens: 8000,
						capabilities: ["tools", "images", "reasoning"],
					},
				],
			},
		],
	});
	return {
		calls,
		gateway,
		model: gateway.createAgentModel({
			providerId,
			modelId: "fixture",
		}),
	};
}
afterEach(() => vi.unstubAllEnvs());

describe("generic Anthropic-compatible Messages", () => {
	it("does not call an unavailable counter, streams Messages and preserves actual usage", async () => {
		const { model, calls } = createFixture("anthropic-compatible", {
			apiKey: "proxy-key",
		});
		expect(await model.countInputTokens!(request)).toBeUndefined();
		expect(calls).toHaveLength(0);
		const events = [];
		for await (const event of await model.stream(request)) events.push(event);
		expect(calls.map((call) => call.url)).toEqual([`${baseUrl}/messages`]);
		expect(calls[0].headers.get("authorization")).toBe("Bearer proxy-key");
		expect(calls[0].body).toMatchObject({
			model: "fixture",
			max_tokens: 8000,
			thinking: { type: "enabled", budget_tokens: 2048 },
		});
		expect(calls[0].body).not.toHaveProperty("chat_template_kwargs");
		expect(JSON.stringify(calls[0].body)).toContain("tool_result");
		expect(JSON.stringify(calls[0].body)).toContain("image/png");
		expect(events).toContainEqual(
			expect.objectContaining({
				type: "usage",
				usage: expect.objectContaining({ inputTokens: 1234, outputTokens: 7 }),
			}),
		);
	});
	it("uses the non-thinking compaction profile on the Messages route", async () => {
		const { model, calls } = createFixture("anthropic-compatible", {
			profileId: "p2",
		});
		for await (const _event of await model.stream(request)) {
			/* consume stream */
		}
		expect(calls).toHaveLength(1);
		expect(calls[0].body?.thinking).toEqual({ type: "disabled" });
		expect(calls[0].body).not.toHaveProperty("reasoning_effort");
	});
});
describe.each([
	"ninfer",
	"seppia",
	"omlx",
] as const)("%s native Messages count adapter", (providerId) => {
	const fixture = (options: Parameters<typeof createFixture>[1] = {}) =>
		createFixture(providerId, options);
	it("counts the actual Messages payload and sends the identical payload for generation", async () => {
		vi.stubEnv("ANTHROPIC_API_KEY", "cloud-key-must-not-reach-local-server");
		const { model, gateway, calls } = fixture();
		const count = await model.countInputTokens!(request);
		expect(count).toMatchObject({
			inputTokens: 1234,
			source: "tokenized",
			contextWindow: 40000,
			maxInputTokens: 30000,
			maxOutputTokens: 8000,
		});
		expect(calls.map((c) => c.url)).toEqual([
			`${baseUrl}/messages/count_tokens`,
			`${baseUrl}/models`,
		]);
		const countBody = calls[0].body;
		expect(countBody).toMatchObject({
			max_tokens: 8000,
			thinking: { type: "enabled", budget_tokens: 2048 },
			top_k: 12,
		});
		expect(countBody?.system).toBeDefined();
		expect(countBody?.tools).toHaveLength(1);
		expect(JSON.stringify(countBody)).toContain("tool_result");
		expect(JSON.stringify(countBody)).toContain("Use the tool");
		expect(JSON.stringify(countBody)).toContain("image/png");
		expect(calls[0].headers.get("x-api-key")).not.toBe(
			"cloud-key-must-not-reach-local-server",
		);
		const events = [];
		for await (const event of await gateway.stream({
			providerId,
			modelId: "fixture",
			...request,
		}))
			events.push(event);
		expect(calls.at(-1)?.url).toBe(`${baseUrl}/messages`);
		expect(calls.at(-1)?.body).toEqual(countBody);
		expect(events).toContainEqual(
			expect.objectContaining({ type: "text-delta", text: "hello" }),
		);
		expect(events).toContainEqual(
			expect.objectContaining({
				type: "usage",
				usage: expect.objectContaining({ inputTokens: 1234, outputTokens: 7 }),
			}),
		);
	});
	it("preserves proxy authentication and non-thinking compaction controls", async () => {
		const { model, calls } = fixture({
			apiKey: "fixture-proxy-key",
			profileId: "p2",
		});
		await model.countInputTokens!(request);
		expect(calls[0].body).toMatchObject({
			thinking: { type: "disabled" },
			...(providerId === "ninfer"
				? { chat_template_kwargs: { enable_thinking: false } }
				: {}),
		});
		expect(
			calls.every(
				(c) => c.headers.get("authorization") === "Bearer fixture-proxy-key",
			),
		).toBe(true);
	});
	it.each([
		404, 503,
	])("stops on a failed native counter (%s) without sending inference", async (status) => {
		const { model, calls } = fixture({ status });
		await expect(model.countInputTokens!(request)).rejects.toThrow(
			`HTTP ${status}`,
		);
		expect(calls.map((c) => c.url)).toEqual([
			`${baseUrl}/messages/count_tokens`,
		]);
	});
	it("blocks inference beyond the live prompt limit", async () => {
		const { gateway, calls } = fixture({ count: 39000 });
		const events = [];
		for await (const event of await gateway.stream({
			providerId,
			modelId: "fixture",
			...request,
		}))
			events.push(event);
		expect(calls.some((c) => c.url === `${baseUrl}/messages`)).toBe(false);
		expect(events).toContainEqual(
			expect.objectContaining({ type: "finish", reason: "error" }),
		);
	});
	it("rejects malformed counts instead of estimating", async () => {
		const { model, calls } = fixture({ count: "1234" });
		await expect(model.countInputTokens!(request)).rejects.toThrow(
			"invalid input tokens",
		);
		expect(calls.some((c) => c.url === `${baseUrl}/messages`)).toBe(false);
	});
});
