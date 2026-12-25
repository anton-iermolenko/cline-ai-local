import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	disposeLogger: vi.fn(),
	setSdkLogger: vi.fn(),
}));

const logger = { debug: vi.fn(), log: vi.fn(), error: vi.fn() };

vi.mock("@cline/core", async () => {
	const actual =
		await vi.importActual<typeof import("@cline/core")>("@cline/core");
	return { ...actual, setSdkLogger: mocks.setSdkLogger };
});

vi.mock("./logging", () => ({
	createDesktopLoggerAdapter: () => ({
		core: logger,
		dispose: mocks.disposeLogger,
	}),
}));

describe("desktop observability", () => {
	beforeEach(() => vi.clearAllMocks());

	it("configures the SDK logger and local lifecycle", async () => {
		const { createDesktopObservability } = await import("./observability");
		const observability = createDesktopObservability();

		expect(mocks.setSdkLogger).toHaveBeenCalledWith(logger);
		expect(observability.userContext).toEqual({ distinctId: "local", accountId: null });

		await observability.dispose();
		await observability.dispose();

		expect(mocks.setSdkLogger).toHaveBeenLastCalledWith(undefined);
		expect(mocks.disposeLogger).toHaveBeenCalledTimes(1);
	});
});
