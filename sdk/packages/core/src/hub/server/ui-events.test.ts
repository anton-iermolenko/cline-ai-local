import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HubUINotifyPayload } from "@cline/shared";
import {
	resolveClineDir,
	resolveDocumentsClineDirectoryPath,
	setClineDir,
	setHomeDir,
} from "@cline/shared/storage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import corePackage from "../../../package.json";
import { SqliteSessionStore } from "../../services/storage/sqlite-session-store";
import { SessionSource } from "../../types/common";
import { HubSessionClient } from "../client/session-client";
import { HubUIClient } from "../client/ui-client";
import { createLocalHubScheduleRuntimeHandlers } from "../daemon/runtime-handlers";
import { createInMemoryHubOwnerContext } from "../discovery";
import { startHubWebSocketServer as startHubServer } from "../server";

function waitForEvent<T>(
	subscribe: (resolve: (payload: T) => void) => () => void,
): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timeout = setTimeout(() => {
			unsubscribe();
			reject(new Error("Timed out waiting for hub UI event"));
		}, 5_000);
		const unsubscribe = subscribe((payload) => {
			clearTimeout(timeout);
			unsubscribe();
			resolve(payload);
		});
	});
}

describe("hub UI events", () => {
	const servers: Array<{ close(): Promise<void> }> = [];
	const stores = new Set<SqliteSessionStore>();
	const originalClineDir = resolveClineDir();
	const originalHome = dirname(dirname(resolveDocumentsClineDirectoryPath()));
	const storageKeys = [
		"CLINE_DATA_DIR",
		"CLINE_DB_DATA_DIR",
		"CLINE_SESSION_DATA_DIR",
		"CLINE_TASKS_DB_PATH",
		"CLINE_CRON_DB_PATH",
		"CLINE_CONNECTORS_DB_PATH",
		"CLINE_PROVIDER_SETTINGS_PATH",
		"CLINE_GLOBAL_SETTINGS_PATH",
		"CLINE_MCP_SETTINGS_PATH",
		"CLINE_HUB_DISCOVERY_PATH",
	] as const;
	let root = "";
	let storageEnv: Record<string, string | undefined> = {};
	let restoreStoreProbe = () => {};

	beforeEach(async () => {
		// UI transport tests must not share the runner's default Hub lock/history.
		root = await mkdtemp(join(tmpdir(), "hub-ui-events-"));
		storageEnv = Object.fromEntries(
			storageKeys.map((key) => [key, process.env[key]]),
		);
		for (const key of storageKeys) delete process.env[key];
		process.env.CLINE_DATA_DIR = join(root, "data");
		setHomeDir(root);
		setClineDir(join(root, ".cline"));
		const getRawDb = SqliteSessionStore.prototype.getRawDb;
		const probe = vi
			.spyOn(SqliteSessionStore.prototype, "getRawDb")
			.mockImplementation(function (this: SqliteSessionStore) {
				stores.add(this);
				return getRawDb.call(this);
			});
		restoreStoreProbe = () => probe.mockRestore();
	});

	afterEach(async () => {
		for (const server of servers.splice(0))
			await server.close().catch(() => {});
		for (const store of stores) store.close();
		stores.clear();
		restoreStoreProbe();
		setHomeDir(originalHome);
		setClineDir(originalClineDir);
		for (const key of storageKeys) {
			if (storageEnv[key] === undefined) delete process.env[key];
			else process.env[key] = storageEnv[key];
		}
		await rm(root, {
			recursive: true,
			force: true,
			maxRetries: 5,
			retryDelay: 100,
		});
	});

	it("broadcasts ui.notify event to subscribed clients", async () => {
		// Start a real hub server
		const server = await startHubServer({
			port: 0,
			owner: createInMemoryHubOwnerContext(root),
			runtimeHandlers: createLocalHubScheduleRuntimeHandlers(),
		});
		servers.push(server);

		// Connect two UI clients - one will send, one will receive
		const sender = new HubUIClient({
			address: server.url,
			authToken: server.authToken,
			clientType: "test-sender",
			displayName: "Test Sender",
		});
		const receiver = new HubUIClient({
			address: server.url,
			authToken: server.authToken,
			clientType: "test-receiver",
			displayName: "Test Receiver",
		});

		await sender.connect();
		await receiver.connect();

		const received = waitForEvent<HubUINotifyPayload>((resolve) =>
			receiver.subscribeUI({ onNotify: resolve }),
		);

		// Send a notification via the sender
		await sender.sendNotify({
			title: "Test Notification",
			body: "Hello from hub UI events test",
			severity: "info",
		});

		const payload = await received;
		sender.close();
		receiver.close();

		expect(payload.title).toBe("Test Notification");
		expect(payload.body).toBe("Hello from hub UI events test");
		expect(payload.severity).toBe("info");
	});

	it("broadcasts ui.show_window event to subscribed clients", async () => {
		const server = await startHubServer({
			port: 0,
			owner: createInMemoryHubOwnerContext(root),
			runtimeHandlers: createLocalHubScheduleRuntimeHandlers(),
		});
		servers.push(server);

		const sender = new HubUIClient({
			address: server.url,
			authToken: server.authToken,
			clientType: "test-sender",
		});
		const receiver = new HubUIClient({
			address: server.url,
			authToken: server.authToken,
			clientType: "test-receiver",
		});

		await sender.connect();
		await receiver.connect();

		const received = waitForEvent<unknown>((resolve) =>
			receiver.subscribeUI({ onShowWindow: resolve }),
		);

		await sender.sendShowWindow({ focus: true });

		await expect(received).resolves.toEqual({ focus: true });
		sender.close();
		receiver.close();
	});

	it("receives hub.client.registered events when clients connect", async () => {
		const server = await startHubServer({
			port: 0,
			owner: createInMemoryHubOwnerContext(root),
			runtimeHandlers: createLocalHubScheduleRuntimeHandlers(),
		});
		servers.push(server);

		// First client connects and subscribes to registration events
		const monitor = new HubUIClient({
			address: server.url,
			authToken: server.authToken,
			clientType: "test-monitor",
			displayName: "Test Monitor",
		});
		await monitor.connect();

		const registered = waitForEvent<Record<string, unknown>>((resolve) =>
			monitor.subscribeUI({ onClientRegistered: resolve }),
		);

		// Second client connects — should trigger registration event
		const newClient = new HubSessionClient({
			address: server.url,
			authToken: server.authToken,
			clientType: "test-newcomer",
			displayName: "New Client",
			metadata: { connector: "telegram" },
		});
		await newClient.connect();

		try {
			const metadata = {
				connector: "telegram",
				version: corePackage.version,
				pid: process.pid,
			};
			const payload = await registered;
			expect(typeof payload.clientId).toBe("string");
			expect(payload.metadata).toEqual(metadata);
			expect(
				(await monitor.listClients()).find(
					(client) => client.clientId === payload.clientId,
				)?.metadata,
			).toEqual(metadata);

			// The server unregisters a client from the old socket's close handler,
			// so reconnecting before that lands would race the re-registration.
			const disconnected = waitForEvent<Record<string, unknown>>((resolve) =>
				monitor.subscribeUI({ onClientDisconnected: resolve }),
			);
			newClient.close();
			await disconnected;
			const reRegistered = waitForEvent<Record<string, unknown>>((resolve) =>
				monitor.subscribeUI({ onClientRegistered: resolve }),
			);
			await newClient.connect();
			expect((await reRegistered).metadata).toEqual(metadata);
			expect(
				(await monitor.listClients()).find(
					(client) => client.clientId === payload.clientId,
				)?.metadata,
			).toEqual(metadata);
		} finally {
			monitor.close();
			newClient.close();
		}
	});

	it("lists connected clients and sessions for initial UI hydration", async () => {
		const sessionRecord = {
			sessionId: "session-ui-hydration",
			source: SessionSource.CORE,
			startedAt: new Date(0).toISOString(),
			updatedAt: new Date(0).toISOString(),
			status: "running" as const,
			interactive: true,
			provider: "cline",
			model: "test-model",
			cwd: "/tmp/project",
			workspaceRoot: "/tmp/project",
			enableTools: true,
			enableSpawn: false,
			enableTeams: false,
			isSubagent: false,
		};
		const server = await startHubServer({
			port: 0,
			owner: createInMemoryHubOwnerContext(root),
			runtimeHandlers: createLocalHubScheduleRuntimeHandlers(),
			sessionHost: {
				subscribe: () => () => {},
				startSession: async () => {
					throw new Error("not used in this test");
				},
				runTurn: async () => undefined,
				restoreSession: async () => {
					throw new Error("not used in this test");
				},
				pendingPrompts: {
					steerFirst: async ({ sessionId }: { sessionId: string }) => ({
						sessionId,
						prompts: [],
						updated: false,
					}),
					list: async () => [],
					update: async () => ({
						sessionId: sessionRecord.sessionId,
						prompts: [],
						updated: false,
					}),
					delete: async () => ({
						sessionId: sessionRecord.sessionId,
						prompts: [],
						removed: false,
					}),
				},
				getAccumulatedUsage: async () => undefined,
				abort: async () => {},
				stopSession: async () => {},
				dispose: async () => {},
				getSession: async (sessionId: string) =>
					sessionId === sessionRecord.sessionId ? sessionRecord : undefined,
				listSessions: async () => [sessionRecord],
				deleteSession: async () => false,
				updateSession: async () => ({ updated: false }),
				readSessionMessages: async () => [],
				dispatchHookEvent: async () => {},
			} as never,
		});
		servers.push(server);

		const ui = new HubUIClient({
			address: server.url,
			authToken: server.authToken,
			clientType: "test-ui",
			displayName: "Test UI",
		});
		const worker = new HubUIClient({
			address: server.url,
			authToken: server.authToken,
			clientType: "test-worker",
			displayName: "Worker",
		});

		await ui.connect();
		await worker.connect();

		const clients = await ui.listClients();
		const sessions = await ui.listSessions();

		worker.close();
		ui.close();

		expect(clients.some((client) => client.clientType === "test-worker")).toBe(
			true,
		);
		expect(
			sessions.some((session) => session.workspaceRoot === "/tmp/project"),
		).toBe(true);
	});
});
