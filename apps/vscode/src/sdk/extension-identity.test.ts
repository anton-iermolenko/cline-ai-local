import { beforeEach, describe, expect, it, vi } from "vitest"

const fixture = vi.hoisted(() => ({
	manifest: {
		name: "klynt",
		publisher: "aiermolenko",
		version: "2026.12.3",
		contributes: { icons: { "klynt-icon": {} } },
	},
	env: { uriScheme: "vscode", uiKind: 1 },
	executeCommand: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("../../package.json", () => fixture.manifest)
vi.mock("@/hosts/host-provider", () => ({ HostProvider: {} }))
vi.mock("vscode", () => ({
	env: fixture.env,
	UIKind: { Web: 2 },
	commands: { executeCommand: fixture.executeCommand },
}))
vi.mock("@shared/proto/cline/common", () => ({ Empty: { create: () => ({}) } }))
vi.mock("@/services/telemetry", () => ({ telemetryService: { captureButtonClick: vi.fn() } }))
vi.mock("@/shared/services/Logger", () => ({ Logger: { error: vi.fn() } }))

describe("fork extension identity", () => {
	beforeEach(() => {
		vi.resetModules()
		vi.clearAllMocks()
		Object.assign(fixture.manifest, { name: "klynt", publisher: "aiermolenko" })
		Object.assign(fixture.env, { uriScheme: "vscode", uiKind: 1 })
	})

	it("registers fork commands and views independently of upstream Cline", async () => {
		const { ExtensionRegistryInfo: registry } = await import("../registry")
		expect(registry.id).toBe("aiermolenko.klynt")
		expect(registry.commandPrefix).toBe("klynt")
		expect(registry.iconId).toBe("klynt-icon")
		expect(Object.values(registry.commands).every((id) => id.startsWith("klynt."))).toBe(true)
		expect(registry.views.Sidebar).toBe("klynt.SidebarProvider")
	})

	it.each(["vscode", "vscode-insiders"])("routes %s callbacks to the fork", async (scheme) => {
		fixture.env.uriScheme = scheme
		const { getIdeRedirectUri } = await import("../hosts/vscode/hostbridge/env/getIdeRedirectUri")
		expect(await getIdeRedirectUri({})).toEqual({ value: `${scheme}://aiermolenko.klynt` })
	})

	it("keeps browser-hosted authentication on its HTTP callback", async () => {
		fixture.env.uiKind = 2
		const { getIdeRedirectUri } = await import("../hosts/vscode/hostbridge/env/getIdeRedirectUri")
		expect(await getIdeRedirectUri({})).toEqual({ value: "" })
	})

	it("opens the fork walkthrough rather than upstream Cline", async () => {
		const { openWalkthrough } = await import("../core/controller/ui/openWalkthrough")
		await openWalkthrough({} as never, {})
		expect(fixture.executeCommand).toHaveBeenCalledWith(
			"workbench.action.openWalkthrough",
			"aiermolenko.klynt#ClineWalkthrough",
		)
	})

	it("keeps unstamped upstream development commands and callbacks consistent", async () => {
		Object.assign(fixture.manifest, { name: "claude-dev", publisher: "saoudrizwan" })
		const { ExtensionRegistryInfo: registry } = await import("../registry")
		const { getIdeRedirectUri } = await import("../hosts/vscode/hostbridge/env/getIdeRedirectUri")
		expect(registry.commands.SettingsButton).toBe("cline.settingsButtonClicked")
		expect(await getIdeRedirectUri({})).toEqual({ value: "vscode://saoudrizwan.claude-dev" })
	})
})
