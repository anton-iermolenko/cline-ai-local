import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFile, copyFile, lstat, mkdir, realpath } from "node:fs/promises";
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
	if (await ignored()) return;
	const exclude = await git(
		repo,
		"rev-parse",
		"--path-format=absolute",
		"--git-path",
		"info/exclude",
	);
	await mkdir(resolve(exclude, ".."), { recursive: true });
	const pattern = path.replace(/[\\*?[\] ]/g, "\\$&");
	await appendFile(exclude, `\n/${pattern}/\n`);
	if (!(await ignored()))
		throw new Error(
			`Add ${path}/ to your Git ignore rules before starting the goal.`,
		);
}

export async function prepareCheckout(
	root: string,
	path: string,
): Promise<void> {
	await mkdir(resolve(path, ".."), { recursive: true });
	await git(root, "clone", "--no-hardlinks", "--", root, path);
	// The writable checkout is a separate repository. No linked .git directory
	// and no configured remote point back at the coordinator's checkout.
	await git(path, "remote", "remove", "origin");
}

export async function refreshCheckout(
	root: string,
	path: string,
	baseline: string,
): Promise<string> {
	const current = await git(root, "rev-parse", "HEAD");
	if (current === baseline) return baseline;
	if (
		(await git(path, "status", "--porcelain")) ||
		(await git(path, "rev-parse", "HEAD")) !== baseline
	) {
		throw new Error(
			"The role checkout has changes. Publish or commit the work and integrate it explicitly before refreshing.",
		);
	}
	await git(path, "fetch", "--no-tags", "--", root, current);
	await git(path, "checkout", "--detach", current);
	return current;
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
