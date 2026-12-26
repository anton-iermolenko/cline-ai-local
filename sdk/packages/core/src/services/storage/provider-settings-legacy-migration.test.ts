import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import * as LlmsModels from "@cline/llms";
import { afterEach, describe, expect, it } from "vitest";
import {
	type LegacyClineUserInfo,
	migrateLegacyProviderSettings,
	resolveLegacyClineAuth,
} from "./provider-settings-legacy-migration";
import { ProviderSettingsManager } from "./provider-settings-manager";

describe("migrateLegacyProviderSettings", () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		for (const dir of tempDirs.splice(0)) {
			rmSync(dir, { recursive: true, force: true });
		}
	});

;

;

;

;

;

;

;

;

;

;

;

	it("falls back to the default Cline model for suffixed variant ids like :1m", () => {
		const tempDir = mkdtempSync(
			path.join(os.tmpdir(), "core-legacy-provider-"),
		);
		tempDirs.push(tempDir);
		const providersPath = path.join(tempDir, "provider-settings.json");
		const manager = new ProviderSettingsManager({ filePath: providersPath });

		writeFileSync(
			path.join(tempDir, "globalState.json"),
			JSON.stringify(
				{
					mode: "act",
					actModeApiProvider: "cline",
					actModeClineModelId: "anthropic/claude-sonnet-4.5:1m",
				},
				null,
				2,
			),
		);
		writeFileSync(
			path.join(tempDir, "secrets.json"),
			JSON.stringify({ clineApiKey: "legacy-cline-key" }, null, 2),
		);

		migrateLegacyProviderSettings({
			providerSettingsManager: manager,
			dataDir: tempDir,
		});

		expect(manager.getProviderSettings("cline")?.model).toBe(
			LlmsModels.getProviderCollectionSync("cline")?.provider.defaultModelId,
		);
	});

;

	it("migrates legacy OpenAI-compatible config into the openai-compatible provider", () => {
		const tempDir = mkdtempSync(
			path.join(os.tmpdir(), "core-legacy-provider-"),
		);
		tempDirs.push(tempDir);
		const providersPath = path.join(tempDir, "settings", "providers.json");
		const manager = new ProviderSettingsManager({ filePath: providersPath });

		writeFileSync(
			path.join(tempDir, "globalState.json"),
			JSON.stringify(
				{
					mode: "act",
					actModeApiProvider: "openai",
					actModeOpenAiModelId: "gpt-oss-120b",
					openAiBaseUrl: "https://gateway.example.invalid/v1",
					openAiHeaders: {
						"X-Test": "legacy-header",
					},
					requestTimeoutMs: 45000,
				},
				null,
				2,
			),
		);
		writeFileSync(
			path.join(tempDir, "secrets.json"),
			JSON.stringify({ openAiApiKey: "legacy-openai-compatible-key" }, null, 2),
		);

		const result = migrateLegacyProviderSettings({
			providerSettingsManager: manager,
			dataDir: tempDir,
		});

		expect(result).toMatchObject({
			migrated: true,
			providerCount: 1,
			lastUsedProvider: "openai-compatible",
		});
		expect(manager.getProviderSettings("openai-compatible")).toEqual({
			provider: "openai-compatible",
			model: "gpt-oss-120b",
			apiKey: "legacy-openai-compatible-key",
			baseUrl: "https://gateway.example.invalid/v1",
			headers: {
				"X-Test": "legacy-header",
			},
			timeout: 45000,
		});

		const modelsPath = path.join(tempDir, "settings", "models.json");
		expect(JSON.parse(readFileSync(modelsPath, "utf8"))).toEqual({
			version: 1,
			providers: {
				"openai-compatible": {
					provider: {
						name: "OpenAI Compatible",
						baseUrl: "https://gateway.example.invalid/v1",
						defaultModelId: "gpt-oss-120b",
					},
					models: {
						"gpt-oss-120b": {
							id: "gpt-oss-120b",
							name: "gpt-oss-120b",
							contextWindow: 128000,
							maxInputTokens: 128000,
							capabilities: ["streaming", "tools", "images"],
						},
					},
				},
			},
		});
	});

	it("carries legacy OpenAI-compatible model-info overrides into the seeded models.json entry", () => {
		const tempDir = mkdtempSync(
			path.join(os.tmpdir(), "core-legacy-provider-"),
		);
		tempDirs.push(tempDir);
		const providersPath = path.join(tempDir, "settings", "providers.json");
		const manager = new ProviderSettingsManager({ filePath: providersPath });

		writeFileSync(
			path.join(tempDir, "globalState.json"),
			JSON.stringify(
				{
					mode: "act",
					actModeApiProvider: "openai",
					actModeOpenAiModelId: "deepseek/deepseek-r1-distill-llama-70b",
					openAiBaseUrl: "https://gateway.example.invalid/v1",
					actModeOpenAiModelInfo: {
						maxTokens: 1234,
						contextWindow: 77000,
						supportsImages: false,
						supportsPromptCache: false,
						inputPrice: 12.5,
						outputPrice: 25.5,
						temperature: 0.55,
						isR1FormatRequired: true,
					},
				},
				null,
				2,
			),
		);
		writeFileSync(
			path.join(tempDir, "secrets.json"),
			JSON.stringify({ openAiApiKey: "legacy-openai-compatible-key" }, null, 2),
		);

		const result = migrateLegacyProviderSettings({
			providerSettingsManager: manager,
			dataDir: tempDir,
		});

		expect(result).toMatchObject({ migrated: true });
		const modelsPath = path.join(tempDir, "settings", "models.json");
		expect(
			JSON.parse(readFileSync(modelsPath, "utf8")).providers[
				"openai-compatible"
			].models["deepseek/deepseek-r1-distill-llama-70b"],
		).toEqual({
			id: "deepseek/deepseek-r1-distill-llama-70b",
			name: "deepseek/deepseek-r1-distill-llama-70b",
			contextWindow: 77000,
			maxInputTokens: 77000,
			capabilities: ["streaming", "tools"],
			maxTokens: 1234,
			inputPrice: 12.5,
			outputPrice: 25.5,
			temperature: 0.55,
		});
	});

	it("ignores legacy model-info sentinel values (maxTokens -1, temperature 0, prices 0)", () => {
		const tempDir = mkdtempSync(
			path.join(os.tmpdir(), "core-legacy-provider-"),
		);
		tempDirs.push(tempDir);
		const providersPath = path.join(tempDir, "settings", "providers.json");
		const manager = new ProviderSettingsManager({ filePath: providersPath });

		writeFileSync(
			path.join(tempDir, "globalState.json"),
			JSON.stringify(
				{
					mode: "act",
					actModeApiProvider: "openai",
					actModeOpenAiModelId: "gpt-oss-120b",
					openAiBaseUrl: "https://gateway.example.invalid/v1",
					// Legacy sane defaults: all of these mean "unset".
					actModeOpenAiModelInfo: {
						maxTokens: -1,
						contextWindow: 128000,
						supportsImages: true,
						supportsPromptCache: false,
						inputPrice: 0,
						outputPrice: 0,
						temperature: 0,
						isR1FormatRequired: false,
					},
				},
				null,
				2,
			),
		);
		writeFileSync(
			path.join(tempDir, "secrets.json"),
			JSON.stringify({ openAiApiKey: "legacy-openai-compatible-key" }, null, 2),
		);

		const result = migrateLegacyProviderSettings({
			providerSettingsManager: manager,
			dataDir: tempDir,
		});

		expect(result).toMatchObject({ migrated: true });
		const modelsPath = path.join(tempDir, "settings", "models.json");
		expect(
			JSON.parse(readFileSync(modelsPath, "utf8")).providers[
				"openai-compatible"
			].models["gpt-oss-120b"],
		).toEqual({
			id: "gpt-oss-120b",
			name: "gpt-oss-120b",
			contextWindow: 128000,
			maxInputTokens: 128000,
			capabilities: ["streaming", "tools", "images"],
		});
	});

	it("keeps official OpenAI endpoints under the built-in openai-compatible provider", () => {
		const tempDir = mkdtempSync(
			path.join(os.tmpdir(), "core-legacy-provider-"),
		);
		tempDirs.push(tempDir);
		const providersPath = path.join(tempDir, "settings", "providers.json");
		const manager = new ProviderSettingsManager({ filePath: providersPath });

		writeFileSync(
			path.join(tempDir, "globalState.json"),
			JSON.stringify(
				{
					mode: "act",
					actModeApiProvider: "openai",
					actModeOpenAiModelId: "gpt-5",
					openAiBaseUrl: "https://api.openai.com/v1",
				},
				null,
				2,
			),
		);
		writeFileSync(
			path.join(tempDir, "secrets.json"),
			JSON.stringify({ openAiApiKey: "legacy-openai-key" }, null, 2),
		);

		const result = migrateLegacyProviderSettings({
			providerSettingsManager: manager,
			dataDir: tempDir,
		});

		expect(result).toMatchObject({
			migrated: true,
			providerCount: 1,
			lastUsedProvider: "openai-compatible",
		});
		expect(manager.getProviderSettings("openai-compatible")).toEqual({
			provider: "openai-compatible",
			model: "gpt-5",
			apiKey: "legacy-openai-key",
			baseUrl: "https://api.openai.com/v1",
		});
		expect(manager.getProviderSettings("openai")).toBeUndefined();
	});

;

;

;

;

	it("preserves stored modes when the migration rewrites the file", () => {
		const tempDir = mkdtempSync(
			path.join(os.tmpdir(), "core-legacy-provider-"),
		);
		tempDirs.push(tempDir);
		const providersPath = path.join(tempDir, "provider-settings.json");
		const manager = new ProviderSettingsManager({ filePath: providersPath });
		const stored = manager.read();
		manager.write({
			...stored,
			modes: { voiceInput: { providerId: "openai", modelId: "whisper-1" } },
		});
		writeFileSync(
			path.join(tempDir, "globalState.json"),
			JSON.stringify({ mode: "act", actModeApiProvider: "openai" }, null, 2),
		);
		writeFileSync(
			path.join(tempDir, "secrets.json"),
			JSON.stringify({ openAiApiKey: "legacy-key" }),
		);

		expect(
			migrateLegacyProviderSettings({
				providerSettingsManager: manager,
				dataDir: tempDir,
			}).migrated,
		).toBe(true);
		expect(manager.read().modes.voiceInput).toEqual({
			providerId: "openai",
			modelId: "whisper-1",
		});
	});

	it("does not backfill a Bedrock entry the user has edited or that chose another auth mode", () => {
		const tempDir = mkdtempSync(
			path.join(os.tmpdir(), "core-legacy-provider-"),
		);
		tempDirs.push(tempDir);
		const providersPath = path.join(tempDir, "provider-settings.json");
		const manager = new ProviderSettingsManager({ filePath: providersPath });
		// Manually saved entry: the user's choice stands, even without a profile.
		manager.saveProviderSettings(
			{
				provider: "bedrock",
				model: "anthropic.claude-sonnet-4-6",
				aws: { region: "us-east-1" },
			},
			{ tokenSource: "manual" },
		);
		writeFileSync(
			path.join(tempDir, "globalState.json"),
			JSON.stringify(
				{
					mode: "act",
					actModeApiProvider: "bedrock",
					awsRegion: "us-east-1",
					awsProfile: "work",
				},
				null,
				2,
			),
		);
		writeFileSync(path.join(tempDir, "secrets.json"), JSON.stringify({}));

		const manualResult = migrateLegacyProviderSettings({
			providerSettingsManager: manager,
			dataDir: tempDir,
		});
		expect(manualResult.migrated).toBe(false);
		expect(manager.getProviderSettings("bedrock")?.aws).toEqual({
			region: "us-east-1",
		});

		// Migrated entry with an explicit IAM choice: also left alone.
		manager.saveProviderSettings(
			{
				provider: "bedrock",
				model: "anthropic.claude-sonnet-4-6",
				aws: {
					region: "us-east-1",
					authentication: "iam",
					accessKey: "a",
					secretKey: "s",
				},
			},
			{ tokenSource: "migration" },
		);
		const iamResult = migrateLegacyProviderSettings({
			providerSettingsManager: manager,
			dataDir: tempDir,
		});
		expect(iamResult.migrated).toBe(false);
		expect(manager.getProviderSettings("bedrock")?.aws).toMatchObject({
			authentication: "iam",
			accessKey: "a",
		});
		expect(
			manager.getProviderSettings("bedrock")?.aws?.profile,
		).toBeUndefined();
	});

;

;

;

;

;

	it("does not fabricate a SAP AI Core provider from the default orchestration flag alone", () => {
		const tempDir = mkdtempSync(
			path.join(os.tmpdir(), "core-legacy-provider-"),
		);
		tempDirs.push(tempDir);
		const providersPath = path.join(tempDir, "provider-settings.json");
		const manager = new ProviderSettingsManager({ filePath: providersPath });
		writeFileSync(
			path.join(tempDir, "globalState.json"),
			JSON.stringify({
				mode: "act",
				actModeApiProvider: "openai",
				openAiBaseUrl: "http://127.0.0.1:8080/v1",
				actModeOpenAiModelId: "qwen3-coder",
				// The extension writes this flag as a default for every user.
				sapAiCoreUseOrchestrationMode: true,
			}),
		);
		writeFileSync(path.join(tempDir, "secrets.json"), JSON.stringify({}));

		migrateLegacyProviderSettings({
			providerSettingsManager: manager,
			dataDir: tempDir,
		});

		expect(Object.keys(manager.read().providers)).toEqual([
			"openai-compatible",
		]);
	});
});

// =============================================================================
// resolveLegacyClineAuth – pure in-memory tests
// =============================================================================

/** Builds a realistic LegacyClineUserInfo JSON string. */
function makeClineAccountJson(
	overrides: Partial<LegacyClineUserInfo> & {
		userId?: string;
		provider?: string;
		startedAt?: number;
	} = {},
): string {
	return JSON.stringify({
		idToken: overrides.idToken ?? "id-token-abc",
		expiresAt: overrides.expiresAt ?? 1750000000000,
		refreshToken: overrides.refreshToken ?? "refresh-token-xyz",
		userInfo: overrides.userInfo ?? {
			id: overrides.userId ?? "user-42",
			email: "test@example.com",
			displayName: "Test User",
			termsAcceptedAt: "2025-01-01T00:00:00Z",
			clineBenchConsent: false,
			createdAt: "2025-01-01T00:00:00Z",
			updatedAt: "2025-01-01T00:00:00Z",
		},
		provider: overrides.provider ?? "google",
		startedAt: overrides.startedAt ?? Date.now(),
	});
}

describe("resolveLegacyClineAuth", () => {
	it("extracts all auth fields from a complete legacy account JSON", () => {
		const result = resolveLegacyClineAuth(
			makeClineAccountJson({
				idToken: "my-id-token",
				expiresAt: 1750000000000,
				refreshToken: "my-refresh",
				userId: "user-123",
			}),
		);

		expect(result).toEqual({
			accessToken: "my-id-token",
			refreshToken: "my-refresh",
			expiresAt: 1750000000000,
			accountId: "user-123",
		});
	});

	it("maps idToken to accessToken", () => {
		const result = resolveLegacyClineAuth(
			makeClineAccountJson({ idToken: "tok-abc" }),
		);
		expect(result?.accessToken).toBe("tok-abc");
	});

	it("preserves millisecond expiresAt values", () => {
		const result = resolveLegacyClineAuth(
			makeClineAccountJson({ expiresAt: 9999999999999 }),
		);
		expect(result?.expiresAt).toBe(9999999999999);
		expect(typeof result?.expiresAt).toBe("number");
	});

	it("normalizes classic second-based expiresAt values to milliseconds", () => {
		const result = resolveLegacyClineAuth(
			makeClineAccountJson({ expiresAt: 1_750_000_000 }),
		);
		expect(result?.expiresAt).toBe(1_750_000_000_000);
	});

	it("maps userInfo.id to accountId", () => {
		const result = resolveLegacyClineAuth(
			makeClineAccountJson({ userId: "uid-xyz" }),
		);
		expect(result?.accountId).toBe("uid-xyz");
	});

	it("returns undefined accountId when userInfo is missing entirely", () => {
		const raw = JSON.stringify({
			idToken: "tok",
			expiresAt: 1000,
			refreshToken: "ref",
			provider: "google",
			startedAt: 1,
		});

		const result = resolveLegacyClineAuth(raw);
		expect(result).toBeDefined();
		expect(result?.accessToken).toBe("tok");
		expect(result?.accountId).toBeUndefined();
	});

	it("returns undefined accountId when userInfo.id is missing", () => {
		const raw = JSON.stringify({
			idToken: "tok",
			expiresAt: 1000,
			refreshToken: "ref",
			userInfo: {
				email: "x@y.com",
				displayName: "X",
				termsAcceptedAt: "2025-01-01T00:00:00Z",
				clineBenchConsent: false,
				createdAt: "2025-01-01T00:00:00Z",
				updatedAt: "2025-01-01T00:00:00Z",
			},
			provider: "google",
			startedAt: 1,
		});

		const result = resolveLegacyClineAuth(raw);
		expect(result).toBeDefined();
		expect(result?.accountId).toBeUndefined();
	});

	it("returns undefined for invalid json", () => {
		expect(resolveLegacyClineAuth(undefined)).toBeUndefined();
		expect(resolveLegacyClineAuth("")).toBeUndefined();
		expect(resolveLegacyClineAuth("   \n\t  ")).toBeUndefined();
		expect(resolveLegacyClineAuth("not-json{{{")).toBeUndefined();
		expect(resolveLegacyClineAuth("null")).toBeUndefined();
	});

	it("returns undefined fields when idToken/refreshToken are missing from JSON", () => {
		const raw = JSON.stringify({
			userInfo: { id: "uid" },
			provider: "google",
			startedAt: 1,
		});

		const result = resolveLegacyClineAuth(raw);
		expect(result).toBeDefined();
		expect(result?.accessToken).toBeUndefined();
		expect(result?.refreshToken).toBeUndefined();
		expect(result?.expiresAt).toBeUndefined();
		expect(result?.accountId).toBe("uid");
	});
});
