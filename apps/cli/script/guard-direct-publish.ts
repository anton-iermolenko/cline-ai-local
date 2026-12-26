#!/usr/bin/env bun

export const DIRECT_PUBLISH_GUARD_MESSAGE = [
	"Direct packaging or publishing from apps/cli is disabled.",
	"Klynt releases are built by `local/release.py` (see local/README.md), not published from apps/cli.",
	"Use `bun run build:platforms` only for local native CLI binaries.",
].join("\n");

export function shouldAllowDirectPublish(env: NodeJS.ProcessEnv): boolean {
	return env.CLINE_ALLOW_DIRECT_PUBLISH === "1";
}

if (import.meta.main && !shouldAllowDirectPublish(process.env)) {
	console.error(DIRECT_PUBLISH_GUARD_MESSAGE);
	process.exit(1);
}
