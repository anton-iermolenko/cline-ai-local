import type { LanguageModelV4Middleware } from "@ai-sdk/provider";

/** QEngine replays plain reasoning and does not require Anthropic's signatures. */
export const qengineReasoningReplayMiddleware: LanguageModelV4Middleware = {
	specificationVersion: "v4",
	transformParams: async ({ params }) => ({
		...params,
		prompt: params.prompt.map((message) =>
			message.role !== "assistant"
				? message
				: {
						...message,
						content: message.content.map((part) =>
							part.type !== "reasoning"
								? part
								: {
										...part,
										providerOptions: {
											...part.providerOptions,
											anthropic: {
												...part.providerOptions?.anthropic,
												signature:
													part.providerOptions?.anthropic?.signature ?? "",
											},
										},
									},
						),
					},
		),
	}),
};
