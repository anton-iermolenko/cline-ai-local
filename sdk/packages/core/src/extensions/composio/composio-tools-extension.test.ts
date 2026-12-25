import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	createSession: vi.fn(),
	execute: vi.fn(),
}));

vi.mock("./composio-meta-tools", () => ({
	createComposioMetaToolSession: mocks.createSession,
	executeComposioMetaTool: mocks.execute,
}));

import { createComposioToolsExtension } from "./composio-tools-extension";

describe("createComposioToolsExtension", () => {
	beforeEach(() => {
		mocks.createSession.mockReset();
		mocks.execute.mockReset();
	});

	it("does not register tools when the host does not provide a connectors request", async () => {
		await expect(createComposioToolsExtension()).resolves.toBeUndefined();
		expect(mocks.createSession).not.toHaveBeenCalled();
	});

	it("registers meta tools and executes them through the host request", async () => {
		mocks.createSession.mockResolvedValue({
			sessionId: "session-1",
			tools: [
				{
					slug: "COMPOSIO_SEARCH_TOOLS",
					name: "Search",
					description: "Search tools",
					input_parameters: { type: "object" },
				},
			],
		});
		mocks.execute.mockResolvedValue({ successful: true });
		const request = vi.fn(async () => new Response("{}"));
		const extension = await createComposioToolsExtension({ request });
		expect(extension?.name).toBe("composio-tools");
		const tools: Array<{ name: string; execute: (input: unknown) => Promise<unknown> }> = [];
		const api = {
			registerTool: (tool: { name: string; execute: (input: unknown) => Promise<unknown> }) =>
				tools.push(tool),
		};
		extension?.setup?.(api as never, {} as never);
		expect(mocks.createSession).toHaveBeenCalledWith(request, expect.any(Object));
		expect(tools.map((tool) => tool.name)).toEqual(["composio_search_tools"]);
		await expect(tools[0]?.execute({ query: "mail" })).resolves.toEqual({ successful: true });
		expect(mocks.execute).toHaveBeenCalledWith(request, "session-1", "COMPOSIO_SEARCH_TOOLS", { query: "mail" });
	});

	it("does not register tools when meta-session creation fails", async () => {
		mocks.createSession.mockResolvedValue(undefined);
		await expect(
			createComposioToolsExtension({ request: vi.fn(async () => new Response("{}")) }),
		).resolves.toBeUndefined();
	});
});
