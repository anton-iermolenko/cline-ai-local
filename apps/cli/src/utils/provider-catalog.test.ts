import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	listLocalProviders: vi.fn(async () => ({
		providers: [] as { id: string }[],
		settingsPath: "",
	})),
	localOnly: true,
}));

vi.mock("@cline/core", () => {

	return {

		listLocalProviders: mocks.listLocalProviders,
		isLocalOnlyProvidersEnabledGlobally: () => mocks.localOnly,
	};
});

describe("listLocalProviders", () => {
	it("lists the SDK provider list without extra filtering", async () => {
		const { listLocalProviders } = await import("./provider-catalog");
		const manager = {} as never;

		await listLocalProviders(manager);

		expect(mocks.listLocalProviders).toHaveBeenCalledWith(manager);
	});
});

it("exposes exactly the local-first provider set for interactive pickers", async () => {
	const { listSelectableProviders } = await import("./provider-catalog");
	const providers = [
		"ninfer-all",
		"qengine",
		"seppia",
		"omlx",
		"vllm",
		"llamacpp",
		"ollama",
		"lmstudio",
		"litellm",
		"openai-compatible",
		"anthropic-compatible",
	].map((id) => ({ id }));
	mocks.listLocalProviders.mockResolvedValue({
		providers,
		settingsPath: "fixture",
	});
	expect(
		(await listSelectableProviders({} as never)).providers.map((p) => p.id),
	).toEqual(providers.map((p) => p.id));
});
