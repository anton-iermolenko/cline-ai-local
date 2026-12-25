import type { AgentEvent } from "@cline/shared";
import { describe, expect, it } from "vitest";
import {
	legacyTokenUsageFromUsageEvent,
} from "./agent-events";

type UsageEvent = Extract<AgentEvent, { type: "usage" }>;

function usageEvent(overrides: Partial<UsageEvent> = {}): UsageEvent {
	return {
		type: "usage",
		inputTokens: 0,
		outputTokens: 0,
		totalInputTokens: 0,
		totalOutputTokens: 0,
		...overrides,
	};
}

describe("legacyTokenUsageFromUsageEvent", () => {
	it("subtracts cache reads/writes from the cache-inclusive inputTokens", () => {
		// SDK usage events report inputTokens as the full request input
		// (cache reads/writes included). The legacy task.tokens contract
		// wants disjoint buckets.
		expect(
			legacyTokenUsageFromUsageEvent(
				usageEvent({
					inputTokens: 11067,
					outputTokens: 57,
					cacheReadTokens: 6819,
					cacheWriteTokens: 2000,
					cost: 0.0052149,
				}),
			),
		).toEqual({
			tokensIn: 2248,
			tokensOut: 57,
			cacheReadTokens: 6819,
			cacheWriteTokens: 2000,
			totalCost: 0.0052149,
		});
	});

	it("passes uncached-only usage through unchanged with zeroed cache buckets", () => {
		expect(
			legacyTokenUsageFromUsageEvent(
				usageEvent({ inputTokens: 6357, outputTokens: 209, cost: 0.007402 }),
			),
		).toEqual({
			tokensIn: 6357,
			tokensOut: 209,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			totalCost: 0.007402,
		});
	});

	it("clamps at zero for providers whose inputTokens is already uncached-only", () => {
		// ApiHandler-backed providers (legacy handler chunks) report
		// inputTokens exclusive of cache tokens already.
		expect(
			legacyTokenUsageFromUsageEvent(
				usageEvent({
					inputTokens: 100,
					outputTokens: 5,
					cacheReadTokens: 9000,
				}),
			).tokensIn,
		).toBe(0);
	});
});
