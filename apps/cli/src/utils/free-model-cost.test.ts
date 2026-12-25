import { describe, expect, it } from "vitest";
import {
	shouldZeroClineFreeModelCost,
	zeroCliAgentEventCost,
	zeroCliUsageCost,
} from "./free-model-cost";

describe("shouldZeroClineFreeModelCost", () => {
	it("never zeroes cost for local-first providers", async () => {
		expect(
			await shouldZeroClineFreeModelCost({
				providerId: "openai-compatible",
				modelId: "gpt-4o",
			}),
		).toBe(false);
		expect(
			await shouldZeroClineFreeModelCost({
				providerId: "cline",
				modelId: "free-model",
			}),
		).toBe(false);
	});
});

describe("zeroCliUsageCost", () => {
	it("zeros total cost while preserving token usage", () => {
		expect(
			zeroCliUsageCost({ totalCost: 1.5, inputTokens: 10, outputTokens: 5 }, true),
		).toEqual({ totalCost: 0, inputTokens: 10, outputTokens: 5 });
	});
});

describe("zeroCliAgentEventCost", () => {
	it("zeros usage event cost fields", () => {
		const event = { type: "usage", cost: 1, totalCost: 2 } as never;
		expect(zeroCliAgentEventCost(event, true)).toMatchObject({ cost: 0, totalCost: 0 });
	});

	it("zeros done event usage cost", () => {
		const event = { type: "done", usage: { totalCost: 2, inputTokens: 1 } } as never;
		expect(zeroCliAgentEventCost(event, true)).toMatchObject({
			usage: { totalCost: 0, inputTokens: 1 },
		});
	});
});
