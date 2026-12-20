import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** Give reporting tests explicit cloud-mode consent without touching user settings. */
export function isolateReportingSettings(): () => void {
	const previous = process.env.CLINE_GLOBAL_SETTINGS_PATH
	const root = mkdtempSync(join(tmpdir(), "cline-reporting-test-"))
	const settings = join(root, "settings.json")
	writeFileSync(settings, JSON.stringify({ localOnlyProviders: false }))
	process.env.CLINE_GLOBAL_SETTINGS_PATH = settings
	return () => {
		if (previous === undefined) delete process.env.CLINE_GLOBAL_SETTINGS_PATH
		else process.env.CLINE_GLOBAL_SETTINGS_PATH = previous
		rmSync(root, { recursive: true, force: true })
	}
}
