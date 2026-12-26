import type { AgentMessage, AgentModelEvent } from "@cline/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	createGateway,
	DEFAULT_GATEWAY_MAX_OUTPUT_FRACTION,
	DEFAULT_GATEWAY_MAX_OUTPUT_TOKENS,
	resolveGatewayRequestMaxTokens,
} from "./gateway";

const streamTextSpy = vi.fn();
const generateImageSpy = vi.fn();
const openaiCompatibleFactorySpy = vi.fn();
const openaiCompatibleSpy = vi.fn((modelId: string) => ({
	modelId,
	family: "openai-compatible",
}));

vi.mock("ai", async (importOriginal) => {
	const { APICallError, RetryError } =
		await importOriginal<typeof import("ai")>();
	return {
		APICallError,
		RetryError,
		jsonSchema: (schema: unknown, options: unknown) => ({
			jsonSchema: schema,
			...(options && typeof options === "object" ? options : {}),
		}),
		generateImage: (input: unknown) => generateImageSpy(input),
		streamText: (input: unknown) => streamTextSpy(input),
		wrapLanguageModel: ({ model }: { model: unknown }) => model,
	};
});

vi.mock("@ai-sdk/openai-compatible", () => ({
	createOpenAICompatible: (config: unknown) => {
		openaiCompatibleFactorySpy(config);
		return (modelId: string) => openaiCompatibleSpy(modelId);
	},
}));

async function* makeStreamParts(parts: unknown[]) {
	for (const part of parts) {
		yield part;
	}
}

async function* makeFailingStreamParts(error: unknown, parts: unknown[] = []) {
	for (const part of parts) {
		yield part;
	}
	throw error;
}

async function collect(
	iterable: AsyncIterable<AgentModelEvent>,
): Promise<AgentModelEvent[]> {
	const events: AgentModelEvent[] = [];
	for await (const event of iterable) {
		events.push(event);
	}
	return events;
}

const baseMessages: AgentMessage[] = [
	{
		id: "user_1",
		role: "user",
		content: [{ type: "text", text: "Hello" }],
		createdAt: Date.now(),
	},
];

function openaiCompatibleGateway() {
	return createGateway({
		providerConfigs: [
			{
				providerId: "openai-compatible",
				apiKey: "test-key",
				baseUrl: "http://127.0.0.1:8000/v1",
			},
		],
	});
}

describe("sdk-gateway", () => {
	beforeEach(() => {
		streamTextSpy.mockReset();
		generateImageSpy.mockReset();
		openaiCompatibleFactorySpy.mockReset();
		openaiCompatibleSpy.mockReset();
		openaiCompatibleSpy.mockImplementation((modelId: string) => ({
			modelId,
			family: "openai-compatible",
		}));
	});

	it("defaults to a fraction of the model's advertised output budget", () => {
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: undefined,
				model: { maxOutputTokens: 202_800, contextWindow: 202_800 },
				estimatedInputTokens: 1_000,
			}),
		).toBe(Math.floor(202_800 * DEFAULT_GATEWAY_MAX_OUTPUT_FRACTION));
	});

	it("never lowers the default below the flat cap for a model with a small output budget", () => {
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: undefined,
				model: { maxOutputTokens: 8_000, contextWindow: 200_000 },
				estimatedInputTokens: 1_000,
			}),
		).toBe(8_000);
	});

	it("falls back to the flat default when the model advertises no output budget", () => {
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: undefined,
				model: { contextWindow: 202_800 },
				estimatedInputTokens: 1_000,
			}),
		).toBe(DEFAULT_GATEWAY_MAX_OUTPUT_TOKENS);
	});

	it("honors an explicit caller default over the catalog fraction", () => {
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: undefined,
				defaultMaxOutputTokens: 16_000,
				model: { maxOutputTokens: 202_800, contextWindow: 202_800 },
				estimatedInputTokens: 1_000,
			}),
		).toBe(16_000);
	});

	it("lifts the default output cap above an explicit reasoning budget", () => {
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: undefined,
				reasoningBudgetTokens: 70_000,
				model: { maxOutputTokens: 202_800, contextWindow: 202_800 },
				estimatedInputTokens: 1_000,
				outputReserveTokens: 1_024,
			}),
		).toBe(71_024);
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: undefined,
				reasoningBudgetTokens: 50_000,
				model: { maxOutputTokens: 40_000, contextWindow: 202_800 },
				estimatedInputTokens: 1_000,
			}),
		).toBe(40_000);
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: 8_192,
				reasoningBudgetTokens: 50_000,
				model: { maxOutputTokens: 202_800, contextWindow: 202_800 },
				estimatedInputTokens: 1_000,
			}),
		).toBe(8_192);
	});

	it("resolves explicit request max tokens from model and context caps", () => {
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: 8_192,
				model: { maxOutputTokens: 202_800, contextWindow: 202_800 },
				estimatedInputTokens: 1_000,
			}),
		).toBe(8_192);
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: 202_800,
				model: { maxOutputTokens: 202_800, contextWindow: 202_800 },
				estimatedInputTokens: 201_500,
				outputReserveTokens: 1_024,
			}),
		).toBe(276);
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: undefined,
				model: {},
				estimatedInputTokens: 1_000,
			}),
		).toBeUndefined();
	});

	it("does not collapse to one output token when estimated input exceeds context", () => {
		const onContextOverflow = vi.fn();
		expect(
			resolveGatewayRequestMaxTokens({
				requestedMaxTokens: 8_192,
				model: { maxOutputTokens: 202_800, contextWindow: 10_000 },
				estimatedInputTokens: 9_500,
				outputReserveTokens: 1_024,
				onContextOverflow,
			}),
		).toBeUndefined();
		expect(onContextOverflow).toHaveBeenCalledWith({
			contextWindow: 10_000,
			estimatedInputTokens: 9_500,
			reserveTokens: 1_024,
		});
	});

	it("defaults max tokens to a fraction of the model output budget for custom providers", async () => {
		const createProvider = vi.fn(() => ({
			async *stream(request: { maxTokens?: number }) {
				expect(request.maxTokens).toBe(
					Math.floor(202_800 * DEFAULT_GATEWAY_MAX_OUTPUT_FRACTION),
				);
				yield { type: "finish", reason: "stop" } satisfies AgentModelEvent;
			},
		}));
		const gateway = createGateway({
			builtins: false,
			providers: [
				{
					manifest: {
						id: "custom-provider",
						name: "CustomProvider",
						defaultModelId: "large-output",
						models: [
							{
								id: "large-output",
								name: "Large Output",
								providerId: "custom-provider",
								contextWindow: 202_800,
								maxInputTokens: 202_800,
								maxOutputTokens: 202_800,
							},
						],
					},
					createProvider,
				},
			],
		});
		await collect(
			await gateway.stream({
				providerId: "custom-provider",
				modelId: "large-output",
				messages: baseMessages,
			}),
		);
	});

	it.each([
		["unknown", "unknown"],
		["other", "unknown"],
		["unexpected", "unknown"],
		["aborted", "unknown"],
		[undefined, "unknown"],
		["stop", "stop"],
		["length", "max-tokens"],
		["tool-calls", "tool-calls"],
		["content-filter", "content-filter"],
		["error", "error"],
	])("preserves finish reason %s as %s", async (finishReason, expected) => {
		streamTextSpy.mockReturnValue({
			fullStream: makeStreamParts([
				{ type: "text-delta", text: "Partial" },
				{ type: "finish", finishReason },
			]),
		});
		const events = await collect(
			await openaiCompatibleGateway().stream({
				providerId: "openai-compatible",
				modelId: "local-model",
				messages: baseMessages,
			}),
		);
		expect(events.at(-1)).toMatchObject({ type: "finish", reason: expected });
	});

	it.each([
		["stop", "stop"],
		["unknown", "unknown"],
		["length", "max-tokens"],
		["content-filter", "content-filter"],
		["error", "error"],
	])("preserves %s as %s when a tool was streamed", async (finishReason, expected) => {
		streamTextSpy.mockReturnValue({
			fullStream: makeStreamParts([
				{
					type: "tool-call",
					toolCallId: "echo-1",
					toolName: "echo",
					input: {},
				},
				{ type: "finish", finishReason },
			]),
		});
		const events = await collect(
			await openaiCompatibleGateway().stream({
				providerId: "openai-compatible",
				modelId: "local-model",
				messages: baseMessages,
			}),
		);
		expect(events.at(-1)).toMatchObject({ type: "finish", reason: expected });
	});

	it("lists the kept builtins and rejects unknown or removed providers", async () => {
		const gateway = createGateway();
		expect(gateway.listModels("openai-compatible")).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					id: "local-model",
					providerId: "openai-compatible",
				}),
			]),
		);
		for (const removed of ["cline", "openrouter", "anthropic"]) {
			await expect(
				gateway.stream({
					providerId: removed,
					modelId: "some-model",
					messages: baseMessages,
				}),
			).rejects.toThrow(`Unknown or disabled provider "${removed}"`);
		}
	});

	it("streams through the OpenAI-compatible adapter with the configured model", async () => {
		streamTextSpy.mockReturnValue({
			fullStream: makeStreamParts([
				{ type: "text-delta", text: "Hello!" },
				{
					type: "finish",
					finishReason: "stop",
					usage: { inputTokens: 5, outputTokens: 2 },
				},
			]),
		});
		const events = await collect(
			await openaiCompatibleGateway().stream({
				providerId: "openai-compatible",
				modelId: "local-model",
				messages: baseMessages,
				reasoning: { effort: "high" },
			}),
		);
		expect(openaiCompatibleSpy).toHaveBeenCalledWith("local-model");
		const call = streamTextSpy.mock.calls.at(-1)?.[0] as
			| { model?: unknown; reasoning?: unknown }
			| undefined;
		expect(call?.model).toMatchObject({
			modelId: "local-model",
			family: "openai-compatible",
		});
		expect(call?.reasoning).toBe("high");
		expect(events.some((event) => event.type === "text-delta")).toBe(true);
		expect(events.at(-1)).toMatchObject({ type: "finish", reason: "stop" });
	});

	it("surfaces nested AI SDK stream errors as human-readable finish messages", async () => {
		streamTextSpy.mockReturnValue({
			fullStream: makeFailingStreamParts(
				new Error("No output generated. Check the stream for errors.", {
					cause: new Error("Invalid API key"),
				}),
			),
		});
		const events = await collect(
			await openaiCompatibleGateway().stream({
				providerId: "openai-compatible",
				modelId: "local-model",
				messages: baseMessages,
			}),
		);
		expect(events.at(-1)).toEqual({
			type: "finish",
			reason: "error",
			error: "Invalid API key",
			errorClass: "unknown",
			errorRetryable: false,
		});
	});

	it("uses three SDK stream retries without allowing another whole-turn retry", async () => {
		const error = {
			message: "upstream timeout",
			code: "504",
			isRetryable: true,
		};
		streamTextSpy.mockImplementation(
			(input: { onError?: (event: { error: unknown }) => void }) => {
				input.onError?.({ error });
				return { fullStream: makeStreamParts([{ type: "error", error }]) };
			},
		);
		const events = await collect(
			await openaiCompatibleGateway().stream({
				providerId: "openai-compatible",
				modelId: "local-model",
				messages: baseMessages,
			}),
		);
		expect(streamTextSpy.mock.calls.at(-1)?.[0]).toMatchObject({
			maxRetries: 3,
			streamRetries: 3,
		});
		expect(events.at(-1)).toMatchObject({
			reason: "error",
			errorRetryable: false,
		});
	});

	it("does not wait for usage when an AI SDK stream emits an error part", async () => {
		streamTextSpy.mockReturnValue({
			fullStream: makeStreamParts([
				{
					type: "error",
					error: new Error("Invalid API key"),
				},
			]),
			usage: new Promise(() => {}),
		});
		const events = await Promise.race([
			collect(
				await openaiCompatibleGateway().stream({
					providerId: "openai-compatible",
					modelId: "local-model",
					messages: baseMessages,
				}),
			),
			new Promise<never>((_, reject) =>
				setTimeout(() => reject(new Error("timed out waiting for stream")), 50),
			),
		]);
		expect(events).toEqual([
			{
				type: "finish",
				reason: "error",
				error: "Invalid API key",
				errorClass: "unknown",
				errorRetryable: false,
			},
		]);
	});
});
