import { describe, expect, it } from "vitest";
import type { ClineRecommendedModel } from "@cline/core";
import {
	buildFeaturedModelEntries,
	freeTierDescriptionFor,
} from "./cline-model-entries";

function model(id: string): ClineRecommendedModel {
	return { id, name: id } as ClineRecommendedModel;
}

describe("cline model picker entries", () => {
	it("builds Recommended/Free sections with a browse-all escape", () => {
		const entries = buildFeaturedModelEntries({
			recommended: [model("anthropic/claude-sonnet-5")],
			free: [model("deepseek/deepseek-v4-flash")],
			clinePass: [model("cline-pass/glm-5.1")],
		} as never);

		expect(entries).toEqual([
			{
				kind: "model",
				model: model("anthropic/claude-sonnet-5"),
				tier: "recommended",
			},
			{
				kind: "model",
				model: model("deepseek/deepseek-v4-flash"),
				tier: "free",
			},
			{ kind: "browse" },
		]);
	});

	it("has no extra free-tier description", () => {
		const entries = buildFeaturedModelEntries({
			recommended: [],
			free: [model("deepseek/deepseek-v4-flash")],
		} as never);

		expect(freeTierDescriptionFor(entries)).toBe(undefined);
	});
});
