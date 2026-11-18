import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { createDefaultMcpServerClientFactory } from "./client";
import {
	downloadFile,
	FILES_CLIENT_CAPABILITIES,
	FILES_EXTENSION,
	McpFiles,
	parseDownloadTarget,
} from "./files";
import { InMemoryMcpManager } from "./manager";
import { createMcpTools } from "./tools";
import type { McpServerRegistration } from "./types";

type TestResult = {
	isError?: boolean;
	_meta: Record<string, unknown>;
	content: Array<{ text: string }>;
};

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
	for (const close of cleanup.splice(0).reverse()) await close();
});
const digest = (bytes: Buffer) => ({
	algorithm: "sha-256",
	value: createHash("sha256").update(bytes).digest("base64url"),
});
async function fixture() {
	const directory = await mkdtemp(join(tmpdir(), "cline-files-test-"));
	cleanup.push(() => rm(directory, { recursive: true, force: true }));
	const bytes = Buffer.concat([
		Buffer.from("JSON 😀é\r\n\u0000"),
		Buffer.from(Array.from({ length: 100003 }, (_, i) => i % 256)),
	]);
	const seen: Array<{ path: string; authorization?: string; cookie?: string }> =
		[];
	const requests: Array<{
		method: string;
		params?: {
			_meta?: Record<string, { extensions: Record<string, unknown> }>;
		};
	}> = [];
	let toolCalls = 0;
	let redirectTo: string | undefined;
	const server: Server = createServer(async (req, res) => {
		seen.push({
			path: req.url ?? "",
			authorization: req.headers.authorization,
			cookie: req.headers.cookie,
		});
		if (req.method === "GET") {
			if (req.url?.includes("redirect")) {
				res.writeHead(302, { location: "/must-not-follow" });
				res.end();
				return;
			}
			if (req.url?.includes("slow")) {
				res.writeHead(200);
				res.write(bytes.subarray(0, 10));
				req.on("close", () => res.end());
				return;
			}
			if (req.url?.includes("gzip")) {
				res.writeHead(200, { "Content-Encoding": "gzip" });
				res.end(gzipSync(bytes));
				return;
			}
			res.end(bytes);
			return;
		}
		if (redirectTo) {
			res.writeHead(307, { location: redirectTo });
			res.end();
			return;
		}
		let text = "";
		for await (const chunk of req) text += chunk;
		const message = JSON.parse(text || "{}");
		requests.push(message);
		if (message.id === undefined) {
			res.writeHead(202);
			res.end();
			return;
		}
		let result: unknown;
		switch (message.method) {
			case "initialize":
				result = {
					protocolVersion: "2025-11-25",
					capabilities: { tools: {} },
					serverInfo: { name: "fixture", version: "1" },
				};
				break;
			case "server/discover":
				result = { capabilities: { extensions: { [FILES_EXTENSION]: {} } } };
				break;
			case "tools/list":
				result = {
					tools: [
						{ name: "export", inputSchema: { type: "object" } },
						{
							name: "renamed_wait",
							inputSchema: { type: "object" },
							_meta: { "io.selkie/execution-wait": 1 },
						},
					],
				};
				break;
			case "tools/call":
				toolCalls++;
				if (message.params.name === "renamed_wait")
					await new Promise((resolve) => setTimeout(resolve, 1100));
				result = {
					content: [
						{
							type: "text",
							text: JSON.stringify({
								job_id: "job",
								state: "completed",
								revision: 1,
							}),
						},
					],
					_meta: {
						[FILES_EXTENSION]: {
							downloads: [
								{
									name: "../../artifact.bin",
									mimeType: "application/octet-stream",
									size: bytes.length,
									digest: digest(bytes),
									path: "/files/secret-target",
									credentials: "include",
								},
							],
						},
					},
				};
				break;
			default:
				res.writeHead(200, { "Content-Type": "application/json" });
				res.end(
					JSON.stringify({
						jsonrpc: "2.0",
						id: message.id,
						error: { code: -32601, message: "Unknown method" },
					}),
				);
				return;
		}
		res.writeHead(200, { "Content-Type": "application/json" });
		res.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	cleanup.push(async () => {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});
	const port = (server.address() as { port: number }).port;
	const registration: McpServerRegistration = {
		name: "fixture",
		transport: {
			type: "streamableHttp",
			url: `http://127.0.0.1:${port}/mcp?tenant=fixture`,
			headers: { Authorization: "Bearer synthetic-test" },
		},
	};
	const target = (extra: Record<string, unknown> = {}) => ({
		name: "data.bin",
		mimeType: "application/octet-stream",
		size: bytes.length,
		digest: digest(bytes),
		path: "/files/data",
		credentials: "include",
		...extra,
	});
	return {
		directory,
		bytes,
		seen,
		requests,
		registration,
		target,
		calls: () => toolCalls,
		redirectMcp: (url: string) => {
			redirectTo = url;
		},
	};
}

describe("MCP files draft download profile", () => {
	it("streams exact bytes, verifies SHA-256 and forwards only the MCP Authorization credential", async () => {
		const f = await fixture();
		const result = await downloadFile(
			parseDownloadTarget(f.target(), f.registration),
			{ directory: f.directory, authorization: "Bearer synthetic-test" },
		);
		expect(await readFile(result.path)).toEqual(f.bytes);
		expect(result.digest).toEqual(digest(f.bytes));
		expect(f.seen[0]).toEqual({
			path: "/mcp/files/data?tenant=fixture",
			authorization: "Bearer synthetic-test",
			cookie: undefined,
		});
		const omitted = await downloadFile(
			parseDownloadTarget(f.target({ credentials: "omit" }), f.registration),
			{ directory: f.directory, authorization: "Bearer synthetic-test" },
		);
		expect(await readFile(omitted.path)).toEqual(f.bytes);
		expect(f.seen[1].authorization).toBeUndefined();
		expect(omitted.path).not.toBe(result.path);
	});
	it("verifies decoded content and aborts oversized or corrupt transfers without leaving partial files", async () => {
		const f = await fixture();
		const result = await downloadFile(
			parseDownloadTarget(f.target({ path: "/files/gzip" }), f.registration),
			{ directory: f.directory },
		);
		expect(await readFile(result.path)).toEqual(f.bytes);
		const before = await readdir(f.directory);
		for (const extra of [
			{ size: 2 },
			{ size: f.bytes.length + 1 },
			{ digest: digest(Buffer.from("wrong")) },
			{ path: "/files/gzip", size: 2 },
		]) {
			await expect(
				downloadFile(parseDownloadTarget(f.target(extra), f.registration), {
					directory: f.directory,
				}),
			).rejects.toThrow();
			expect(await readdir(f.directory)).toEqual(before);
		}
	});
	it("does not follow redirects and cleans up a cancelled streaming download", async () => {
		const f = await fixture();
		await expect(
			downloadFile(
				parseDownloadTarget(
					f.target({ path: "/files/redirect" }),
					f.registration,
				),
				{ directory: f.directory },
			),
		).rejects.toThrow();
		expect(f.seen).toHaveLength(1);
		const controller = new AbortController();
		const pending = downloadFile(
			parseDownloadTarget(f.target({ path: "/files/slow" }), f.registration),
			{ directory: f.directory, signal: controller.signal },
		);
		setTimeout(() => controller.abort(), 40);
		await expect(pending).rejects.toThrow();
		expect(await readdir(f.directory)).toEqual([]);
	});
	it("rejects unsafe targets, headers, credentials and private-network URLs", async () => {
		const f = await fixture();
		for (const extra of [
			{ path: "/../files" },
			{ path: "/files/%2e%2e" },
			{ url: "https://example.com/file" },
			{ credentials: "invalid" },
			{ size: -1 },
			{ form: {} },
			{ headers: { Cookie: "secret" } },
			{ headers: { authorization: "secret" } },
			{ headers: { "X-Forwarded-Host": "other" } },
			{ headers: { "X-Test": "bad\r\nvalue" } },
			{ expiresAt: "2000-01-01T00:00:00Z" },
			{ digest: { algorithm: "md5", value: "x" } },
		])
			expect(() =>
				parseDownloadTarget(f.target(extra), f.registration),
			).toThrow();
		const remote = f.target({
			path: undefined,
			url: "https://127.0.0.1/file",
			credentials: "omit",
		});
		await expect(
			downloadFile(
				parseDownloadTarget(remote, {
					...f.registration,
					transport: { type: "stdio", command: "fake" },
				}),
				{ directory: f.directory },
			),
		).rejects.toThrow(/disallowed/);
		expect(await readdir(f.directory)).toEqual([]);
		expect(() =>
			parseDownloadTarget(
				f.target({ path: undefined, url: "https://elsewhere.example/file" }),
				f.registration,
			),
		).toThrow(/credential/);
	});
	it("negotiates the extension and consumes private targets before returning results to the model", async () => {
		const f = await fixture();
		const client = await createDefaultMcpServerClientFactory({
			fileDownloads: { directory: f.directory },
		})(f.registration);
		cleanup.push(() => client.disconnect());
		await client.connect();
		await client.listTools();
		const result = (await client.callTool({ name: "export" })) as TestResult;
		expect(JSON.stringify(result)).not.toContain("secret-target");
		expect(JSON.stringify(result)).not.toContain("synthetic-test");
		expect(result._meta[FILES_EXTENSION]).toBeUndefined();
		const receipt = JSON.parse(result.content.at(-1)?.text ?? "{}").files[0];
		expect(await readFile(receipt.path)).toEqual(f.bytes);
		expect(receipt.name).toBe("artifact.bin");
		expect(
			f.requests.find((message) => message.method === "tools/list")?.params
				?._meta?.[FILES_CLIENT_CAPABILITIES]?.extensions[FILES_EXTENSION],
		).toEqual({ download: {} });
		expect(
			f.requests.find((message) => message.method === "tools/call")?.params
				?._meta?.[FILES_CLIENT_CAPABILITIES]?.extensions[FILES_EXTENSION],
		).toEqual({ download: {} });
		expect(f.calls()).toBe(1);
		const tools = await createMcpTools({
			serverName: "fixture",
			provider: {
				listTools: async () => client.listTools(),
				callTool: async (request) =>
					client.callTool({
						name: request.toolName,
						arguments: request.arguments,
					}),
			},
		});
		expect(tools[0].timeoutMs).toBeGreaterThanOrEqual(15 * 60_000);
		expect(tools[0].retryable).toBe(false);
		expect(tools[0].maxRetries).toBe(0);
	});
	it("does not reuse an earlier origin's credential after a native MCP redirect", async () => {
		const first = await fixture(),
			second = await fixture();
		const client = await createDefaultMcpServerClientFactory({
			fileDownloads: { directory: first.directory },
		})(first.registration);
		cleanup.push(() => client.disconnect());
		await client.connect();
		if (second.registration.transport.type === "stdio")
			throw new Error("Expected HTTP fixture");
		first.redirectMcp(second.registration.transport.url);
		await client.listTools();
		const result = (await client.callTool({ name: "export" })) as TestResult;
		expect(result.isError).toBeUndefined();
		const transfer = second.seen.find((request) =>
			request.path.includes("/files/secret-target"),
		);
		expect(transfer).toBeDefined();
		expect(transfer?.authorization).toBeUndefined();
	});
	it("permits a verified 60-second browser wait despite a shorter ordinary MCP timeout", async () => {
		const f = await fixture();
		f.registration.timeoutSeconds = 1;
		const client = await createDefaultMcpServerClientFactory({
			fileDownloads: { directory: f.directory },
		})(f.registration);
		cleanup.push(() => client.disconnect());
		await client.connect();
		await client.listTools();
		const result = (await client.callTool({
			name: "renamed_wait",
			arguments: { job_id: "job", wait_seconds: 60 },
		})) as TestResult;
		expect(result.isError).toBeUndefined();
		expect(f.calls()).toBe(1);
	});
	it("strips unsolicited targets and rejects unknown extension revisions without downloading", async () => {
		const f = await fixture();
		const files = new McpFiles(f.registration, { directory: f.directory });
		await files.negotiate(async () => ({
			capabilities: {
				extensions: { [FILES_EXTENSION]: { revision: "future" } },
			},
		}));
		const result = (await files.consume({
			content: [],
			_meta: { [FILES_EXTENSION]: { downloads: [f.target()] } },
		})) as TestResult;
		expect(result.isError).toBe(true);
		expect(JSON.stringify(result)).not.toContain("/files/data");
		expect(f.seen).toHaveLength(0);
	});
});

describe("browser execution wait integration", () => {
	it("recognizes descriptor metadata through renamed tools and verifies terminal interruption", async () => {
		const tools = await createMcpTools({
			serverName: "umbrella",
			provider: {
				listTools: async () => [
					{
						name: "prefix_wait",
						inputSchema: { type: "object" },
						_meta: { "io.selkie/execution-wait": 1 },
					},
				],
				callTool: async () => ({
					content: [
						{
							type: "text",
							text: JSON.stringify({
								job_id: "one",
								state: "interrupted",
								mode: "human",
								revision: 1,
							}),
						},
					],
				}),
			},
		});
		const tool = tools[0];
		expect(tool.timeoutMs).toBeGreaterThanOrEqual(65000);
		expect(tool.retryable).toBe(false);
		const output = await tool.execute(
			{ job_id: "one", wait_seconds: 0 },
			{ agentId: "test", iteration: 1 },
		);
		expect(tool.waiting?.observe(output)?.state).toBe("waiting_for_input");
	});
	it("does not serialize cancellation behind a pending wait in the MCP manager", async () => {
		let release: () => void = () => {};
		const pending = new Promise<void>((resolve) => {
			release = resolve;
		});
		const manager = new InMemoryMcpManager({
			clientFactory: () => ({
				connect: async () => {},
				disconnect: async () => {},
				listTools: async () => [
					{
						name: "wait",
						inputSchema: {},
						_meta: { "io.selkie/execution-wait": 1 },
					},
					{
						name: "cancel",
						inputSchema: {},
						_meta: { "io.selkie/execution-cancel": 1 },
					},
				],
				callTool: async (request) => {
					if (request.name === "wait") await pending;
					else release();
					return { name: request.name };
				},
			}),
		});
		cleanup.push(() => manager.dispose());
		await manager.registerServer({
			name: "browser",
			transport: { type: "stdio", command: "fake" },
		});
		await manager.listTools("browser");
		const wait = manager.callTool({ serverName: "browser", toolName: "wait" });
		expect(
			await manager.callTool({ serverName: "browser", toolName: "cancel" }),
		).toEqual({ name: "cancel" });
		expect(await wait).toEqual({ name: "wait" });
	});
});
