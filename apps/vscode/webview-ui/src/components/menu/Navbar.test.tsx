import { fireEvent, render, screen } from "@testing-library/react"
import type { ButtonHTMLAttributes, PropsWithChildren } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { Navbar } from "./Navbar"

const navigateToChat = vi.fn()
const localOnly = vi.hoisted(() => ({ enabled: undefined as boolean | undefined }))
vi.mock("../../context/ExtensionStateContext", () => ({
	useExtensionState: () => ({
		localOnlyProviders: localOnly.enabled,
		navigateToAccount: vi.fn(),
		navigateToChat,
		navigateToHistory: vi.fn(),
		navigateToMarketplace: vi.fn(),
		navigateToSettings: vi.fn(),
	}),
}))

vi.mock("@/components/ui/button", () => ({
	Button: ({ children, ...props }: PropsWithChildren<ButtonHTMLAttributes<HTMLButtonElement>>) => (
		<button {...props}>{children}</button>
	),
}))

vi.mock("@/components/ui/tooltip", () => ({
	Tooltip: ({ children }: PropsWithChildren) => <>{children}</>,
	TooltipContent: ({ children }: PropsWithChildren) => <>{children}</>,
	TooltipTrigger: ({ children }: PropsWithChildren) => <>{children}</>,
}))

describe("Navbar", () => {
	beforeEach(() => {
		navigateToChat.mockClear()
		localOnly.enabled = undefined
	})

	it("hides account navigation by default and restores it when Local only is off", () => {
		const { rerender } = render(<Navbar startNewTask={vi.fn()} />)
		expect(screen.queryByRole("button", { name: "Account" })).not.toBeInTheDocument()
		localOnly.enabled = false
		rerender(<Navbar startNewTask={vi.fn()} />)
		expect(screen.getByRole("button", { name: "Account" })).toBeInTheDocument()
	})

	it("starts a navbar task transition before navigating to chat", async () => {
		const startNewTask = vi.fn().mockResolvedValue(true)
		render(<Navbar startNewTask={startNewTask} />)

		fireEvent.click(screen.getByRole("button", { name: "New Task" }))

		await vi.waitFor(() => expect(startNewTask).toHaveBeenCalledWith("navbar"))
		expect(navigateToChat).toHaveBeenCalledTimes(1)
	})

	it("does not navigate when another recovery action owns the task", async () => {
		const startNewTask = vi.fn().mockResolvedValue(false)
		render(<Navbar startNewTask={startNewTask} />)

		fireEvent.click(screen.getByRole("button", { name: "New Task" }))

		await vi.waitFor(() => expect(startNewTask).toHaveBeenCalledWith("navbar"))
		expect(navigateToChat).not.toHaveBeenCalled()
	})
})
