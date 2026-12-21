/** Persisted summary format. Historical text is escaped, never interpreted as markup. */
export interface HistoryNotes {
	text: string;
	firstRound: number;
	lastRound: number;
	mergeLevel: number;
}

export const FILE_INVENTORY_URI = "cline://history/files.txt";
const heading =
	/^### Next chronological history section \(rounds? (\d+)(?:(?: & |–)(\d+))?\)$/gm;
const level = /^<!-- compaction-merge-level: (\d+) -->$/m;
const section =
	/<historySection firstRound="(\d+)" lastRound="(\d+)" mergeLevel="(\d+)">\n([\s\S]*?)\n<\/historySection>/g;

export function escapeXml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

export function unescapeXml(text: string): string {
	return text
		.replace(/&apos;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&gt;/g, ">")
		.replace(/&lt;/g, "<")
		.replace(/&amp;/g, "&");
}

export function probeSummaryFormat(text: string): "xml" | "markdown" | "plain" {
	if (
		/^<historySection firstRound="\d+" lastRound="\d+" mergeLevel="\d+">/m.test(
			text,
		) ||
		/^<contextSummary formatVersion="2"/m.test(text)
	)
		return "xml";
	if (/^### Next chronological history section/m.test(text)) return "markdown";
	return "plain";
}

/** Only remove the generated inventory, preserving sections after it. */
export function splitLegacyInventory(text: string): {
	text: string;
	readFiles: string[];
	modifiedFiles: string[];
} {
	const readFiles: string[] = [],
		modifiedFiles: string[] = [];
	// Literal examples inside a history record or code fence are evidence,
	// not the generated inventory appended outside those records.
	const protectedRanges = [...text.matchAll(section)].map((match) => [
		match.index!,
		match.index! + match[0].length,
	]);
	let fence: { marker: string; start: number } | undefined;
	for (const match of text.matchAll(/^[\t ]*(`{3,}|~{3,})[^\r\n]*$/gm)) {
		if (!fence) fence = { marker: match[1], start: match.index! };
		else if (
			match[1][0] === fence.marker[0] &&
			match[1].length >= fence.marker.length &&
			match[0].trim() === match[1]
		) {
			protectedRanges.push([fence.start, match.index! + match[0].length]);
			fence = undefined;
		}
	}
	if (fence) protectedRanges.push([fence.start, text.length]);
	const cleaned = text.replace(
		/^## Files\r?\n(?:Read|Edited|Modified):[^\n]*(?:\r?\n(?:(?:Read|Modified|Edited):[^\n]*|-[^\n]*|[\t ]*))*/gm,
		(block, offset: number) => {
			if (
				protectedRanges.some(([start, end]) => offset >= start && offset < end)
			)
				return block;
			let target = readFiles;
			for (const line of block.split(/\r?\n/)) {
				if (/^(?:Modified|Edited):/.test(line)) target = modifiedFiles;
				else if (/^Read:/.test(line)) target = readFiles;
				else if (line.startsWith("- ") && line !== "- none")
					target.push(line.slice(2).trim());
			}
			return "";
		},
	);
	return { text: cleaned.trim(), readFiles, modifiedFiles };
}

function unwrap(text: string): string {
	return text
		.trim()
		.replace(
			/^<(?:CONTEXT_CONTINUITY|contextContinuity)>[\s\S]*?<\/(?:CONTEXT_CONTINUITY|contextContinuity)>\n?/,
			"",
		)
		.replace(/^Context summary:\s*/, "")
		.replace(
			/^The following history sections are chronological, oldest first\.[^\n]*\n*/,
			"",
		)
		.replace(/\n*End of summarized history\. The messages below[^\n]*$/, "")
		.replace(/^<contextSummary formatVersion="2" order="oldestFirst">\n/, "")
		.replace(/\n<\/contextSummary>$/, "")
		.replace(/^<summaryNotice>[\s\S]*?<\/summaryNotice>\n*/, "")
		.trim();
}

export function renderHistoryRound(notes: HistoryNotes): string {
	return `<historySection firstRound="${notes.firstRound}" lastRound="${notes.lastRound}" mergeLevel="${notes.mergeLevel}">\n${escapeXml(notes.text.trim())}\n</historySection>`;
}

export function savedHistoryNotes(summary: string): HistoryNotes[] {
	const text = splitLegacyInventory(unwrap(summary)).text;
	if (!text) return [];
	if (probeSummaryFormat(text) === "xml") {
		const notes: HistoryNotes[] = [];
		let end = 0;
		for (const match of text.matchAll(section)) {
			// Preserve unexpected prose rather than silently dropping old evidence.
			const prefix = text.slice(end, match.index).trim();
			if (prefix)
				notes.push({
					text: prefix,
					firstRound: 1,
					lastRound: 1,
					mergeLevel: 0,
				});
			notes.push({
				firstRound: Number(match[1]),
				lastRound: Number(match[2]),
				mergeLevel: Number(match[3]),
				text: unescapeXml(match[4]),
			});
			end = match.index! + match[0].length;
		}
		const tail = text.slice(end).trim();
		if (tail)
			notes.push({
				text: tail,
				firstRound: (notes.at(-1)?.lastRound ?? 0) + 1,
				lastRound: (notes.at(-1)?.lastRound ?? 0) + 1,
				mergeLevel: 0,
			});
		return notes;
	}
	const headings = [...text.matchAll(heading)];
	const notes: HistoryNotes[] = [];
	const prefix = text.slice(0, headings[0]?.index ?? text.length).trim();
	if (prefix)
		notes.push({ text: prefix, firstRound: 1, lastRound: 1, mergeLevel: 0 });
	for (let i = 0; i < headings.length; i++) {
		const match = headings[i];
		const body = text.slice(
			match.index! + match[0].length,
			headings[i + 1]?.index,
		);
		const firstRound = Number(match[1]),
			lastRound = Number(match[2] ?? match[1]);
		notes.push({
			firstRound,
			lastRound,
			mergeLevel:
				body.match(level)?.[1] === undefined
					? Math.ceil(Math.log2(Math.max(1, lastRound - firstRound + 1)))
					: Number(body.match(level)![1]),
			text: body
				.replace(level, "")
				.replace(
					/^And these are all the notes from rounds? \d+(?:(?: & |–)\d+)?\.$/gm,
					"",
				)
				.trim(),
		});
	}
	return notes;
}

/** Probe and upgrade without a model call; current XML round-trips unchanged. */
export function normalizeSummary(summary: string): string {
	return savedHistoryNotes(summary).map(renderHistoryRound).join("\n\n");
}

export function renderContextSummary(summary: string): string {
	return `<contextSummary formatVersion="2" order="oldestFirst">\n<summaryNotice>Generated history from this conversation, oldest first. Later evidence and user corrections take precedence. Continue the remaining work; completed actions stay completed unless invalidated. The messages after this summary continue the conversation. Full file inventory is available on demand at ${FILE_INVENTORY_URI}; retrieve only what is needed.</summaryNotice>\n\n${normalizeSummary(summary)}\n</contextSummary>`;
}
