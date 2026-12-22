import type { MessageWithMetadata, ToolResultContent } from "@cline/shared";
import { describe, expect, it } from "vitest";
import { findCutIndex } from "../../extensions/context/compaction-shared";
import { repairMissingToolResults } from "./tool-result-repair";

const planning = { preservePendingTail: true, mergeUserFollowups: false };
const call = (...ids: string[]): MessageWithMetadata => ({
	role: "assistant",
	content: ids.map((id) => ({
		type: "tool_use",
		id,
		name: "goal_assign",
		input: {},
	})),
});
const result = (id: string): MessageWithMetadata => ({
	role: "user",
	content: [
		{
			type: "tool_result",
			tool_use_id: id,
			name: "goal_assign",
			content: "actual result",
		},
	],
});
const results = (messages: MessageWithMetadata[]): ToolResultContent[] =>
	messages.flatMap((m) =>
		Array.isArray(m.content)
			? m.content.filter(
					(b): b is ToolResultContent => b.type === "tool_result",
				)
			: [],
	);

describe("tool-result repair for compaction", () => {
	it("unblocks historical calls without changing the source or human follow-up metadata", () => {
		const prompt: MessageWithMetadata = {
			id: "resume",
			ts: 42,
			role: "user",
			content: "Continue as coordinator.",
			metadata: { humanInput: true, userRunSpan: 0 },
		};
		const source = [
			{ role: "user" as const, content: "Previous summary" },
			call("old-assignment"),
			prompt,
			call("second-old-assignment"),
			{ role: "user" as const, content: "Resume another old cycle." },
			call("completed"),
			result("completed"),
			{ role: "assistant" as const, content: "Later completed work" },
		];
		const before = JSON.stringify(source);
		expect(findCutIndex(source, 1, () => 100)).toBe(1);
		const repaired = repairMissingToolResults(source, planning);
		expect(findCutIndex(repaired, 1, () => 100)).toBeGreaterThan(1);
		expect(
			results(repaired).find((b) => b.tool_use_id === "old-assignment"),
		).toMatchObject({ is_error: true });
		expect(
			results(repaired)
				.filter((b) => b.is_error)
				.map((b) => b.tool_use_id),
		).toEqual(["old-assignment", "second-old-assignment"]);
		expect(repaired.find((m) => m.id === "resume")).toBe(prompt);
		expect(JSON.stringify(source)).toBe(before);
		expect(repairMissingToolResults(repaired, planning)).toBe(repaired);
	});

	it.each([
		false,
		true,
	])("protects an unfinished trailing tool turn (partial parallel results: %s)", (partial) => {
		const active = call("active-a", "active-b");
		const source = [
			call("historical"),
			{ role: "user" as const, content: "Resume work." },
			active,
			...(partial ? [result("active-a")] : []),
		];
		const repaired = repairMissingToolResults(source, planning);
		expect(
			results(repaired)
				.filter((b) => b.is_error)
				.map((b) => b.tool_use_id),
		).toEqual(["historical"]);
		expect(findCutIndex(repaired, 1, () => 100)).toBeLessThanOrEqual(
			repaired.indexOf(active),
		);
		expect(results(repaired).some((b) => b.tool_use_id === "active-b")).toBe(
			false,
		);
	});

	it("retains real delayed and interleaved results instead of fabricating replacements", () => {
		const source = [
			call("a", "b"),
			result("a"),
			result("b"),
			{ role: "assistant" as const, content: "Done" },
		];
		const repaired = repairMissingToolResults(source, planning);
		expect(repaired).toBe(source);
		expect(results(repaired).every((b) => !b.is_error)).toBe(true);
	});

	it("repairs a trailing call once a later human message establishes resumption", () => {
		const source = [
			call("interrupted"),
			{ role: "user" as const, content: "Continue." },
		];
		expect(results(repairMissingToolResults(source, planning))).toMatchObject([
			{ tool_use_id: "interrupted", is_error: true },
		]);
	});
});
