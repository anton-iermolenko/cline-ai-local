import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import WelcomeView from "./WelcomeView"

const mocks = vi.hoisted(() => ({
	state: { localOnlyProviders: undefined as boolean | undefined, mode: "act", apiConfiguration: {} },
	login: vi.fn().mockResolvedValue({}),
	complete: vi.fn().mockResolvedValue({}),
}))

vi.mock("@/context/ExtensionStateContext", () => ({ useExtensionState: () => mocks.state }))
vi.mock("@/services/grpc-client", () => ({
	AccountServiceClient: { accountLoginClicked: mocks.login },
	StateServiceClient: { setWelcomeViewCompleted: mocks.complete },
}))
vi.mock("@/utils/validate", () => ({ validateApiConfiguration: () => undefined }))
vi.mock("@/components/settings/ApiOptions", () => ({
	default: ({ showModelOptions }: { showModelOptions: boolean }) => (
		<div>Provider settings {showModelOptions && "with models"}</div>
	),
}))
vi.mock("@vscode/webview-ui-toolkit/react", () => ({
	VSCodeButton: ({ children, onClick, disabled }: any) => (
		<button disabled={disabled} onClick={onClick}>
			{children}
		</button>
	),
	VSCodeLink: ({ children }: any) => <span>{children}</span>,
}))

describe("Local only onboarding", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		mocks.state.localOnlyProviders = undefined
	})
	it.each([true, undefined])("shows local setup and completes without login when the flag is %s", (flag) => {
		mocks.state.localOnlyProviders = flag
		render(<WelcomeView />)
		expect(screen.getByText("Provider settings with models")).toBeInTheDocument()
		expect(screen.queryByText("Get Started for Free")).not.toBeInTheDocument()
		fireEvent.click(screen.getByText("Let's go!"))
		expect(mocks.complete).toHaveBeenCalledWith(expect.objectContaining({ value: true }))
		expect(mocks.login).not.toHaveBeenCalled()
	})
	it("restores cloud signup when Local only is off", () => {
		mocks.state.localOnlyProviders = false
		render(<WelcomeView />)
		fireEvent.click(screen.getByText("Get Started for Free"))
		expect(mocks.login).toHaveBeenCalledOnce()
	})
})
