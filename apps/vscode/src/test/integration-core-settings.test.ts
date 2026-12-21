import { expect, it } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

it("CommonJS integration SDK settings follow isolated Local Only changes and fail closed", () => {
	const root = mkdtempSync(path.join(tmpdir(), "integration-core-settings-"))
	try {
		// Execute the actual integration require hook under Node, independently of
		// Bun's SDK stub. No compiled extension or VS Code host is needed.
		const result = Bun.spawnSync({
			cmd: [
				"node",
				"--eval",
				`
const assert = require('node:assert/strict');
const fs = require('node:fs');
require(${JSON.stringify(path.resolve(import.meta.dir, "../../test-setup.js"))});
const core = require('@cline/core');
const settings = process.env.CLINE_GLOBAL_SETTINGS_PATH;
assert.equal(typeof core.isLocalOnlyProvidersEnabledGlobally, 'function');
assert.equal(typeof core.setLocalOnlyProvidersEnabledGlobally, 'function');
assert.equal(core.isLocalOnlyProvidersEnabledGlobally(), true);
fs.writeFileSync(settings, JSON.stringify({ localOnlyProviders: false, telemetryOptOut: true }));
assert.equal(core.isLocalOnlyProvidersEnabledGlobally(), false);
core.setLocalOnlyProvidersEnabledGlobally(true);
assert.equal(core.isLocalOnlyProvidersEnabledGlobally(), true);
assert.equal(core.readGlobalSettings().telemetryOptOut, true);
core.setLocalOnlyProvidersEnabledGlobally(false);
assert.equal(core.isLocalOnlyProvidersEnabledGlobally(), false);
for (const invalid of ['{broken', 'null', '[]']) {
  fs.writeFileSync(settings, invalid);
  assert.equal(core.isLocalOnlyProvidersEnabledGlobally(), true);
}
fs.unlinkSync(settings);
assert.equal(core.isLocalOnlyProvidersEnabledGlobally(), true);
`,
			],
			env: { ...process.env, CLINE_GLOBAL_SETTINGS_PATH: path.join(root, "settings.json") },
		})
		expect(result.stderr.toString()).toBe("")
		expect(result.exitCode).toBe(0)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
})
