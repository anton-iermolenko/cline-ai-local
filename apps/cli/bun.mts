import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { $ } from "bun";
import { resolveSdkRuntimeBuildId } from "../../sdk/packages/core/scripts/runtime-build-id";

const sourcemap = Bun.env.CLINE_SOURCEMAPS === "1" ? "linked" : "none";
const rootDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(rootDir, "../../");
const hubWebviewSourcePath = join(repoRoot, "apps/cline-hub/src/webview");
const hubWebviewDistPath = join(repoRoot, "apps/cline-hub/dist/webview");
const hubWebviewIndexPath = join(hubWebviewDistPath, "index.html");
const cliHubWebviewDistPath = join(rootDir, "dist/cline-hub/webview");

function newestFileMtimeMs(dir: string): number {
	let newest = 0;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (
			entry.name === "node_modules" ||
			entry.name === "dist" ||
			entry.name === ".turbo"
		) {
			continue;
		}
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			newest = Math.max(newest, newestFileMtimeMs(path));
		} else if (entry.isFile()) {
			newest = Math.max(newest, statSync(path).mtimeMs);
		}
	}
	return newest;
}

function shouldBuildHubWebview(): boolean {
	if (!existsSync(hubWebviewIndexPath)) {
		return true;
	}
	try {
		return (
			newestFileMtimeMs(hubWebviewSourcePath) >
			statSync(hubWebviewIndexPath).mtimeMs
		);
	} catch {
		return true;
	}
}

if (shouldBuildHubWebview()) {
	console.log("Building Klynt Hub webview...");
	await $`bun -F @cline/cline-hub build:webview`.cwd(repoRoot);
}

const result = await Bun.build({
	entrypoints: ["./src/index.ts"],
	outdir: "./dist",
	target: "node",
	format: "esm",
	sourcemap,
	packages: "bundle", // Keep private workspace packages bundled so npm consumers do not need @cline/* at runtime.
	external: [
		// OpenTUI resolves a platform-specific native package at runtime.
		// Bundling through that resolution path rewrites the import in a way that
		// breaks Linux e2e runs from dist/. Keep React external too so OpenTUI and
		// the CLI share one React runtime instead of ending up with duplicate hook
		// dispatchers in the bundle.
		"@opentui/core",
		"@opentui/react",
		"@opentui-ui/dialog",
		"opentui-spinner",
		"react",
		"react/jsx-runtime",
		"react/jsx-dev-runtime",
		"react-devtools-core",
	],
	define: {
		__CLINE_CORE_RUNTIME_BUILD_ID__: JSON.stringify(
			resolveSdkRuntimeBuildId(repoRoot),
		),
		__CLINE_CORE_RUNTIME_BUILD_EPOCH_MS__: JSON.stringify(Date.now()),
		"process.env.NODE_ENV": '"production"',
	},
	banner:
		'import { createRequire as __clineCreateRequire } from "node:module"; const require = __clineCreateRequire(import.meta.url);',
});

if (result.logs.length > 0) {
	for (const log of result.logs) {
		console.warn(log);
	}
}

// Bun marks bundle output with `// @bun`, and its runtime decodes raw non-ASCII
// bytes in those files as latin1. Escape non-ASCII code points so TUI glyphs and
// user-facing copy survive the bundled CLI unchanged.
const bundlePath = join(rootDir, "dist/index.js");
const bundleSource = readFileSync(bundlePath, "utf8");
if (new RegExp("[^\\x00-\\x7f]", "u").test(bundleSource)) {
	const asciiBundle = bundleSource.replace(new RegExp("[^\\x00-\\x7f]", "gu"), (char) => {
		const codePoint = char.codePointAt(0);
		if (codePoint === undefined) return char;
		if (codePoint <= 0xffff) {
			return "\\u" + codePoint.toString(16).padStart(4, "0");
		}
		const offset = codePoint - 0x10000;
		const high = 0xd800 + (offset >> 10);
		const low = 0xdc00 + (offset & 0x3ff);
		return "\\u" + high.toString(16) + "\\u" + low.toString(16);
	});
	writeFileSync(bundlePath, asciiBundle);
}

const corePluginRuntimePath = join(
	rootDir,
	"../../sdk/packages/core/dist/plugin-runtime",
);
const cliPluginRuntimePath = join(rootDir, "dist/plugin-runtime");
rmSync(cliPluginRuntimePath, { recursive: true, force: true });
cpSync(corePluginRuntimePath, cliPluginRuntimePath, { recursive: true });

if (existsSync(hubWebviewDistPath)) {
	mkdirSync(dirname(cliHubWebviewDistPath), { recursive: true });
	cpSync(hubWebviewDistPath, cliHubWebviewDistPath, { recursive: true });
}
