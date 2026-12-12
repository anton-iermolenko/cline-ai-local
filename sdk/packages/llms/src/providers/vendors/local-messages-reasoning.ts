import type { LanguageModelV4Middleware } from "@ai-sdk/provider";

/** Native QEngine/ninfer Messages replay plain reasoning without Anthropic signatures. */
export const localMessagesReasoningReplayMiddleware: LanguageModelV4Middleware =
	{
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
