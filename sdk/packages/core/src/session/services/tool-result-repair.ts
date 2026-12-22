import type {
	ContentBlock,
	MessageWithMetadata,
	TextContent,
	ToolResultContent,
} from "@cline/shared";

const MISSING_TOOL_RESULT_TEXT =
	"Tool execution was interrupted before a result was produced.";

/** Repair request projections only; the canonical transcript is never changed. */
export function repairMissingToolResults(
	messages: MessageWithMetadata[],
	options: {
		/** Compaction must keep calls in an unfinished trailing turn protected. */
		preservePendingTail?: boolean;
		/** API serialization merges follow-ups; compaction preserves their metadata. */
		mergeUserFollowups?: boolean;
	} = {},
): MessageWithMetadata[] {
	const existingToolResultIds = collectToolResultIds(messages);
	if (options.preservePendingTail) {
		// A final assistant tool turn, including partial parallel results, can
		// still be running. Only calls followed by conversational progress are
		// historical gaps. Never synthesize a result for an active tail.
		const trailingTurn = [...messages]
			.reverse()
			.find((m) => !isToolResultOnlyMessage(m));
		if (
			trailingTurn?.role === "assistant" &&
			Array.isArray(trailingTurn.content)
		) {
			for (const block of trailingTurn.content) {
				if (block.type === "tool_use") existingToolResultIds.add(block.id);
			}
		}
	}
	const repaired: MessageWithMetadata[] = [];
	const pendingMissingToolCalls = new Map<string, string>();
	let changed = false;

	const flushMissing = () => {
		if (pendingMissingToolCalls.size === 0) {
			return;
		}
		pushRepairedMessage(
			createMissingToolResultMessage(pendingMissingToolCalls),
		);
		pendingMissingToolCalls.clear();
		changed = true;
	};

	const pushRepairedMessage = (message: MessageWithMetadata) => {
		const previous = repaired.at(-1);
		if (
			options.mergeUserFollowups !== false &&
			shouldMergeUserAfterToolResults(previous, message)
		) {
			repaired[repaired.length - 1] = {
				...previous,
				content: [
					...previous.content,
					...contentBlocksForUserMerge(message.content),
				],
			};
			changed = true;
			return;
		}
		repaired.push(message);
	};

	for (const message of messages) {
		if (isToolResultOnlyMessage(message)) {
			pushRepairedMessage(
				appendMissingToolResults(message, pendingMissingToolCalls),
			);
			if (pendingMissingToolCalls.size > 0) {
				pendingMissingToolCalls.clear();
				changed = true;
			}
			continue;
		}

		if (Array.isArray(message.content)) {
			const toolResults = message.content.filter(
				(block): block is ToolResultContent => block.type === "tool_result",
			);
			const otherBlocks = message.content.filter(
				(block) => block.type !== "tool_result",
			);

			if (toolResults.length > 0) {
				const toolResultMessage = appendMissingToolResults(
					{
						...message,
						role: "user",
						content: toolResults,
					},
					pendingMissingToolCalls,
				);
				pushRepairedMessage(toolResultMessage);
				if (pendingMissingToolCalls.size > 0) {
					pendingMissingToolCalls.clear();
				}
				changed = true;
			}

			if (otherBlocks.length > 0 || toolResults.length === 0) {
				if (toolResults.length === 0) {
					flushMissing();
				}
				const nextMessage =
					toolResults.length > 0
						? {
								...message,
								content: otherBlocks,
							}
						: message;
				pushRepairedMessage(nextMessage);
				if (nextMessage.role === "assistant") {
					trackMissingToolCalls(
						nextMessage,
						existingToolResultIds,
						pendingMissingToolCalls,
					);
				}
			}
			continue;
		}

		flushMissing();
		pushRepairedMessage(message);
	}

	flushMissing();
	return changed ? repaired : messages;
}

function appendMissingToolResults(
	message: MessageWithMetadata,
	pendingMissingToolCalls: ReadonlyMap<string, string>,
): MessageWithMetadata {
	if (pendingMissingToolCalls.size === 0 || !Array.isArray(message.content)) {
		return message;
	}
	return {
		...message,
		role: "user",
		content: [
			...message.content,
			...createMissingToolResultBlocks(pendingMissingToolCalls),
		],
	};
}

function shouldMergeUserAfterToolResults(
	previous: MessageWithMetadata | undefined,
	next: MessageWithMetadata,
): previous is MessageWithMetadata & { content: ToolResultContent[] } {
	return (
		previous?.role === "user" &&
		next.role === "user" &&
		isToolResultOnlyMessage(previous) &&
		contentBlocksForUserMerge(next.content).length > 0
	);
}

function contentBlocksForUserMerge(
	content: MessageWithMetadata["content"],
): ContentBlock[] {
	return typeof content === "string"
		? content.length > 0
			? [{ type: "text", text: content } satisfies TextContent]
			: []
		: content;
}

function collectToolResultIds(messages: MessageWithMetadata[]): Set<string> {
	const ids = new Set<string>();
	for (const message of messages) {
		if (!Array.isArray(message.content)) {
			continue;
		}
		for (const block of message.content) {
			if (block.type === "tool_result") {
				ids.add(block.tool_use_id);
			}
		}
	}
	return ids;
}

function isToolResultOnlyMessage(message: MessageWithMetadata): boolean {
	return (
		message.role === "user" &&
		Array.isArray(message.content) &&
		message.content.length > 0 &&
		message.content.every((block) => block.type === "tool_result")
	);
}

function trackMissingToolCalls(
	message: MessageWithMetadata,
	existingToolResultIds: Set<string>,
	pendingMissingToolCalls: Map<string, string>,
): void {
	if (!Array.isArray(message.content)) {
		return;
	}
	for (const block of message.content) {
		if (block.type !== "tool_use" || existingToolResultIds.has(block.id)) {
			continue;
		}
		pendingMissingToolCalls.set(block.id, block.name);
	}
}

function createMissingToolResultMessage(
	toolCalls: ReadonlyMap<string, string>,
): MessageWithMetadata {
	return {
		role: "user",
		content: createMissingToolResultBlocks(toolCalls),
	};
}

function createMissingToolResultBlocks(
	toolCalls: ReadonlyMap<string, string>,
): ToolResultContent[] {
	return Array.from(toolCalls, ([toolUseId, toolName]) => ({
		type: "tool_result",
		tool_use_id: toolUseId,
		name: toolName,
		content: [
			{
				type: "text",
				text: formatMissingToolResultText(toolName),
			},
		],
		is_error: true,
	}));
}

function formatMissingToolResultText(toolName: string): string {
	return toolName
		? `${MISSING_TOOL_RESULT_TEXT} Tool: ${toolName}.`
		: MISSING_TOOL_RESULT_TEXT;
}
