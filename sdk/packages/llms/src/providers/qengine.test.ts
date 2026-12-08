import type { AgentModelRequest } from "@cline/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGateway } from "./gateway";

const baseUrl = "http://qengine-fixture/mount/v1";
const settings = {
	contextWindow: 40000,
	maxOutputTokens: 2000,
	thinking: true,
	thinkingBudgetTokens: 256,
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
function fixture(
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
						{ id: "fixture", max_model_len: 40000, max_prompt_tokens: 37800 },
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
				providerId: "qengine",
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
						maxOutputTokens: 2000,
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
			providerId: "qengine",
			modelId: "fixture",
		}),
	};
}
afterEach(() => vi.unstubAllEnvs());
describe("QEngine native count adapter", () => {
	it("counts the actual Messages payload and sends the identical payload for generation", async () => {
		vi.stubEnv("ANTHROPIC_API_KEY", "cloud-key-must-not-reach-local-server");
		const { model, gateway, calls } = fixture();
		const count = await model.countInputTokens!(request);
		expect(count).toMatchObject({
			inputTokens: 1234,
			source: "tokenized",
			contextWindow: 40000,
			maxInputTokens: 37800,
			maxOutputTokens: 2000,
		});
		expect(calls.map((c) => c.url)).toEqual([
			`${baseUrl}/messages/count_tokens`,
			`${baseUrl}/models`,
		]);
		const countBody = calls[0].body;
		expect(countBody).toMatchObject({
			max_tokens: 2000,
			thinking_budget: 256,
			top_k: 12,
			loop_guard: false,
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
			providerId: "qengine",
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
			thinking_budget: 0,
			reasoning_effort: "none",
			chat_template_kwargs: { enable_thinking: false },
			loop_guard: false,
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
			providerId: "qengine",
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
