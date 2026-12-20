import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
	excludeGoalDirectory,
	git,
	prepareCheckout,
	publishArtifact,
	refreshCheckout,
	roleEnvironment,
} from "./workspace";

test("keeps role changes in an ignored checkout and publishes explicit file snapshots", async () => {
	const root = await mkdtemp(join(tmpdir(), "cline-goal-test-"));
	try {
		await git(root, "init", "-q");
		await writeFile(join(root, "README.md"), "original\n");
		await git(root, "add", "README.md");
		await git(
			root,
			"-c",
			"user.name=Test",
			"-c",
			"user.email=test@example.invalid",
			"commit",
			"-qm",
			"initial",
		);
		const work = join(root, ".cline-goals");
		await excludeGoalDirectory(root, work);
		const checkout = join(work, "frontend");
		await git(root, "add", ".gitignore");
		await git(
			root,
			"-c",
			"user.name=Test",
			"-c",
			"user.email=test@example.invalid",
			"commit",
			"-qm",
			"Ignore worktrees",
		);
		await prepareCheckout(root, checkout, "codex/frontend");

		await writeFile(join(checkout, "README.md"), "draft\n");
		const assets = join(work, "artifacts");
		const path = await publishArtifact(
			checkout,
			assets,
			"frontend",
			"README.md",
		);
		await writeFile(join(checkout, "README.md"), "new draft\n");
		expect(await readFile(join(assets, path), "utf8")).toBe("draft\n");
		expect(await readFile(join(root, "README.md"), "utf8")).toBe("original\n");
		expect(await git(root, "status", "--porcelain")).toBe("");
		await expect(
			publishArtifact(checkout, assets, "frontend", "../.git/config"),
		).rejects.toThrow();
		await expect(
			publishArtifact(checkout, assets, "frontend", ".git/config"),
		).rejects.toThrow();
		await writeFile(join(root, "README.md"), "integrated\n");
		await git(
			root,
			"-c",
			"user.name=Test",
			"-c",
			"user.email=test@example.invalid",
			"commit",
			"-qam",
			"integrate",
		);
		await expect(refreshCheckout(root, checkout)).rejects.toThrow(
			/uncommitted/,
		);
		const tools = join(work, "tools");
		await mkdir(assets, { recursive: true });
		const env = await roleEnvironment(tools, assets, join(work, "downloads"));
		expect(env.npm_config_prefix).toBe(join(tools, "npm"));
		expect(env.CLINE_GOAL_ARTIFACTS).toBe(assets);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
