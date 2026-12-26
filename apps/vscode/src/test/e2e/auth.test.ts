import { expect } from "@playwright/test"
import { MOCK_CLINE_API_SERVER_URL } from "./fixtures/server"
import { e2e } from "./utils/helpers"

// R7: fresh state reaches a configured local OpenAI-compatible provider from
// the Klynt welcome screen without any account or sign-in step.
e2e("Onboarding - connects a local provider and reaches chat", async ({ sidebar }) => {
	await expect(sidebar.getByText("Welcome to Klynt")).toBeVisible()
	await expect(sidebar.getByText(/no account or sign-in needed/)).toBeVisible()
	await expect(sidebar.getByText(/Cline account|Sign in to Cline|Cline Pass|Cline Credits/i)).toHaveCount(0)

	// Fresh state defaults to OpenAI Compatible; point it at a local endpoint.
	await sidebar.locator('input[placeholder="Enter base URL..."]').fill(`${MOCK_CLINE_API_SERVER_URL}/v1`)
	await sidebar.locator('input[aria-label="OpenAI Compatible API Key"]').fill("local-test-key")
	await sidebar.locator('input[placeholder="Enter Model ID..."]').fill("local-model")

	const finishButton = sidebar.getByRole("button", { name: "Finish setup" })
	await expect(finishButton).toBeEnabled()
	await finishButton.click()

	await expect(sidebar.getByText("Welcome to Klynt")).not.toBeVisible()
	await expect(sidebar.getByTestId("chat-input")).toBeVisible()
})
