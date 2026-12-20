import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import {
	assertIntegrated,
	excludeGoalDirectory,
	git,
	integrateCheckout,
	prepareCheckout,
	refreshCheckout,
} from "./workspace";

const roots: string[] = [];
afterEach(async () => {
	for (const root of roots.splice(0))
		await rm(root, { recursive: true, force: true });
});

async function fixture() {
	const root = await mkdtemp(join(tmpdir(), "cline-goal-worktree-"));
	roots.push(root);
	await git(root, "init", "-q", "-b", "main");
	await git(root, "config", "core.autocrlf", "false");
	await git(root, "config", "user.name", "Test");
	await git(root, "config", "user.email", "test@example.invalid");
	await writeFile(join(root, "README.md"), "original\n");
	const work = join(root, ".cline-goals");
	await excludeGoalDirectory(root, work);
	await git(root, "add", "README.md", ".gitignore");
	await git(root, "commit", "-qm", "initial");
	const frontend = join(work, "frontend");
	const backend = join(work, "backend");
	await prepareCheckout(root, frontend, "codex/frontend");
	await prepareCheckout(root, backend, "codex/backend");
	return { root, frontend, backend };
}

test("merges worker-owned changes and refreshes reviewers in one shared Git repository", async () => {
	const { root, frontend, backend } = await fixture();
	expect(
		await git(
			frontend,
			"rev-parse",
			"--path-format=absolute",
			"--git-common-dir",
		),
	).toBe(
		await git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"),
	);
	await writeFile(join(frontend, "design.md"), "reviewed design\n");
	await expect(assertIntegrated(root, frontend)).rejects.toThrow(/uncommitted/);
	const result = await integrateCheckout(
		root,
		frontend,
		"main",
		"codex/frontend",
		["design.md"],
		"Record design",
	);
	expect(result.commit).toBe(await git(root, "rev-parse", "HEAD"));
	expect(await readFile(join(root, "design.md"), "utf8")).toBe(
		"reviewed design\n",
	);
	await refreshCheckout(root, backend);
	expect(await readFile(join(backend, "design.md"), "utf8")).toBe(
		"reviewed design\n",
	);
	expect(await git(backend, "symbolic-ref", "--short", "HEAD")).toBe(
		"codex/backend",
	);
	await expect(assertIntegrated(root, frontend)).resolves.toBeUndefined();
});

test("conflicts stay in the author's worktree and a resolved retry integrates them", async () => {
	const { root, frontend, backend } = await fixture();
	await writeFile(join(frontend, "README.md"), "frontend\n");
	await writeFile(join(backend, "README.md"), "backend\n");
	await integrateCheckout(
		root,
		frontend,
		"main",
		"codex/frontend",
		["README.md"],
		"Frontend change",
	);
	const before = await git(root, "rev-parse", "HEAD");
	await expect(
		integrateCheckout(
			root,
			backend,
			"main",
			"codex/backend",
			["README.md"],
			"Backend change",
		),
	).rejects.toThrow(/Resolve.*conflicts/);
	expect(await git(root, "rev-parse", "HEAD")).toBe(before);
	expect(await git(root, "status", "--porcelain")).toBe("");
	await writeFile(join(backend, "README.md"), "backend\n");
	await integrateCheckout(
		root,
		backend,
		"main",
		"codex/backend",
		["README.md"],
		"Resolve design",
	);
	expect(await readFile(join(root, "README.md"), "utf8")).toBe("backend\n");
});

test("serializes worker merges and preserves central user changes", async () => {
	const { root, frontend, backend } = await fixture();
	await writeFile(join(frontend, "frontend.md"), "frontend\n");
	await writeFile(join(backend, "backend.md"), "backend\n");
	await Promise.all([
		integrateCheckout(
			root,
			frontend,
			"main",
			"codex/frontend",
			["frontend.md"],
			"Frontend",
		),
		integrateCheckout(
			root,
			backend,
			"main",
			"codex/backend",
			["backend.md"],
			"Backend",
		),
	]);
	expect(await readFile(join(root, "frontend.md"), "utf8")).toBe("frontend\n");
	expect(await readFile(join(root, "backend.md"), "utf8")).toBe("backend\n");
	await writeFile(join(root, "user-note.md"), "preserve\n");
	await expect(
		integrateCheckout(root, backend, "main", "codex/backend", [], "No changes"),
	).rejects.toThrow(/uncommitted/);
	expect(await readFile(join(root, "user-note.md"), "utf8")).toBe("preserve\n");
});

test("rejects changeset escapes, wrong branches, unrelated staged files and unmerged completion", async () => {
	const { root, frontend } = await fixture();
	await expect(
		integrateCheckout(
			root,
			frontend,
			"other",
			"codex/frontend",
			[],
			"No changes",
		),
	).rejects.toThrow(/central branch changed/);
	await expect(
		integrateCheckout(
			root,
			frontend,
			"main",
			"codex/frontend",
			["../outside"],
			"Escape",
		),
	).rejects.toThrow(/inside the role/);
	await writeFile(join(frontend, "first.md"), "first\n");
	await writeFile(join(frontend, "second.md"), "second\n");
	await git(frontend, "add", "second.md");
	await expect(
		integrateCheckout(
			root,
			frontend,
			"main",
			"codex/frontend",
			["first.md"],
			"First",
		),
	).rejects.toThrow(/outside the requested/);
	await git(frontend, "add", "first.md");
	await git(frontend, "commit", "-qm", "Worker commit");
	await expect(assertIntegrated(root, frontend)).rejects.toThrow(
		/goal_integrate/,
	);
	await integrateCheckout(
		root,
		frontend,
		"main",
		"codex/frontend",
		[],
		"Already committed",
	);
	await expect(assertIntegrated(root, frontend)).resolves.toBeUndefined();
});
