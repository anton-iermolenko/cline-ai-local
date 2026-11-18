import { type AgentTool, createTool } from "@cline/shared";
import { isMcpToolVisibleToModel } from "./apps";
import { withBrowserExecutionWait } from "./browser-wait";
import { withExpertJobWait } from "./expert-wait";
import { defaultMcpToolNameTransform } from "./name-transform";
import type { CreateMcpToolsOptions, McpToolDescriptor } from "./types";

function defaultMcpDescription(
	serverName: string,
	tool: McpToolDescriptor,
): string {
	const base = tool.description?.trim();
	if (base) {
		return base;
	}
	return `Execute MCP tool "${tool.name}" from server "${serverName}".`;
}

export async function createMcpTools(
	options: CreateMcpToolsOptions,
): Promise<AgentTool[]> {
	const descriptors = await options.provider.listTools(options.serverName);
	const nameTransform = options.nameTransform ?? defaultMcpToolNameTransform;

	return descriptors.filter(isMcpToolVisibleToModel).map((descriptor) => {
		const agentToolName = nameTransform({
			serverName: options.serverName,
			toolName: descriptor.name,
		});

		const tool = createTool({
			name: agentToolName,
			resultPolicy: "cache-oversized",
			description: defaultMcpDescription(options.serverName, descriptor),
			inputSchema: descriptor.inputSchema,
			timeoutMs:
				descriptor._meta?.["io.cline/files-download"] === 1
					? Math.max(options.timeoutMs ?? 0, 15 * 60_000)
					: options.timeoutMs,
			retryable:
				descriptor._meta?.["io.cline/files-download"] === 1
					? false
					: options.retryable,
			maxRetries:
				descriptor._meta?.["io.cline/files-download"] === 1
					? 0
					: options.maxRetries,
			execute: async (input: unknown, context) =>
				options.provider.callTool({
					serverName: options.serverName,
					toolName: descriptor.name,
					arguments:
						input && typeof input === "object" && !Array.isArray(input)
							? (input as Record<string, unknown>)
							: undefined,
					context,
				}),
		});
		if (descriptor._meta?.["io.selkie/execution-wait"] === 1)
			return withBrowserExecutionWait(tool);
		return options.serverName === "consult-expert" &&
			descriptor.name === "expert_status"
			? withExpertJobWait(tool)
			: tool;
	});
}
