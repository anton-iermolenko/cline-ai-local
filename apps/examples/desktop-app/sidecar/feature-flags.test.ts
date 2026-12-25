import { describe, expect, it } from "vitest";
import {
	buildFeatureFlagsSnapshot,
	disposeDesktopFeatureFlagsService,
	getDesktopFeatureFlagsService,
	isCloudAgentsEnabled,
	refreshDesktopFeatureFlags,
} from "./feature-flags";

describe("desktop feature flags", () => {
	it("exposes a static local snapshot without remote polling", async () => {
		const service = getDesktopFeatureFlagsService();
		expect(service.getBooleanFlagEnabled("ext-demo-flag")).toBe(false);
		expect(buildFeatureFlagsSnapshot(service)).toEqual({ flags: {} });
		expect(await refreshDesktopFeatureFlags()).toEqual({ flags: {} });
		expect(isCloudAgentsEnabled()).toBe(false);
		await expect(disposeDesktopFeatureFlagsService()).resolves.toBeUndefined();
	});
});
