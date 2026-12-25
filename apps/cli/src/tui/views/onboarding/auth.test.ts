import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
	loginLocalProvider: vi.fn(),
	startClineDeviceAuth: vi.fn(),
	completeClineDeviceAuth: vi.fn(),
	saveLocalProviderOAuthCredentials: vi.fn(),
	openMock: vi.fn(() => Promise.resolve()),
}));

vi.mock("@cline/core", () => ({
	loginLocalProvider: hoisted.loginLocalProvider,
	startClineDeviceAuth: hoisted.startClineDeviceAuth,
	completeClineDeviceAuth: hoisted.completeClineDeviceAuth,
	saveLocalProviderOAuthCredentials: hoisted.saveLocalProviderOAuthCredentials,
	ProviderSettingsManager: class {},
}));

vi.mock("@cline/shared", () => ({
	getClineEnvironmentConfig: () => ({ apiBaseUrl: "https://api.example" }),
}));

vi.mock("../../../utils/open", () => ({ default: hoisted.openMock }));

import { runDeviceCodeAuthFlow } from "./auth";

function makeManager() {
	return {
		getProviderSettings: vi.fn(() => undefined),
	} as unknown as Parameters<
		typeof runDeviceCodeAuthFlow
	>[0]["providerSettingsManager"];
}

describe("onboarding device auth flow", () => {
	beforeEach(() => {
		hoisted.startClineDeviceAuth.mockReset();
		hoisted.completeClineDeviceAuth.mockReset();
		hoisted.openMock.mockReset();
		hoisted.openMock.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it("falls back to displaying the device auth URL when browser open fails", async () => {
		hoisted.openMock.mockRejectedValueOnce(new Error("no browser"));
		hoisted.startClineDeviceAuth.mockResolvedValueOnce({
			deviceCode: "dc",
			userCode: "uc",
			verificationUri: "https://verify",
			verificationUriComplete: "https://verify?user_code=uc",
			expiresInSeconds: 600,
			pollIntervalSeconds: 5,
		});
		hoisted.completeClineDeviceAuth.mockResolvedValueOnce({
			access: "a",
			refresh: "r",
			expires: 0,
		});
		const setStatus = vi.fn();

		runDeviceCodeAuthFlow({
			providerId: "cline",
			providerSettingsManager: makeManager(),
			isAborted: () => false,
			setUserCode: vi.fn(),
			setVerifyUrl: vi.fn(),
			setStatus,
			setError: vi.fn(),
			onComplete: vi.fn(),
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();

		expect(hoisted.openMock).toHaveBeenCalledWith(
			"https://verify?user_code=uc",
			{ wait: false },
		);
		expect(setStatus).toHaveBeenCalledWith(
			"Could not open browser. Visit the URL below.",
		);
	});
});
