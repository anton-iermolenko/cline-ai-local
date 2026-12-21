import { createHandlerAsync } from "@cline/llms";
import type { ProviderConfig } from "../../types/provider-settings";

type SummaryConversation = {
	request: string;
	assistantPrefill?: string;
	followUp?: { response: string; request: string };
};

/** Share the exact conversation between native counting and generation. */
export function buildSummaryMessages(options: SummaryConversation) {
	const messages: { role: "user" | "assistant"; content: string }[] = [
		{ role: "user", content: options.request },
	];
	if (options.followUp) {
		messages.push(
			{ role: "assistant", content: options.followUp.response },
			{ role: "user", content: options.followUp.request },
		);
	} else if (options.assistantPrefill) {
		messages.push({ role: "assistant", content: options.assistantPrefill });
	}
	return messages;
}

export async function generateSummary(
	options: SummaryConversation & {
		providerConfig: ProviderConfig;
		systemPrompt: string;
		maxOutputChars?: number;
		signal?: AbortSignal;
	},
) {
	options.signal?.throwIfAborted();
	const handler = await createHandlerAsync({
		...options.providerConfig,
		...(options.signal ? { abortSignal: options.signal } : {}),
		...(options.assistantPrefill && !options.followUp
			? { continueAssistantMessage: true }
			: {}),
	});
	options.signal?.throwIfAborted();
	let text = "";
	let reasoningChars = 0;
	let failed = false;
	let usedTools = false;
	let incompleteReason: string | undefined;
	for await (const chunk of handler.createMessage(
		options.systemPrompt,
		buildSummaryMessages(options),
	)) {
		options.signal?.throwIfAborted();
		if (chunk.type === "text") {
			text += chunk.text;
			if (options.maxOutputChars && text.length > options.maxOutputChars) {
				throw new Error("Summary exceeded its output limit.");
			}
		} else if (chunk.type === "reasoning") {
			reasoningChars += chunk.reasoning?.length ?? 0;
		} else if (chunk.type === "done") {
			if (!chunk.success && chunk.error) throw new Error(chunk.error);
			incompleteReason = chunk.incompleteReason ?? incompleteReason;
			failed ||= !chunk.success;
		} else if (chunk.type === "tool_calls") {
			usedTools = true;
		}
	}
	options.signal?.throwIfAborted();
	// Handlers may finish normally without emitting an optional done chunk.
	return { text, reasoningChars, failed, usedTools, incompleteReason };
}
