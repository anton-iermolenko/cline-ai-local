import path from "node:path"
import { defineConfig } from "vitest/config"

// Identity/routing tests mock their hosts and do not require SDK builds or codegen.
export default defineConfig({
	root: __dirname,
	test: { include: ["src/sdk/extension-identity.test.ts"], environment: "node" },
	resolve: {
		alias: [
			{ find: "@shared", replacement: path.resolve(__dirname, "src/shared") },
			{ find: "@", replacement: path.resolve(__dirname, "src") },
		],
	},
})
