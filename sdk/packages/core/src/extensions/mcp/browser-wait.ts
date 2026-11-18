import type { AgentTool } from "@cline/shared";
import { createJobWaitCapability } from "../../runtime/safety/job-wait";
import { expertWaitObservation } from "./expert-wait";

export function withBrowserExecutionWait(tool: AgentTool): AgentTool {
	return {
		...tool,
		waiting: createJobWaitCapability({
			observe: (output) => {
				const status = expertWaitObservation(output);
				if (status) return status;
				if (!output || typeof output !== "object") return;
				const envelope = output as Record<string, unknown>;
				if (envelope.isError || !Array.isArray(envelope.content)) return;
				for (const block of envelope.content) {
					if (block?.type !== "text" || typeof block.text !== "string")
						continue;
					try {
						const value = JSON.parse(block.text);
						if (value.state === "interrupted")
							return expertWaitObservation({
								...value,
								state: value.mode === "human" ? "waiting_for_input" : "failed",
							});
					} catch {
						/* Only structured status can verify a wait. */
					}
				}
				return undefined;
			},
		}),
		timeoutMs: Math.max(tool.timeoutMs ?? 0, 65_000),
		retryable: false,
		executionMode: "sequential",
	};
}
