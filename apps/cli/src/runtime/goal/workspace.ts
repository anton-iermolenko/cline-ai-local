import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
	appendFile,
	copyFile,
	lstat,
	mkdir,
	readFile,
	realpath,
} from "node:fs/promises";
import { createServer } from "node:net";
import {
	basename,
	delimiter,
	isAbsolute,
	join,
	relative,
	resolve,
	sep,
} from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const options = { windowsHide: true, maxBuffer: 1024 * 1024 };

export async function git(cwd: string, ...args: string[]): Promise<string> {
	return (await exec("git", ["-C", cwd, ...args], options)).stdout.trim();
}

export async function excludeGoalDirectory(
	repo: string,
	directory: string,
): Promise<void> {
	if (!inside(repo, directory))
		throw new Error("The goal directory must be inside the Git checkout.");
	const path = relative(repo, directory).split(sep).join("/");
	if (await git(repo, "ls-files", "--", path)) {
		throw new Error(`The goal directory contains tracked files: ${path}`);
	}
	const ignored = async () => {
		try {
			await git(repo, "check-ignore", "-q", "--", `${path}/`);
			return true;
		} catch (error) {
			if ((error as { code?: number }).code !== 1) throw error;
			return false;
		}
	};
	const ignoreFile = join(repo, ".gitignore");
	const pattern = `/${path.replace(/[\\*?[\] ]/g, "\\$&")}/`;
	const existing = await readFile(ignoreFile, "utf8").catch(
		(error: NodeJS.ErrnoException) => {
			if (error.code !== "ENOENT") throw error;
			return "";
		},
	);
	if (!existing.split(/\r?\n/).includes(pattern))
		await appendFile(ignoreFile, `\n${pattern}\n`);
	if (!(await ignored()))
		throw new Error(
			`Add ${path}/ to your Git ignore rules before starting the goal.`,
		);
}

export async function prepareCheckout(
	root: string,
	path: string,
	branch: string,
): Promise<void> {
	await mkdir(resolve(path, ".."), { recursive: true });
	await git(root, "worktree", "add", "-b", branch, "--", path, "HEAD");
}

async function assertSharedWorktree(root: string, path: string): Promise<void> {
	const common = (cwd: string) =>
		git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir");
	if (
		(await realpath(await common(root))) !==
		(await realpath(await common(path)))
	)
		throw new Error(
			"The role must use a linked worktree of the central repository.",
		);
}

async function assertClean(path: string): Promise<void> {
	if (await git(path, "status", "--porcelain"))
		throw new Error(
			"The checkout has uncommitted changes. Preserve them and resolve them before integration or refresh.",
		);
}

export async function refreshCheckout(
	root: string,
	path: string,
): Promise<string> {
	await assertSharedWorktree(root, path);
	await assertClean(path);
	const current = await git(root, "rev-parse", "HEAD");
	// Conflicts stay in the worker's worktree, never in the central checkout.
	await git(path, "merge", "--no-edit", current);
	return await git(path, "rev-parse", "HEAD");
}

export async function assertIntegrated(
	root: string,
	path: string,
): Promise<void> {
	await assertSharedWorktree(root, path);
	await assertClean(path);
	const head = await git(root, "rev-parse", "HEAD");
	try {
		await git(path, "merge-base", "--is-ancestor", "HEAD", head);
	} catch {
		throw new Error(
			"Merge your role branch into the central repository with goal_integrate before reporting done.",
		);
	}
}

const integrationQueues = new Map<string, Promise<void>>();

export async function integrateCheckout(
	root: string,
	path: string,
	integrationBranch: string,
	branch: string,
	paths: string[],
	message: string,
): Promise<{ branch: string; commit: string }> {
	const key = await realpath(
		await git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"),
	);
	const previous = integrationQueues.get(key) ?? Promise.resolve();
	let release!: () => void;
	const pending = new Promise<void>((done) => {
		release = done;
	});
	const queued = previous.then(() => pending);
	integrationQueues.set(key, queued);
	await previous;
	// Cross-process exclusion is released by the OS after a crash.
	const lock = createServer((connection) => connection.destroy());
	try {
		const lockKey = createHash("sha256").update(key).digest("hex");
		const port =
			40000 +
			(Number.parseInt(
				createHash("sha256").update(key).digest("hex").slice(0, 6),
				16,
			) %
				20000);
		await new Promise<void>((done, fail) => {
			lock.once("error", fail);
			if (process.platform === "win32")
				lock.listen(`\\\\.\\pipe\\cline-goal-integrate-${lockKey}`, done);
			else lock.listen({ host: "127.0.0.1", port, exclusive: true }, done);
		}).catch((cause) => {
			throw new Error(
				"Another integration is running or the integration lock port is unavailable. Retry after it finishes.",
				{ cause },
			);
		});
		lock.unref();
		await assertSharedWorktree(root, path);
		if (
			(await git(root, "symbolic-ref", "--short", "HEAD")) !== integrationBranch
		)
			throw new Error(
				"The central branch changed. Restore the goal's integration branch before integrating.",
			);
		if ((await git(path, "symbolic-ref", "--short", "HEAD")) !== branch)
			throw new Error("The worker must be on its assigned role branch.");
		await assertClean(root);
		for (const name of paths) {
			if (
				isAbsolute(name) ||
				!inside(path, resolve(path, name)) ||
				name.split(/[\\/]/).includes(".git")
			)
				throw new Error(
					"Commit only explicitly named files inside the role worktree.",
				);
			const stat = await lstat(resolve(path, name)).catch(
				(error: NodeJS.ErrnoException) => {
					if (error.code !== "ENOENT") throw error;
					return undefined;
				},
			);
			if (stat?.isDirectory())
				throw new Error(
					"Name individual files rather than directories for integration.",
				);
		}
		const staged = (await git(path, "diff", "--cached", "--name-only", "-z"))
			.split("\0")
			.filter(Boolean);
		if (staged.some((name) => !paths.includes(name)))
			throw new Error(
				"The index includes files outside the requested changeset. Include them explicitly or unstage them.",
			);
		if (paths.length)
			await git(path, "--literal-pathspecs", "add", "--", ...paths);
		const merging = await git(path, "rev-parse", "--verify", "MERGE_HEAD").then(
			() => true,
			() => false,
		);
		if ((await git(path, "diff", "--cached", "--name-only")) || merging)
			await git(path, "commit", "-m", message);
		await assertClean(path);
		const central = await git(root, "rev-parse", "HEAD");
		try {
			await git(path, "merge", "--no-edit", central);
		} catch (cause) {
			throw new Error(
				"Resolve and commit the merge conflicts in your own worktree, then retry goal_integrate. The central checkout was not merged.",
				{ cause },
			);
		}
		if (
			(await git(root, "symbolic-ref", "--short", "HEAD")) !== integrationBranch
		)
			throw new Error(
				"The central branch changed during integration. Retry on the goal's integration branch.",
			);
		await assertClean(root);
		await git(root, "merge", "--ff-only", branch);
		await assertIntegrated(root, path);
		return { branch, commit: await git(root, "rev-parse", "HEAD") };
	} finally {
		if (lock.listening)
			await new Promise<void>((done) => lock.close(() => done()));
		release();
		if (integrationQueues.get(key) === queued) integrationQueues.delete(key);
	}
}

function inside(root: string, path: string): boolean {
	const name = relative(root, path);
	return (
		!!name && name !== ".." && !name.startsWith(`..${sep}`) && !isAbsolute(name)
	);
}

export async function publishArtifact(
	checkout: string,
	artifacts: string,
	role: string,
	name: string,
): Promise<string> {
	if (isAbsolute(name) || !inside(checkout, resolve(checkout, name))) {
		throw new Error("Publish one checkout-relative file.");
	}
	const root = await realpath(checkout);
	const source = await realpath(resolve(checkout, name));
	const withinCheckout = relative(root, source).split(sep);
	if (!inside(root, source) || withinCheckout.includes(".git")) {
		throw new Error(
			"The file must be inside the role checkout and outside .git.",
		);
	}
	const stat = await lstat(source);
	if (!stat.isFile() || stat.size > 64 * 1024 * 1024) {
		throw new Error("Publish a regular file up to 64 MiB.");
	}
	const artifact = join(role, randomUUID(), basename(source));
	const destination = join(artifacts, artifact);
	await mkdir(resolve(destination, ".."), { recursive: true });
	await copyFile(source, destination);
	return artifact.split(sep).join("/");
}

export async function roleEnvironment(
	tools: string,
	artifacts: string,
	downloads: string,
): Promise<Record<string, string>> {
	const bin = join(tools, "bin");
	const npm = join(tools, "npm");
	await mkdir(bin, { recursive: true });
	return {
		CLINE_GOAL_TOOLS: tools,
		CLINE_GOAL_ARTIFACTS: artifacts,
		CLINE_GOAL_DOWNLOADS: downloads,
		npm_config_prefix: npm,
		npm_config_cache: join(tools, "npm-cache"),
		PIP_CACHE_DIR: join(tools, "pip-cache"),
		UV_CACHE_DIR: join(tools, "uv-cache"),
		PATH: [
			bin,
			process.platform === "win32" ? npm : join(npm, "bin"),
			process.env.PATH ?? "",
		].join(delimiter),
	};
}
