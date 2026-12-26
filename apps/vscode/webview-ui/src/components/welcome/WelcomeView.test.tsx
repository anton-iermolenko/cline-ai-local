import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import WelcomeView from "./WelcomeView"

const mocks = vi.hoisted(() => ({
	state: { mode: "act", apiConfiguration: {} },
	complete: vi.fn().mockResolvedValue({}),
	validateError: undefined as string | undefined,
}))

vi.mock("@/context/ExtensionStateContext", () => ({ useExtensionState: () => mocks.state }))
vi.mock("@/services/grpc-client", () => ({
	StateServiceClient: { setWelcomeViewCompleted: mocks.complete },
}))
vi.mock("@/utils/validate", () => ({ validateApiConfiguration: () => mocks.validateError }))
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
}))

describe("Klynt onboarding", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		mocks.validateError = undefined
	})

	it("shows Klynt provider-first copy without any Cline account or sign-in step", () => {
		render(<WelcomeView />)
		expect(screen.getByText("Welcome to Klynt")).toBeInTheDocument()
		expect(screen.getByText(/no account or sign-in needed/)).toBeInTheDocument()
		expect(screen.getByText("Provider settings with models")).toBeInTheDocument()
		expect(screen.queryByText(/Cline account|Sign in to Cline|Cline Pass|Cline Credits/i)).not.toBeInTheDocument()
	})

	it("completes onboarding through the local provider setup", () => {
		render(<WelcomeView />)
		fireEvent.click(screen.getByText("Finish setup"))
		expect(mocks.complete).toHaveBeenCalledWith(expect.objectContaining({ value: true }))
	})

	it("disables finishing when configuration validation reports an error", () => {
		mocks.validateError = "Base URL is required"
		render(<WelcomeView />)
		expect(screen.getByText("Finish setup")).toBeDisabled()
	})
})
