import { describe, expect, it } from "vitest";
import {
	buildSummaryMessage,
	extractFileOps,
	formatToolActivitySummary,
	upgradeCompactionSummary,
} from "./compaction-shared";
import {
	normalizeSummary,
	probeSummaryFormat,
	renderContextSummary,
	renderHistoryRound,
	savedHistoryNotes,
	splitLegacyInventory,
} from "./summary-format";

describe("structured summary migration", () => {
	it("keeps Basic activity inventories in metadata rather than work notes", () => {
		const executionState = {
			readFiles: ["/earlier/input.md:1-8"],
			editedFiles: ["/earlier/output.md"],
			commands: [],
			changes: ["Saved the review"],
			outcomes: [],
		};
		const text = formatToolActivitySummary(executionState);
		expect(text).toContain("cline://history/files.txt");
		expect(text).not.toContain("/earlier/");
		expect(text).toContain("Saved the review");
		expect(
			extractFileOps([
				{
					role: "user",
					content: "Work notes",
					metadata: { kind: "compaction_work_summary", executionState },
				},
			]),
		).toEqual({
			readFiles: executionState.readFiles,
			modifiedFiles: executionState.editedFiles,
		});
	});
	it("preserves inventory examples quoted inside XML notes and legacy code fences", () => {
		const example = "## Files\nRead:\n- /example.md\nModified:\n- none";
		const raw = renderHistoryRound({
			text: example,
			firstRound: 1,
			lastRound: 1,
			mergeLevel: 0,
		});
		expect(normalizeSummary(raw)).toBe(raw);
		expect(savedHistoryNotes(raw)[0].text).toBe(example);
		const fenced = "```md\n" + example + "\n```";
		expect(splitLegacyInventory(fenced)).toEqual({
			text: fenced,
			readFiles: [],
			modifiedFiles: [],
		});
	});
	it("converts legacy spans, retains actual depth, and separates the inventory", () => {
		const legacy =
			"### Next chronological history section (rounds 1–4)\n\n<!-- compaction-merge-level: 3 -->\n\n- Preserve <widget> & its contract.\n\nAnd these are all the notes from rounds 1–4.\n\n## Files\nRead:\n- /inputs/spec.md\nModified:\n- /design/review.md:2-5";
		expect(probeSummaryFormat(legacy)).toBe("markdown");
		const message = upgradeCompactionSummary({
			role: "user" as const,
			content: legacy,
			metadata: { kind: "compaction_summary", summary: legacy },
		});
		const summary = message.metadata.summary;
		expect(probeSummaryFormat(summary)).toBe("xml");
		expect(savedHistoryNotes(summary)).toEqual([
			{
				firstRound: 1,
				lastRound: 4,
				mergeLevel: 3,
				text: "- Preserve <widget> & its contract.",
			},
		]);
		expect(JSON.stringify(message.content)).not.toContain("/inputs/spec.md");
		expect(extractFileOps([message])).toEqual({
			readFiles: ["/inputs/spec.md"],
			modifiedFiles: ["/design/review.md:2-5"],
		});
		expect(upgradeCompactionSummary(message)).toEqual(message);
	});
	it("probes wrapped XML and round-trips literal markup without escaping twice", () => {
		const note = {
			firstRound: 17,
			lastRound: 18,
			mergeLevel: 1,
			text: '- Literal </historySection> &lt; & "quotes"\n```xml\n<a>\n',
		};
		const raw = renderHistoryRound(note);
		expect(normalizeSummary(raw)).toBe(raw);
		expect(savedHistoryNotes(raw)).toEqual([
			{ ...note, text: note.text.trim() },
		]);
		const wrapped = renderContextSummary(raw);
		expect(probeSummaryFormat(wrapped)).toBe("xml");
		expect(normalizeSummary(wrapped)).toBe(raw);
		expect(renderContextSummary(wrapped)).toBe(wrapped);
	});
	it("migrates plain notes and old wrappers without treating prose as a file list", () => {
		const plain =
			"Context summary:\n\nThe following history sections are chronological, oldest first. Each records what was known at that stage; later sections may revise earlier conclusions.\n\n## State\n- Design review still pending.\n\nEnd of summarized history. The messages below continue the investigation from here and may update or resolve the earlier findings. Follow the latest user instructions and evidence.";
		expect(probeSummaryFormat(plain)).toBe("plain");
		expect(savedHistoryNotes(normalizeSummary(plain))[0].text).toBe(
			"## State\n- Design review still pending.",
		);
		expect(
			splitLegacyInventory("## Files\nThis section explains file ownership.")
				.text,
		).toContain("file ownership");
	});
	it("keeps the inventory out of new summaries and preserves following notes", () => {
		const old =
			"- Findings\n\n## Files\nRead:\n- /read.md\nModified:\n- /write.md\n\n## Next\n- Finish review.";
		expect(splitLegacyInventory(old)).toEqual({
			text: "- Findings\n\n## Next\n- Finish review.",
			readFiles: ["/read.md"],
			modifiedFiles: ["/write.md"],
		});
		const m = buildSummaryMessage({
			summary: "- Review complete.",
			fileOps: { readFiles: ["/read.md"], modifiedFiles: ["/write.md"] },
			tokensBefore: 100,
			userRunSpan: 1,
		});
		expect(JSON.stringify(m.content)).not.toContain("/read.md");
		expect(m.metadata!.details).toEqual({
			readFiles: ["/read.md"],
			modifiedFiles: ["/write.md"],
		});
	});
});
