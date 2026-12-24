import type { MessageWithMetadata } from "@cline/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { countUserRunMessages } from "../../session/user-run-messages";
import type { CoreCompactionContext } from "../../types/config";
import { runAgenticCompaction } from "./agentic-compaction";
import { buildSummaryMessage, createTokenEstimator } from "./compaction-shared";
import { summarizeMeasuredChunks } from "./measured-summary";
import { normalizeSummary, savedHistoryNotes } from "./summary-format";

const mocks = vi.hoisted(() => ({
	count: vi.fn(),
	generate: vi.fn(),
	configs: [] as Record<string, any>[],
}));
vi.mock("../../services/llms/handler-factory", () => ({
	createAgentModelFromConfig: () => ({ countInputTokens: mocks.count }),
}));
vi.mock("@cline/llms", () => ({
	createHandlerAsync: async (config: Record<string, any>) => {
		mocks.configs.push(config);
		return { createMessage: mocks.generate };
	},
}));
const providerConfig = {
	providerId: "openai-compatible",
	modelId: "local",
	maxOutputTokens: 8192,
	knownModels: {
		local: {
			id: "local",
			contextWindow: 128192,
			maxInputTokens: 120000,
			maxTokens: 8192,
			metadata: { inputTokenCountUrl: "http://localhost/count" },
		},
	},
};
function input(signal = new AbortController().signal) {
	const messages: MessageWithMetadata[] = [
		buildSummaryMessage({
			summary: "Old checkpoint evidence ".repeat(20),
			fileOps: { readFiles: [], modifiedFiles: [] },
			tokensBefore: 100000,
			userRunSpan: 2,
		}),
		{
			id: "first",
			role: "user",
			content: "  Keep the existing API and whitespace.\n",
		},
		...Array.from({ length: 6 }, (_, i) => ({
			id: `step-${i}`,
			role: "assistant" as const,
			content: `BEGIN-${i} ` + "evidence ".repeat(750) + ` END-${i}`,
		})),
		{
			id: "latest",
			role: "user",
			content: "Keep my current instruction verbatim.",
		},
		{ role: "assistant", content: "Latest live response" },
	];
	return {
		context: {
			agentId: "test",
			conversationId: "test",
			parentAgentId: null,
			iteration: 1,
			mode: "auto",
			model: {
				id: "local",
				provider: "openai-compatible",
				info: providerConfig.knownModels.local,
			},
			messages,
			budget: {
				request: {
					inputTokens: 180000,
					maxInputTokens: 120000,
					triggerTokens: 119872,
					targetTokens: 35000,
					summaryTokens: 16000,
					overheadTokens: 1000,
					thresholdRatio: 0.99,
					utilizationRatio: 1.5,
				},
				messages: {
					inputTokens: 179000,
					triggerTokens: 118872,
					targetTokens: 34000,
				},
			},
			abortSignal: signal,
		} satisfies CoreCompactionContext,
		providerConfig,
		preserveRecentTokens: 1,
		estimateMessageTokens: createTokenEstimator(),
	};
}
function count(
	request: { messages: { content: { text: string }[] }[] },
	limit = 120000,
) {
	return {
		inputTokens: request.messages.reduce(
			(sum, message) =>
				sum + message.content.map((part) => part.text).join("").length,
			0,
		),
		maxInputTokens: limit,
	};
}
function factualNotes(label: string): string {
	return (
		`- ${label}\n` +
		Array.from(
			{ length: 14 },
			(_, i) =>
				`- Verified field ${i}: exact request schema, observed success, retained compatibility and pending review.`,
		).join("\n")
	);
}
function generationRequests(): string[] {
	return mocks.generate.mock.calls.map(([, messages]) => messages[0].content);
}

function historyBlock(text: string, round: number) {
	return `### Next chronological history section (round ${round})\n\n<!-- compaction-merge-level: 0 -->\n\n${text}\n\nAnd these are all the notes from round ${round}.`;
}

function summaryInput(blocks: string[], quota: number) {
	return {
		providerConfig,
		messages: [] as MessageWithMetadata[],
		fileOps: { readFiles: [], modifiedFiles: [] },
		summaryTokens: quota,
		previousSummary: blocks
			.map((text, i) => historyBlock(text, i + 1))
			.join("\n\n"),
		signal: new AbortController().signal,
	};
}
describe("measured summary checkpoints", () => {
	beforeEach(() => {
		mocks.configs.length = 0;
		mocks.count
			.mockReset()
			.mockImplementation(async (request) => count(request));
		let n = 0;
		mocks.generate.mockReset().mockImplementation(async function* () {
			yield {
				type: "text",
				text: factualNotes(`UNIQUE-NOTE-${++n}: confirmed evidence.`),
			};
			yield { type: "done", success: true };
		});
	});
	it.each([
		"openai-compatible",
		"anthropic-compatible",
	])("uses the history-window flow for %s without a remote counter", async (providerId) => {
		const options = input();
		const result = await runAgenticCompaction({
			...options,
			providerConfig: {
				providerId,
				modelId: "generic",
				maxOutputTokens: 8000,
				localInference: {
					contextWindow: 40000,
					maxOutputTokens: 8000,
					inputTokenCounting: false,
				},
			},
			context: {
				...options.context,
				messages: [
					...Array.from({ length: 4 }, (_, i) => ({
						role: "assistant" as const,
						content: `WINDOW-${i} ` + "evidence ".repeat(3500),
					})),
					{ role: "user", content: "Keep my current instruction verbatim." },
					{ role: "assistant", content: "Latest live response" },
				],
			},
		});
		expect(mocks.count).not.toHaveBeenCalled();
		expect(mocks.generate.mock.calls.length).toBeGreaterThan(1);
		expect(
			generationRequests().every((request) =>
				request.includes("<newMessages>"),
			),
		).toBe(true);
		expect(
			result?.messages.some(
				(message) =>
					message.content === "Keep my current instruction verbatim.",
			),
		).toBe(true);
		expect(JSON.stringify(result?.messages)).toContain("historySection");
		expect(
			mocks.configs.every(
				(config) =>
					config.thinking === false &&
					config.localInference.inputTokenCounting === false,
			),
		).toBe(true);
	});
	it("reserves the configured estimate buffer before sending an intact summary window", async () => {
		const options = {
			providerConfig: {
				providerId: "anthropic-compatible",
				modelId: "generic",
				maxOutputTokens: 1000,
				localInference: {
					contextWindow: 10000,
					maxOutputTokens: 1000,
					inputTokenCounting: false,
					compaction: { bufferTokens: 8000 },
				},
			},
			messages: [
				{ role: "assistant" as const, content: "evidence ".repeat(1000) },
			],
			fileOps: { readFiles: [], modifiedFiles: [] },
			summaryTokens: 1000,
			signal: new AbortController().signal,
		};
		await expect(summarizeMeasuredChunks(options)).rejects.toThrow(
			"intact message/tool exchange",
		);
		expect(mocks.generate).not.toHaveBeenCalled();
		expect(mocks.count).not.toHaveBeenCalled();
		await expect(
			summarizeMeasuredChunks({
				...options,
				providerConfig: {
					...options.providerConfig,
					localInference: {
						...options.providerConfig.localInference,
						compaction: { bufferTokens: 2048 },
					},
				},
			}),
		).resolves.toContain("historySection");
		expect(mocks.count).not.toHaveBeenCalled();
	});
	const source = (request: string) =>
		request.split("<newMessages>\n")[1]?.split("\n</newMessages>")[0];
	it("summarizes independent whole history windows toward 16K and appends notes locally", async () => {
		const options = input(),
			original = JSON.stringify(options.context.messages);
		const result = await runAgenticCompaction(options),
			requests = generationRequests();
		expect(requests.length).toBeGreaterThan(2);
		for (let i = 0; i < requests.length; i++) {
			expect(source(requests[i])!.length).toBeLessThanOrEqual(16000);
			expect(requests[i]).not.toContain("Old checkpoint evidence");
			expect(requests[i]).not.toContain("UNIQUE-NOTE-");
			expect(requests[i]).not.toContain("<savedSummary>");
		}
		for (let i = 0; i < 6; i++) {
			const containing = requests.filter((r) =>
				source(r)?.includes(`BEGIN-${i}`),
			);
			expect(containing).toHaveLength(1);
			expect(source(containing[0])).toContain(`END-${i}`);
		}
		const summary = result!.messages[0].metadata!.summary as string;
		const sections = savedHistoryNotes(summary).map((note) => note.text);
		expect(sections[0]).toContain("Old checkpoint evidence");
		expect(sections).toHaveLength(requests.length + 1);
		for (let i = 0; i < requests.length; i++)
			expect(sections[i + 1]).toContain(`UNIQUE-NOTE-${i + 1}`);
		for (let i = 0; i < requests.length; i++)
			expect(savedHistoryNotes(summary)[i + 1].firstRound).toBe(i + 2);
		const content = (result!.messages[0].content as { text: string }[])[0].text;
		expect(content).toContain('order="oldestFirst"');
		expect(content.indexOf("</contextSummary>")).toBeGreaterThan(
			content.lastIndexOf(`UNIQUE-NOTE-${requests.length}`),
		);
		expect(content).toContain(
			"The messages after this summary continue the conversation",
		);
		expect(JSON.stringify(options.context.messages)).toBe(original);
	});
	it("does not use assistant prefill, including on native vLLM", async () => {
		const options = input();
		const nativeConfig = {
			...options.providerConfig,
			providerId: "vllm",
			localInference: {
				profileId: "p2" as const,
				contextWindow: 128192,
				maxOutputTokens: 2400,
				temperature: 0.11,
				topP: 0.72,
				topK: 9,
				minP: 0.03,
				presencePenalty: 0.2,
				repeatPenalty: 1.04,
			},
		};
		options.providerConfig = nativeConfig;
		await runAgenticCompaction(options);
		for (const [, messages] of mocks.generate.mock.calls) {
			expect(messages).toHaveLength(1);
			expect(messages[0].role).toBe("user");
			expect(messages[0].content).toContain("<newMessages>");
			expect(messages[0].content).not.toContain("<savedSummary>");
		}
		expect(mocks.configs.every((c) => !c.continueAssistantMessage)).toBe(true);
		expect(mocks.configs[0].maxOutputTokens).toBe(2400);
		expect(mocks.configs[0].localInference).toMatchObject({
			temperature: 0.11,
			topP: 0.72,
			topK: 9,
			minP: 0.03,
			presencePenalty: 0.2,
			repeatPenalty: 1.04,
			thinking: false,
		});
	});
	it("summarizes older human inputs with their replies and retains only the latest folded instruction", async () => {
		const options = input();
		const first = options.context.messages.find((m) => m.id === "first")!;
		const latest = options.context.messages.find((m) => m.id === "latest")!;
		const result = await runAgenticCompaction(options);
		const sources = generationRequests().map(source).join("\n");
		expect(sources).toContain(first.content);
		expect(sources.indexOf(first.content as string)).toBeLessThan(
			sources.indexOf("BEGIN-0"),
		);
		expect(result!.messages.some((m) => m.id === first.id)).toBe(false);
		expect(result!.messages.filter((m) => m.id === latest.id)).toEqual([
			latest,
		]);
		expect(countUserRunMessages(result!.messages)).toBe(
			countUserRunMessages(options.context.messages),
		);
	});
	it("compacts accumulated large user messages without splitting or reinserting them", async () => {
		const options = input();
		const older = Array.from({ length: 4 }, (_, i) => [
			{
				id: `large-user-${i}`,
				role: "user" as const,
				content:
					`USER-START-${i} ` +
					"attached evidence ".repeat(1300) +
					` USER-END-${i}`,
			},
			{ role: "assistant" as const, content: `REPLY-${i}` },
		]).flat();
		options.context.messages.splice(1, 1, ...older);
		const before = JSON.stringify(options.context.messages);
		const result = await runAgenticCompaction(options);
		const sources = generationRequests().map(source).join("\n");
		for (let i = 0; i < 4; i++) {
			const containing = generationRequests().filter((r) =>
				source(r)?.includes(`USER-START-${i}`),
			);
			expect(containing).toHaveLength(1);
			expect(source(containing[0])).toContain(`USER-END-${i}`);
			expect(sources.indexOf(`USER-END-${i}`)).toBeLessThan(
				sources.indexOf(`REPLY-${i}`),
			);
			expect(result!.messages.some((m) => m.id === `large-user-${i}`)).toBe(
				false,
			);
		}
		expect(result!.messages.filter((m) => m.id === "latest")).toHaveLength(1);
		expect(countUserRunMessages(result!.messages)).toBe(
			countUserRunMessages(options.context.messages),
		);
		expect(JSON.stringify(options.context.messages)).toBe(before);
	});
	it("retains recent user messages in their normal chronological positions", async () => {
		const options = input();
		const recent = {
			id: "recent-user",
			role: "user" as const,
			content: "Recent correction",
		};
		options.context.messages.splice(-2, 0, recent, {
			role: "assistant",
			content: "Recent correction acknowledged",
		});
		options.preserveRecentTokens = 200;
		const result = await runAgenticCompaction(options);
		const recentIndex = result!.messages.indexOf(recent);
		expect(recentIndex).toBeGreaterThan(0);
		expect(result!.messages[recentIndex + 1].content).toBe(
			"Recent correction acknowledged",
		);
		expect(result!.messages[recentIndex + 2].id).toBe("latest");
		expect(result!.messages.filter((m) => m.id === "latest")).toHaveLength(1);
		expect(countUserRunMessages(result!.messages)).toBe(
			countUserRunMessages(options.context.messages),
		);
	});
	it("keeps a full oversized tool exchange intact, including middle evidence", async () => {
		const options = input(),
			output =
				"BEGIN-TOOL " +
				"a".repeat(18000) +
				"CRITICAL-MIDDLE-CONTRACT" +
				"z".repeat(18000) +
				" END-TOOL";
		options.context.messages.splice(
			2,
			0,
			{
				role: "assistant",
				content: [
					{
						type: "tool_use",
						id: "read-1",
						name: "read_files",
						input: { path: "contract.ts" },
					},
				],
			},
			{
				role: "user",
				content: [
					{
						type: "tool_result",
						tool_use_id: "read-1",
						name: "read_files",
						content: [{ type: "text", text: output }],
					},
				],
			},
		);
		await runAgenticCompaction(options);
		const requests = generationRequests().filter((r) =>
			source(r)?.includes("BEGIN-TOOL"),
		);
		expect(requests).toHaveLength(1);
		expect(requests[0]).toContain(output);
		expect(requests[0]).toContain("[Bot tool calls]: read_files");
	});
	it("rejects an indivisible exchange above the real allowance without modifying history", async () => {
		const options = input();
		options.context.messages[2].content = "x".repeat(130000);
		const original = JSON.stringify(options.context.messages);
		await expect(runAgenticCompaction(options)).rejects.toThrow(
			"intact message/tool exchange",
		);
		expect(JSON.stringify(options.context.messages)).toBe(original);
		expect(
			generationRequests().every((r) => !r.includes("x".repeat(1000))),
		).toBe(true);
	});
	it.each([
		"max_output_tokens",
		"max-tokens",
		"length",
	])("keeps capped notes and closes each round without retrying (%s)", async (reason) => {
		mocks.generate.mockImplementation(async function* () {
			yield {
				type: "text",
				text: factualNotes("CAPPED evidence") + "\n```py\nunfinished =",
			};
			yield { type: "done", success: true, incompleteReason: reason };
		});
		const options = input(),
			original = JSON.stringify(options.context.messages);
		const result = await runAgenticCompaction(options);
		const requests = generationRequests();
		for (let i = 0; i < 6; i++)
			expect(
				requests.filter((r) => source(r)?.includes(`BEGIN-${i}`)),
			).toHaveLength(1);
		for (const request of requests) {
			const sourceTokens = source(request)!.length;
			const target = Math.min(16000, Math.floor(sourceTokens * 0.6));
			expect(request).toContain(`up to ${Math.floor(target * 0.4)} words`);
		}
		expect(
			mocks.configs.every(
				(c) =>
					c.maxOutputTokens === options.context.budget.request.summaryTokens,
			),
		).toBe(true);
		const summary = result!.messages[0].metadata!.summary as string;
		expect(summary).toContain("CAPPED evidence");
		expect(
			savedHistoryNotes(summary).some((note) =>
				note.text.endsWith("unfinished ="),
			),
		).toBe(true);
		expect(JSON.stringify(options.context.messages)).toBe(original);
	});
	it.each([
		"empty",
		"incomplete",
		"tiny",
		"tools",
		"transport",
	])("preserves history without retrying a genuine %s failure", async (failure) => {
		mocks.generate.mockImplementation(async function* () {
			if (failure === "transport") throw new Error("transport failed");
			yield {
				type: "text",
				text: failure === "empty" ? "" : "- Tiny next step.",
			};
			if (failure === "tools") yield { type: "tool_calls", tool_calls: [] };
			yield {
				type: "done",
				success: true,
				incompleteReason:
					failure === "incomplete" ? "content_filter" : undefined,
			};
		});
		const options = input();
		options.context.messages = [
			{
				role: "assistant",
				content: "A large intact record " + "x".repeat(20000),
			},
			{ role: "assistant", content: "Recent" },
		];
		const original = JSON.stringify(options.context.messages);
		await expect(runAgenticCompaction(options)).rejects.toThrow(
			failure === "transport"
				? "transport failed"
				: failure === "tiny"
					? "usable factual notes"
					: "empty or incomplete",
		);
		expect(mocks.generate).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(options.context.messages)).toBe(original);
	});
	it("keeps a short legitimate factual correction", async () => {
		mocks.generate.mockImplementation(async function* () {
			yield {
				type: "text",
				text: "- Correction: deployment completed; no restart remains.",
			};
			yield { type: "done", success: true };
		});
		const options = input();
		options.context.messages = [
			options.context.messages[0],
			{ role: "assistant", content: "Deployment exit 0." },
			{ role: "assistant", content: "Recent" },
		];
		const result = await runAgenticCompaction(options);
		expect(result!.messages[0].metadata!.summary).toContain(
			"deployment completed",
		);
	});
	it("keeps prior checkpoints verbatim below quota across repeated compactions", async () => {
		const options = input();
		let previous = normalizeSummary("Old checkpoint retained verbatim.");
		for (let round = 0; round < 3; round++) {
			options.context.messages = [
				buildSummaryMessage({
					summary: previous,
					fileOps: { readFiles: [], modifiedFiles: [] },
					tokensBefore: 10000,
					userRunSpan: 1,
				}),
				{ role: "assistant", content: `Completed step ${round}.` },
				{ role: "assistant", content: "Recent" },
			];
			const result = await runAgenticCompaction(options);
			const next = result!.messages[0].metadata!.summary as string;
			expect(next.startsWith(previous)).toBe(true);
			const content = (result!.messages[0].content as { text: string }[])[0]
				.text;
			expect(content.match(/<contextSummary /g)).toHaveLength(1);
			expect(next).not.toContain("<contextSummary ");
			previous = next;
		}
	});
	it("reduces balanced old triples only when over quota and keeps a newer remainder unchanged", async () => {
		mocks.generate.mockImplementation(async function* (_system, messages) {
			const request = messages[0].content;
			yield {
				type: "text",
				text: request.startsWith("Merge these adjacent")
					? "- MERGED old facts " + "m".repeat(850)
					: "- NEWEST evidence " +
						"n".repeat(1800) +
						"\n\n- NEWEST detail\n  - nested detail",
			};
			yield { type: "done", success: true };
		});
		const options = input();
		const old = Array.from(
			{ length: 9 },
			(_, i) => `- OLD-${i} ` + "x".repeat(1300),
		)
			.map((text, i) => historyBlock(text, i + 1))
			.join("\n\n");
		options.context.messages = [
			buildSummaryMessage({
				summary: old,
				fileOps: { readFiles: [], modifiedFiles: [] },
				tokensBefore: 20000,
				userRunSpan: 1,
			}),
			{ role: "assistant", content: "New completed work." },
			{ role: "assistant", content: "Recent" },
		];
		options.context.budget.request.summaryTokens = 4000;
		const result = await runAgenticCompaction(options),
			edits = generationRequests().filter((r) =>
				r.startsWith("Merge these adjacent"),
			);
		expect(edits.length).toBeGreaterThan(0);
		expect(edits[0]).toContain("OLD-0");
		expect(edits[0]).not.toContain("NEWEST evidence");
		const final = result!.messages[0].metadata!.summary as string;
		expect(final).toContain(
			"- NEWEST evidence " +
				"n".repeat(1800) +
				"\n\n- NEWEST detail\n  - nested detail",
		);
		expect(final.length).toBeLessThan(4000);
		expect(final).toContain("<historySection ");
		expect(
			(result!.messages[0].content as { text: string }[])[0].text.length,
		).toBeLessThanOrEqual(4000);
	});
	it.each([
		[64000, 2],
		[150000, 2],
		[300000, 1],
	])("sizes raw history windows for a %i-token context with a 12K floor", async (contextWindow, windows) => {
		const options = summaryInput([], 16000);
		options.providerConfig = {
			...providerConfig,
			knownModels: {
				local: { ...providerConfig.knownModels.local, contextWindow },
			},
		};
		options.messages = Array.from({ length: 4 }, (_, i) => ({
			role: "assistant",
			content: `Evidence ${i}: `.padEnd(5800, "x"),
		}));
		await summarizeMeasuredChunks(options);

		const requests = generationRequests();
		expect(requests).toHaveLength(windows);
		for (const request of requests)
			expect(source(request)?.length).toBeLessThanOrEqual(
				Math.max(12000, contextWindow / 10),
			);
	});
	it.each([
		"window",
		"merge",
	] as const)("keeps a large %s under 60 percent without a shortening retry", async (phase) => {
		const blocks = ["Alpha", "Bravo", "Charlie"].map((name) =>
			`- ${name} evidence `.padEnd(4000, "x"),
		);
		const merged = "- Merged evidence ".padEnd(7000, "y");
		mocks.generate.mockImplementation(async function* () {
			yield { type: "text", text: merged };
			yield { type: "done", success: true };
		});

		const options = summaryInput(phase === "merge" ? blocks : [], 9500);
		if (phase === "window")
			options.messages = [{ role: "assistant", content: blocks.join("\n\n") }];
		const result = await summarizeMeasuredChunks(options);

		expect(mocks.generate).toHaveBeenCalledOnce();
		expect(savedHistoryNotes(result)).toEqual([
			{
				firstRound: 1,
				lastRound: phase === "merge" ? 3 : 1,
				mergeLevel: phase === "merge" ? 1 : 0,
				text: merged,
			},
		]);
	});
	it.each([
		[900, 1200, 1800, 1500, 800, "678 characters", "754 tokens"],
		[3000, 3500, 6000, 4200, 3200, "1,893 characters", "2,104 tokens"],
		[900, 1200, 650, 1500, 55, "585 characters", "650 tokens"],
	] as const)("retries an oversized %s + %s pair with a budgeted handoff and keeps the second response intact", async (left, right, quota, firstSize, secondSize, charLimit, tokenTarget) => {
		const first = "  - First response ".padEnd(firstSize, "x") + " FIRST-END\n";
		const second = "- Second response ".padEnd(secondSize, "y") + " SECOND-END";
		mocks.generate.mockImplementation(async function* (_system, messages) {
			yield { type: "text", text: messages.length === 1 ? first : second };
			yield { type: "done", success: true };
		});
		const blocks = ["- LEFT ".padEnd(left, "a"), "- RIGHT ".padEnd(right, "b")];
		const result = await summarizeMeasuredChunks(summaryInput(blocks, quota));
		expect(mocks.generate).toHaveBeenCalledTimes(2);
		const initial = mocks.generate.mock.calls[0][1];
		const retry = mocks.generate.mock.calls[1][1];
		expect(retry).toEqual([
			initial[0],
			{ role: "assistant", content: first },
			{
				role: "user",
				content: expect.stringContaining(
					"Write a fresh handoff for the next agent",
				),
			},
		]);
		expect(retry[2].content).toContain(
			`${charLimit}, with a target below ${tokenTarget}`,
		);
		expect(retry[2].content).toContain(
			"Earlier preservation instructions are best effort and yield to the size limit.",
		);
		expect(initial[0].content).toContain(blocks[0]);
		expect(initial[0].content).toContain(blocks[1]);
		expect(result).toContain(second);
		expect(result).not.toContain("FIRST-END");
		expect(
			mocks.configs.every(
				(c) => c.maxOutputTokens === 8192 && !c.continueAssistantMessage,
			),
		).toBe(true);
		const countedRetry = mocks.count.mock.calls.find(
			([request]) => request.messages.length === 3,
		)![0];
		expect(
			countedRetry.messages.map((m: any) => ({
				role: m.role,
				content: m.content[0].text,
			})),
		).toEqual(retry);
	});

	it("does not split a triple's large blocks and can merge an oversized second response with its neighbor", async () => {
		const blocks = [
			"- A ".padEnd(6000, "a"),
			"- B ".padEnd(5000, "b"),
			"- C nearby evidence",
			"- D nearby evidence",
		];
		const first = "- FIRST ".padEnd(10000, "x");
		const second = "- SECOND ".padEnd(12000, "y") + " SECOND-END";
		const final = "- Final complete facts.";
		let n = 0;
		mocks.generate.mockImplementation(async function* () {
			yield { type: "text", text: [first, second, final][n++] };
			yield { type: "done", success: true };
		});
		const result = await summarizeMeasuredChunks(summaryInput(blocks, 7000));
		expect(mocks.generate).toHaveBeenCalledTimes(3);
		const original = mocks.generate.mock.calls[0][1][0].content;
		expect(original).toContain(blocks[0]);
		expect(original).toContain(blocks[1]);
		expect(original).toContain(blocks[2]);
		expect(original).not.toContain(blocks[3]);
		const later = mocks.generate.mock.calls[2][1];
		expect(later).toHaveLength(1);
		expect(later[0].content).toContain(second);
		expect(later[0].content).toContain(blocks[3]);
		expect(result).toContain(final);
		expect(savedHistoryNotes(result)[0]).toMatchObject({
			firstRound: 1,
			lastRound: 4,
			mergeLevel: 2,
		});
	});

	it("retries an oversized map response once and retains its full second output", async () => {
		const options = summaryInput([], 10000);
		options.messages = [{ role: "assistant", content: "Completed evidence." }];
		const second = "- Second map ".padEnd(3500, "z") + " MAP-END";
		mocks.generate.mockImplementation(async function* (_system, messages) {
			yield {
				type: "text",
				text: messages.length === 1 ? "- First map ".padEnd(4500, "x") : second,
			};
			yield { type: "done", success: true };
		});
		const result = await summarizeMeasuredChunks(options);
		expect(mocks.generate).toHaveBeenCalledTimes(2);
		expect(result).toContain(second);
	});

	it.each([
		0.5, 0.55, 0.6, 0.61,
	])("retries only above 60%% of source tokens (response ratio %s)", async (ratio) => {
		const blocks = ["A", "B", "C"].map((label) =>
			`- ${label} `.padEnd(900, label),
		);
		const sourceTokens = blocks.join("\n\n").length;
		const first = "- Complete replacement ".padEnd(
			Math.floor(sourceTokens * ratio),
			"x",
		);
		mocks.generate.mockImplementation(async function* (_system, messages) {
			yield {
				type: "text",
				text: messages.length === 1 ? first : "- Retried replacement.",
			};
			yield { type: "done", success: true };
		});
		const result = await summarizeMeasuredChunks(summaryInput(blocks, 2400));
		expect(mocks.generate).toHaveBeenCalledTimes(ratio > 0.6 ? 2 : 1);
		expect(generationRequests()[0]).toContain(
			`about ${Math.floor(Math.floor(sourceTokens * 0.6) * 0.4)} words`,
		);
		expect(result).toContain(ratio > 0.6 ? "- Retried replacement." : first);
	});

	it("measures the full retry conversation before sending it and preserves history if it cannot fit", async () => {
		mocks.count.mockImplementation(async (request) => count(request, 4000));
		mocks.generate.mockImplementation(async function* () {
			yield { type: "text", text: "- Oversized ".padEnd(4200, "x") };
			yield { type: "done", success: true };
		});
		const options = summaryInput(
			["- A ".padEnd(900, "a"), "- B ".padEnd(1200, "b")],
			1800,
		);
		const original = JSON.stringify(options);
		await expect(summarizeMeasuredChunks(options)).rejects.toThrow(
			"Summary conversation exceeds",
		);
		expect(mocks.generate).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(options)).toBe(original);
	});

	it("stops after six final-section reductions and preserves history", async () => {
		const output = "- Uncompressed ".padEnd(3500, "x") + " END";
		mocks.generate.mockImplementation(async function* () {
			yield { type: "text", text: output };
			yield { type: "done", success: true };
		});
		const options = summaryInput(
			["- A ".padEnd(3000, "a"), "- B ".padEnd(3500, "b")],
			2000,
		);
		const original = JSON.stringify(options);
		await expect(summarizeMeasuredChunks(options)).rejects.toThrow(
			"Final summary section could not fit its token quota after 6 reduction passes; original context was preserved",
		);
		const requests = mocks.generate.mock.calls.map(([, messages]) => messages);
		expect(requests).toHaveLength(13);
		expect(
			requests.filter(
				(messages) =>
					messages.length === 1 &&
					messages[0].content.startsWith("Reduce this chronological memory section"),
			),
		).toHaveLength(6);
		expect(JSON.stringify(options)).toBe(original);
		for (const messages of requests)
			if (messages.length === 3) expect(messages[1].content).toBe(output);
	});

	it("reduces a final over-quota block as a whole after accepting the second response", async () => {
		let n = 0;
		const oversized = "- Still large ".padEnd(4200, "x") + " COMPLETE-END";
		mocks.generate.mockImplementation(async function* () {
			yield {
				type: "text",
				text: ++n <= 2 ? oversized : "- Complete final facts.",
			};
			yield { type: "done", success: true };
		});
		const result = await summarizeMeasuredChunks(
			summaryInput(["- A ".padEnd(3000, "a"), "- B ".padEnd(3500, "b")], 4000),
		);
		expect(mocks.generate).toHaveBeenCalledTimes(3);
		const last = mocks.generate.mock.calls[2][1];
		expect(last).toHaveLength(1);
		expect(last[0].content).toContain(
			"Reduce this chronological memory section",
		);
		expect(last[0].content).toContain(oversized);
		expect(result).toContain("- Complete final facts.");
	});

	it.each([
		"empty",
		"tools",
		"filtered",
		"cancel",
	])("preserves history when the conversational retry is %s", async (failure) => {
		const options = summaryInput(
			["- A ".padEnd(3000, "a"), "- B ".padEnd(3500, "b")],
			6000,
		);
		const abort = new AbortController();
		options.signal = abort.signal;
		mocks.generate.mockImplementation(async function* (_system, messages) {
			if (messages.length === 1) {
				yield { type: "text", text: "- First ".padEnd(4200, "x") };
			} else {
				if (failure === "cancel") abort.abort(new Error("cancelled retry"));
				if (failure !== "empty")
					yield { type: "text", text: "- Replacement notes." };
				if (failure === "tools") yield { type: "tool_calls", tool_calls: [] };
			}
			yield {
				type: "done",
				success: true,
				incompleteReason:
					messages.length === 3 && failure === "filtered"
						? "content_filter"
						: undefined,
			};
		});
		const previous = options.previousSummary;
		await expect(summarizeMeasuredChunks(options)).rejects.toThrow(
			failure === "cancel" ? "cancelled retry" : "empty or incomplete",
		);
		expect(mocks.generate).toHaveBeenCalledTimes(2);
		expect(options.previousSummary).toBe(previous);
	});
	it("carries original round spans through reductions and later compactions", async () => {
		mocks.generate.mockImplementation(async function* (_system, messages) {
			yield {
				type: "text",
				text: messages[0].content.startsWith("Merge these adjacent")
					? "- MERGED first three rounds " + "m".repeat(850)
					: factualNotes("NEW WINDOW"),
			};
			yield {
				type: "done",
				success: true,
				incompleteReason: "max_output_tokens",
			};
		});
		const options = input();
		options.context.budget.request.summaryTokens = 4000;
		const earlier = [1, 2, 3]
			.map(
				(n) =>
					`### Next chronological history section (round ${n})\n\n- SOURCE-${n} ${"x".repeat(1800)}\n\nAnd these are all the notes from round ${n}.`,
			)
			.join("\n\n");
		options.context.messages = [
			buildSummaryMessage({
				summary: earlier,
				fileOps: { readFiles: [], modifiedFiles: [] },
				tokensBefore: 20000,
				userRunSpan: 1,
			}),
			{ role: "assistant", content: "New completed work." },
			{ role: "assistant", content: "Recent" },
		];
		const first = await runAgenticCompaction(options);
		const summary = first!.messages[0].metadata!.summary as string;
		expect(summary).toContain(
			'<historySection firstRound="1" lastRound="3" mergeLevel="1">',
		);
		expect(savedHistoryNotes(summary)[0].lastRound).toBe(3);
		expect(savedHistoryNotes(summary).at(-1)?.lastRound).toBe(4);
		options.context.budget.request.summaryTokens = 16000;
		options.context.messages = [
			first!.messages[0],
			{ role: "assistant", content: "Next completed work." },
			{ role: "assistant", content: "Recent" },
		];
		const second = await runAgenticCompaction(options);
		const next = second!.messages[0].metadata!.summary as string;
		expect(next.startsWith(summary)).toBe(true);
		expect(savedHistoryNotes(next)[0].lastRound).toBe(3);
		expect(savedHistoryNotes(next).at(-1)?.lastRound).toBe(5);
	});
	function balancedOptions(quota: number) {
		const options = input();
		options.context.budget.request.summaryTokens = quota;
		const summary = ["A", "B", "C", "D", "E", "F"]
			.map(
				(letter, i) =>
					`### Next chronological history section (round ${i + 1})\n\n- SOURCE-${letter} ${"x".repeat(1600)}\n\nAnd these are all the notes from round ${i + 1}.`,
			)
			.join("\n\n");
		options.context.messages = [
			buildSummaryMessage({
				summary,
				fileOps: { readFiles: [], modifiedFiles: [] },
				tokensBefore: 20000,
				userRunSpan: 1,
			}),
			{ role: "assistant", content: "One new completed window." },
			{ role: "assistant", content: "Recent" },
		];
		mocks.generate.mockImplementation(async function* (_system, messages) {
			const request = messages[0].content as string;
			if (request.startsWith("Merge these adjacent")) {
				const letters = Array.from(
					new Set(
						[...request.matchAll(/(?:SOURCE|MERGED)-([A-F]+)/g)].flatMap(
							(m) => [...m[1]],
						),
					),
				)
					.sort()
					.join("");
				yield { type: "text", text: `- MERGED-${letters} ` + "m".repeat(300) };
			} else yield { type: "text", text: "- NEW-WINDOW " + "n".repeat(120) };
			yield { type: "done", success: true };
		});
		return options;
	}
	it("merges A+B+C, then D+E+F, then their summaries and the newest block", async () => {
		const options = balancedOptions(1000);
		const result = await runAgenticCompaction(options);
		const reductions = generationRequests().filter((r) =>
			r.startsWith("Merge these adjacent"),
		);
		expect(reductions).toHaveLength(3);
		expect(reductions[0]).toContain("SOURCE-A");
		expect(reductions[0]).toContain("SOURCE-B");
		expect(reductions[0]).toContain("SOURCE-C");
		expect(reductions[0]).not.toContain("SOURCE-D");
		expect(reductions[1]).toContain("SOURCE-D");
		expect(reductions[1]).toContain("SOURCE-E");
		expect(reductions[1]).toContain("SOURCE-F");
		expect(reductions[1]).not.toContain("MERGED-ABC");
		expect(reductions[2]).toContain("MERGED-ABC");
		expect(reductions[2]).toContain("MERGED-DEF");
		expect(reductions[2]).toContain("NEW-WINDOW");
		expect(reductions.every((r) => !r.includes("compaction-merge-level"))).toBe(
			true,
		);
		const summary = result!.messages[0].metadata!.summary as string;
		expect(summary).toContain('mergeLevel="2"');
		expect(savedHistoryNotes(summary)[0]).toMatchObject({
			firstRound: 1,
			lastRound: 7,
			mergeLevel: 2,
		});
		expect(
			(result!.messages[0].content as { text: string }[])[0].text.length,
		).toBeLessThanOrEqual(1000);
	});
	it("remembers the ABC merge across compactions and merges D+E+F next", async () => {
		const options = balancedOptions(8000);
		const first = await runAgenticCompaction(options);
		let reductions = generationRequests().filter((r) =>
			r.startsWith("Merge these adjacent"),
		);
		expect(reductions).toHaveLength(1);
		const firstSummary = first!.messages[0].metadata!.summary as string;
		expect(firstSummary).toContain('mergeLevel="1"');
		options.context.messages = [
			first!.messages[0],
			{ role: "assistant", content: "Another new window." },
			{ role: "assistant", content: "Recent" },
		];
		options.context.budget.request.summaryTokens = 2200;
		mocks.generate.mockClear();
		const second = await runAgenticCompaction(options);
		reductions = generationRequests().filter((r) =>
			r.startsWith("Merge these adjacent"),
		);
		expect(reductions).toHaveLength(1);
		expect(reductions[0]).toContain("SOURCE-D");
		expect(reductions[0]).toContain("SOURCE-E");
		expect(reductions[0]).toContain("SOURCE-F");
		expect(reductions[0]).not.toContain("MERGED-ABC");
		const summary = second!.messages[0].metadata!.summary as string;
		expect(savedHistoryNotes(summary)[0].lastRound).toBe(3);
		expect(
			savedHistoryNotes(summary).some(
				(note) => note.firstRound === 4 && note.lastRound === 6,
			),
		).toBe(true);
	});
	it("merges the shallowest mixed triple from a binary checkpoint without rewriting a deeper neighbor", async () => {
		const options = summaryInput([], 2400);
		options.previousSummary = [
			{
				text: "- LEGACY-AB ".padEnd(900, "a"),
				firstRound: 1,
				lastRound: 2,
				mergeLevel: 1,
			},
			{
				text: "- LEGACY-C ".padEnd(900, "c"),
				firstRound: 3,
				lastRound: 3,
				mergeLevel: 0,
			},
			{
				text: "- LEGACY-D ".padEnd(900, "d"),
				firstRound: 4,
				lastRound: 4,
				mergeLevel: 0,
			},
			{
				text: "- DEEP-EFGH ".padEnd(900, "e"),
				firstRound: 5,
				lastRound: 8,
				mergeLevel: 2,
			},
		]
			.map(
				(note) =>
					`<historySection firstRound="${note.firstRound}" lastRound="${note.lastRound}" mergeLevel="${note.mergeLevel}">\n${note.text}\n</historySection>`,
			)
			.join("\n\n");
		mocks.generate.mockImplementation(async function* () {
			yield { type: "text", text: "- MERGED-ABCD verified findings." };
			yield { type: "done", success: true };
		});
		const result = await summarizeMeasuredChunks(options);
		expect(mocks.generate).toHaveBeenCalledTimes(1);
		const request = generationRequests()[0];
		expect(request).toContain("LEGACY-AB");
		expect(request).toContain("LEGACY-C");
		expect(request).toContain("LEGACY-D");
		expect(request).not.toContain("DEEP-EFGH");
		expect(savedHistoryNotes(result)).toMatchObject([
			{ firstRound: 1, lastRound: 4, mergeLevel: 2 },
			{ firstRound: 5, lastRound: 8, mergeLevel: 2 },
		]);
		expect(result).toContain("- DEEP-EFGH ".padEnd(900, "e"));
	});
	it("does not generate after cancellation during counting", async () => {
		const abort = new AbortController();
		mocks.count.mockImplementation(async (request) => {
			abort.abort();
			return count(request);
		});
		await expect(
			runAgenticCompaction(input(abort.signal)),
		).rejects.toMatchObject({ name: "AbortError" });
		expect(mocks.generate).not.toHaveBeenCalled();
	});
	it("does not retry after cancellation during generation", async () => {
		const abort = new AbortController();
		mocks.generate.mockImplementation(async function* () {
			yield { type: "text", text: "" };
			abort.abort();
			yield { type: "done", success: true };
		});
		await expect(
			runAgenticCompaction(input(abort.signal)),
		).rejects.toMatchObject({ name: "AbortError" });
		expect(mocks.generate).toHaveBeenCalledTimes(1);
	});
	it("rejects changing or unavailable native input limits", async () => {
		let n = 0;
		mocks.count.mockImplementation(async (request) =>
			count(request, ++n === 1 ? 120000 : 100000),
		);
		await expect(runAgenticCompaction(input())).rejects.toThrow(
			"input allowance changed",
		);
		expect(mocks.generate).not.toHaveBeenCalled();
		mocks.count.mockResolvedValue(undefined);
		await expect(runAgenticCompaction(input())).rejects.toThrow(
			"counting unavailable",
		);
	});
});

it("reserves recent history using the actual full-request cost before summarizing", async () => {
	mocks.count.mockReset().mockImplementation(async (request) => count(request));
	mocks.generate.mockReset().mockImplementation(async function* () {
		yield { type: "text", text: factualNotes("Measured retained evidence") };
		yield { type: "done", success: true };
	});
	const options = input();
	options.preserveRecentTokens = 20000;
	options.context.budget.request.targetTokens = 15000;
	options.context.budget.request.summaryTokens = 4000;
	options.context.budget.messages.targetTokens = 14000;
	const measure = async (messages: MessageWithMetadata[]) => ({
		inputTokens:
			500 +
			messages.reduce(
				(n, m) =>
					n +
					(typeof m.content === "string"
						? m.content.length
						: m.content
								.filter((b) => b.type === "text")
								.map((b) => b.text)
								.join("").length),
				0,
			),
		maxInputTokens: 120000,
	});
	const result = await runAgenticCompaction({
		...options,
		context: { ...options.context, countRequestInputTokens: measure },
	});
	expect((await measure(result!.messages)).inputTokens).toBeLessThanOrEqual(
		15000,
	);
	expect(result!.messages.some((m) => m.id === "latest")).toBe(true);
});

it("accepts a capped first reduction and meets the complete summary quota", async () => {
	mocks.count.mockReset().mockImplementation(async (request) => count(request));
	mocks.generate
		.mockReset()
		.mockImplementation(async function* (_system, messages) {
			const reducing = messages[0].content.startsWith("Merge these adjacent");
			yield {
				type: "text",
				text: reducing
					? "- Condensed verified findings " + "x".repeat(1000)
					: factualNotes("New completed work"),
			};
			yield {
				type: "done",
				success: true,
				incompleteReason: reducing ? "max_output_tokens" : undefined,
			};
		});
	const options = input();
	options.context.budget.request.summaryTokens = 4000;
	options.context.messages = [
		buildSummaryMessage({
			summary: Array.from(
				{ length: 9 },
				(_, i) => `- Old note ${i} ` + "a".repeat(650),
			)
				.map((text, i) => historyBlock(text, i + 1))
				.join("\n\n"),
			fileOps: { readFiles: [], modifiedFiles: [] },
			tokensBefore: 20000,
			userRunSpan: 1,
		}),
		{ role: "assistant", content: "A completed step." },
		{ role: "assistant", content: "Recent" },
	];
	const result = await runAgenticCompaction(options);
	const content = (result!.messages[0].content as { text: string }[])[0].text;
	expect(content.length).toBeLessThanOrEqual(4000);
	expect(content).toContain("Verified field 13");
	expect(content).toContain("</contextSummary>");
});
