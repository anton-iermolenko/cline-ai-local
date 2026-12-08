import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	listLocalProviders: vi.fn(async () => ({
		providers: [] as { id: string }[],
		settingsPath: "",
	})),
	localOnly: true,
}));

vi.mock("@cline/core", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@cline/core")>();
	return {
		...actual,
		listLocalProviders: mocks.listLocalProviders,
		isLocalOnlyProvidersEnabledGlobally: () => mocks.localOnly,
	};
});

describe("listLocalProviders", () => {
	it("enables ClinePass when listing the SDK provider list", async () => {
		const { listLocalProviders } = await import("./provider-catalog");
		const manager = {} as never;

		await listLocalProviders(manager);

		expect(mocks.listLocalProviders).toHaveBeenCalledWith(manager, {
			isClinePassEnabled: true,
		});
	});
});

it("filters interactive pickers by default and restores the full list when disabled", async () => {
	const { listLocalProviders, listSelectableProviders } = await import(
		"./provider-catalog"
	);
	const providers = [
		"qengine",
		"vllm",
		"llamacpp",
		"ollama",
		"lmstudio",
		"litellm",
		"openai-compatible",
		"anthropic",
		"openrouter",
	].map((id) => ({ id }));
	mocks.listLocalProviders.mockResolvedValue({
		providers,
		settingsPath: "fixture",
	});
	mocks.localOnly = true;
	expect(
		(await listSelectableProviders({} as never)).providers.map((p) => p.id),
	).toEqual(providers.slice(0, 7).map((p) => p.id));
	expect((await listLocalProviders({} as never)).providers).toEqual(providers);
	mocks.localOnly = false;
	expect((await listSelectableProviders({} as never)).providers).toEqual(
		providers,
	);
});
