import { beforeEach, expect, it, vi } from "vitest";

const localOnly = vi.hoisted(() => ({ enabled: false }));
vi.mock("../global-settings", () => ({
	isLocalOnlyProvidersEnabledGlobally: () => localOnly.enabled,
}));
const posthogConstructor = vi.hoisted(() => vi.fn());
vi.mock("posthog-node", () => ({
	PostHog: class {
		constructor(...args: unknown[]) {
			posthogConstructor(...args);
		}
	},
}));

import {
	buildClinePostHogClient,
	PostHogFeatureFlagsProvider,
} from "./posthog";

beforeEach(() => {
	localOnly.enabled = false;
	vi.clearAllMocks();
});
it("filters queued PostHog reporting when Local Only becomes enabled", () => {
	buildClinePostHogClient("fixture-key");
	const filter = posthogConstructor.mock.calls[0][1].before_send[0];
	const event = { event: "feature-used" };
	expect(filter(event)).toBe(event);
	localOnly.enabled = true;
	expect(filter(event)).toBeNull();
});
it("does not evaluate account feature flags while Local Only is enabled", async () => {
	const getAllFlagsAndPayloads = vi.fn();
	const provider = new PostHogFeatureFlagsProvider({
		config: {},
		client: { getAllFlagsAndPayloads } as never,
	});
	localOnly.enabled = true;
	expect(
		await provider.getAllFlagsAndPayloads({
			context: { distinctId: "fixture" },
		}),
	).toBeUndefined();
	expect(getAllFlagsAndPayloads).not.toHaveBeenCalled();
});
