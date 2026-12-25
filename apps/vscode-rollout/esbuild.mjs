import esbuild from "esbuild";

const production = process.argv.includes("--production");

const define = {};

await esbuild.build({
	entryPoints: ["src/extension.ts"],
	bundle: true,
	outfile: "dist/extension.js",
	platform: "node",
	format: "cjs",
	target: "node18",
	external: ["vscode"],
	minify: production,
	sourcemap: !production,
	define,
	logLevel: "info",
});
