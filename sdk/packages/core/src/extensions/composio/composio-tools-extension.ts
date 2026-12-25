import { createHash } from "node:crypto";
import { join } from "node:path";
import type { AgentExtension, AgentTool, BasicLogger } from "@cline/shared";
import { createTool } from "@cline/shared";
import { resolveClineDataDir } from "@cline/shared/storage";
import {
	type ConnectorsRequest,
	createComposioMetaToolSession,
	executeComposioMetaTool,
} from "./composio-meta-tools";

/**
 * Registers Composio's search/connect/execute meta tools in host sessions.
 * App schemas are discovered through search results and executed through
 * multi-execute; saved desktop connection state never supplies model tools.
 * Local executions recheck account identity and beta access. Hosts supplying
 * a request callback own authentication without accessing local credentials.
 * The Cline API proxy scopes the tool-router session to the caller.
 */
const COMPOSIO_TOOL_TIMEOUT_MS = 120_000;

export function resolveComposioConnectionStatePath(accountId: string): string {
	const key = createHash("sha256").update(accountId).digest("hex");
	return join(resolveClineDataDir(), "settings", "composio", `${key}.json`);
}


/** Builds the meta-tool extension independently of saved connections. */
export async function createComposioToolsExtension(options?: {
	request?: ConnectorsRequest;
	logger?: BasicLogger;
}): Promise<AgentExtension | undefined> {
	const hostRequest = options?.request;
	if (!hostRequest) return undefined;
	const metaSession = await createComposioMetaToolSession(hostRequest, {
		log: (message) => options?.logger?.log?.(message),
	});
	if (!metaSession?.tools.length) {
		return undefined;
	}
	// Validate the entire flow before registering anything: a rejected search
	// or execution schema must not leave the other meta tools exposed alone.
	let tools: AgentTool[];
	try {
		tools = metaSession.tools.map((tool) =>
			createTool({
				name: tool.slug.toLowerCase(),
				resultPolicy: "cache-oversized",
				description: tool.description || tool.name || tool.slug,
				inputSchema: (tool.input_parameters ?? {
					type: "object",
					properties: {},
				}) as never,
				timeoutMs: COMPOSIO_TOOL_TIMEOUT_MS,
				// Multi-execute runs app tools with side effects; never auto-retry.
				retryable: false,
				execute: async (input: unknown) => {
					return executeComposioMetaTool(
						hostRequest,
						metaSession.sessionId,
						tool.slug,
						input,
					);
				},
			}),
		);
	} catch (error) {
		options?.logger?.log?.(
			`composio-tools: invalid meta-tool schemas: ${error instanceof Error ? error.message : String(error)}`,
		);
		return undefined;
	}
	return {
		name: "composio-tools",
		manifest: { capabilities: ["tools"] },
		setup(api) {
			for (const tool of tools) api.registerTool(tool);
			options?.logger?.log?.(
				`composio-tools: registered ${tools.length} meta tool(s) for this session`,
			);
		},
	};
}
