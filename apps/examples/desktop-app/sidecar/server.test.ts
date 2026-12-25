import { describe, expect, it, vi } from "vitest";
import {
	MAX_RECORDED_AUDIO_BASE64_BYTES,
	MAX_RECORDED_AUDIO_BYTES,
} from "../webview/lib/voice-input-limits";
import { createFetchHandler, createWebSocketHandler } from "./server";
import type { SidecarContext } from "./types";

const TEST_APPROVAL_TOKEN = "test-approval-token";

function createTestServer() {
	return {
		port: 3126,
		upgrade: vi.fn(() => true),
	};
}

function createHandler(onShutdown = vi.fn()) {
	return createFetchHandler(
		{} as SidecarContext,
		onShutdown,
		TEST_APPROVAL_TOKEN,
	);
}

describe("sidecar WebSocket payload limit", () => {
	it("accepts every recording allowed by the voice input size limit", () => {
		const handler = createWebSocketHandler({} as SidecarContext);

		expect(MAX_RECORDED_AUDIO_BYTES).toBe(25 * 1024 * 1024);
		expect(handler.maxPayloadLength).toBeGreaterThan(
			MAX_RECORDED_AUDIO_BASE64_BYTES,
		);
	});
});

describe("sidecar HTTP origin checks", () => {
	it("rejects cross-origin shutdown preflight requests", async () => {
		const server = createTestServer();
		const response = await createHandler()(
			new Request("http://127.0.0.1:3126/shutdown", {
				method: "OPTIONS",
				headers: {
					origin: "https://attacker.example",
					"access-control-request-method": "POST",
				},
			}),
			server,
		);

		expect(response?.status).toBe(403);
		expect(response?.headers.get("access-control-allow-origin")).toBeNull();
	});

	it("rejects cross-origin shutdown POST requests", async () => {
		const onShutdown = vi.fn();
		const server = createTestServer();
		const response = await createHandler(onShutdown)(
			new Request("http://127.0.0.1:3126/shutdown", {
				method: "POST",
				headers: {
					origin: "https://attacker.example",
				},
			}),
			server,
		);

		expect(response?.status).toBe(403);
		expect(onShutdown).not.toHaveBeenCalled();
	});

	it("rejects cross-origin websocket upgrades", async () => {
		const server = createTestServer();
		const response = await createHandler()(
			new Request("http://127.0.0.1:3126/transport", {
				headers: {
					origin: "https://attacker.example",
				},
			}),
			server,
		);

		expect(response?.status).toBe(404);
		expect(server.upgrade).not.toHaveBeenCalled();
	});

	it("does not grant approval authority to originless local clients", async () => {
		const server = createTestServer();
		await createHandler()(
			new Request(
				`http://127.0.0.1:3126/transport?approval_token=${TEST_APPROVAL_TOKEN}`,
			),
			server,
		);

		expect(server.upgrade).toHaveBeenCalledWith(expect.any(Request), {
			data: { canApproveTools: false },
		});
	});

	it("grants approval authority to the trusted desktop webview", async () => {
		const server = createTestServer();
		await createHandler()(
			new Request(
				`http://127.0.0.1:3126/transport?approval_token=${TEST_APPROVAL_TOKEN}`,
				{
					headers: { origin: "tauri://localhost" },
				},
			),
			server,
		);

		expect(server.upgrade).toHaveBeenCalledWith(expect.any(Request), {
			data: { canApproveTools: true },
		});
	});

	it("allows desktop webview origins in preflight responses", async () => {
		const server = createTestServer();
		const response = await createHandler()(
			new Request("http://127.0.0.1:3126/api/marketplace/catalog", {
				method: "OPTIONS",
				headers: {
					origin: "tauri://localhost",
					"access-control-request-method": "GET",
				},
			}),
			server,
		);

		expect(response?.status).toBe(204);
		expect(response?.headers.get("access-control-allow-origin")).toBe(
			"tauri://localhost",
		);
	});

	it("does not grant approval authority to a spoofed trusted origin", async () => {
		const server = createTestServer();
		await createHandler()(
			new Request("http://127.0.0.1:3126/transport", {
				headers: { origin: "tauri://localhost" },
			}),
			server,
		);

		expect(server.upgrade).toHaveBeenCalledWith(expect.any(Request), {
			data: { canApproveTools: false },
		});
	});
});
