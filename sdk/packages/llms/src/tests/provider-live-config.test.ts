import { afterEach, describe, expect, it, vi } from "vitest";
import { toLiveProviderConfig } from "./provider-live-config";

describe("toLiveProviderConfig", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("resolves api keys, base URLs, and headers from environment variables", () => {
		vi.stubEnv("LIVE_PROVIDER_API_KEY", "local-token");
		vi.stubEnv("LIVE_PROVIDER_BASE_URL", "http://127.0.0.1:8000/v1");
		vi.stubEnv("LIVE_PROVIDER_ACCOUNT_ID", "acct-123");

		expect(
			toLiveProviderConfig({
				provider: "openai-compatible",
				model: "local-model",
				apiKeyEnv: "LIVE_PROVIDER_API_KEY",
				baseUrlEnv: "LIVE_PROVIDER_BASE_URL",
				headers: {
					originator: "klynt-live-test",
				},
				headersEnv: {
					"X-Test-Account": "LIVE_PROVIDER_ACCOUNT_ID",
				},
				reasoning: {
					effort: "high",
				},
			}),
		).toMatchObject({
			providerId: "openai-compatible",
			modelId: "local-model",
			apiKey: "local-token",
			baseUrl: "http://127.0.0.1:8000/v1",
			headers: {
				originator: "klynt-live-test",
				"X-Test-Account": "acct-123",
			},
			reasoningEffort: "high",
		});
	});

	it("throws a clear error when an env-backed secret is missing", () => {
		expect(() =>
			toLiveProviderConfig({
				provider: "openai-compatible",
				apiKeyEnv: "MISSING_LIVE_PROVIDER_API_KEY",
			}),
		).toThrow(
			"apiKeyEnv references unset or empty environment variable MISSING_LIVE_PROVIDER_API_KEY",
		);
	});
});
