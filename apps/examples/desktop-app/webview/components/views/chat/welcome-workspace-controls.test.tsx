// @vitest-environment jsdom

import type { ComponentProps } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkIn } from "@/lib/work-in-selection";
import { WelcomeWorkspaceControls } from "./welcome-workspace-controls";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	const values = new Map<string, string>();
	Object.defineProperty(window, "localStorage", {
		configurable: true,
		value: {
			getItem: (key: string) => values.get(key) ?? null,
			setItem: (key: string, value: string) => values.set(key, value),
			removeItem: (key: string) => values.delete(key),
			clear: () => values.clear(),
		},
	});
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
});

afterEach(async () => {
	await act(async () => root.unmount());
	container.remove();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function button(text: string): HTMLButtonElement {
	const match = [
		...container.querySelectorAll<HTMLButtonElement>("button"),
	].find((candidate) => candidate.textContent?.includes(text));
	expect(match).toBeDefined();
	return match as HTMLButtonElement;
}

async function click(target: HTMLElement) {
	await act(async () => {
		target.click();
		await Promise.resolve();
	});
}

function mockIntersectionObserver() {
	const observer: {
		callback?: (entries: IntersectionObserverEntry[]) => void;
	} = {};
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(listener: (entries: IntersectionObserverEntry[]) => void) {
				observer.callback = listener;
			}
			observe() {}
			disconnect() {}
		},
	);
	return observer;
}

function renderControls(
	overrides: Partial<ComponentProps<typeof WelcomeWorkspaceControls>> = {},
) {
	const props: ComponentProps<typeof WelcomeWorkspaceControls> = {
		workspaceRoot: "/projects/cline",
		workspaces: ["/projects/cline"],
		onRefreshWorkspaces: vi.fn(async () => undefined),
		onSwitchWorkspace: vi.fn(async () => true),
		onPickWorkspaceDirectory: vi.fn(async () => null),
		onSelectChat: vi.fn(async () => true),
		currentBranch: "main",
		onListGitBranches: vi.fn(async () => ({
			current: "main",
			branches: ["main"],
		})),
		onSwitchGitBranch: vi.fn(async () => true),
		...overrides,
	};
	act(() => root.render(<WelcomeWorkspaceControls {...props} />));
	return props;
}

async function clickButton(text: string): Promise<void> {
	const button = [
		...container.querySelectorAll<HTMLButtonElement>("button"),
	].find((candidate) => candidate.textContent?.includes(text));
	expect(button).toBeDefined();
	await act(async () => {
		button?.click();
		await Promise.resolve();
	});
}

async function openWorkspaceMenu(): Promise<void> {
	await clickButton(
		container.textContent?.includes("project-1") ? "project-1" : "cline",
	);
}

async function typeInSearch(value: string): Promise<void> {
	const input = container.querySelector<HTMLInputElement>("input");
	expect(input).toBeDefined();
	const setter = Object.getOwnPropertyDescriptor(
		window.HTMLInputElement.prototype,
		"value",
	)?.set;
	await act(async () => {
		setter?.call(input, value);
		input?.dispatchEvent(new Event("input", { bubbles: true }));
		await Promise.resolve();
	});
}

describe("WelcomeWorkspaceControls manual path entry", () => {
	it("offers to open a typed absolute path and switches to it", async () => {
		const onSwitchWorkspace = vi.fn(async () => true);
		await renderControls({ onSwitchWorkspace });
		await openWorkspaceMenu();
		await typeInSearch("/home/user/personal-stuff");

		await clickButton("Open folder \u201c/home/user/personal-stuff\u201d");

		expect(onSwitchWorkspace).toHaveBeenCalledWith("/home/user/personal-stuff");
	});

	it("shows a visible error when the typed path cannot be opened", async () => {
		const onSwitchWorkspace = vi.fn(async () => false);
		await renderControls({ onSwitchWorkspace });
		await openWorkspaceMenu();
		await typeInSearch("/does/not/exist");

		await clickButton("Open folder \u201c/does/not/exist\u201d");

		expect(container.textContent).toContain('Couldn\'t open "/does/not/exist"');
	});

	it("does not offer path entry for plain search text", async () => {
		await renderControls();
		await openWorkspaceMenu();
		await typeInSearch("project");

		const pathOption = [
			...container.querySelectorAll<HTMLButtonElement>("button"),
		].find((candidate) =>
			candidate.textContent?.includes("Open folder \u201c"),
		);
		expect(pathOption).toBeUndefined();
	});

	it("keeps typed path and errors when the workspace catalog refreshes mid-open", async () => {
		// The workspace catalog re-derives on a timer (session-history refresh),
		// handing the picker a new onRefreshWorkspaces identity. That must not
		// wipe the menu's typed path or a visible error while it is open.
		const onSwitchWorkspace = vi.fn(async () => false);
		const render = async () => {
			renderControls({
				onRefreshWorkspaces: vi.fn(async () => undefined),
				onSwitchWorkspace,
				workspaceRoot: "/projects/project-1",
				workspaces: ["/projects/project-1"],
			});
			await act(async () => {
				await Promise.resolve();
			});
		};
		await render();
		await openWorkspaceMenu();
		await typeInSearch("/does/not/exist");
		await clickButton("Open folder \u201c/does/not/exist\u201d");
		expect(container.textContent).toContain('Couldn\'t open "/does/not/exist"');

		// Re-render with fresh callback identities, as the page does when the
		// session history poll lands.
		await render();

		const input = container.querySelector<HTMLInputElement>("input");
		expect(input?.value).toBe("/does/not/exist");
		expect(container.textContent).toContain('Couldn\'t open "/does/not/exist"');
	});

	it("surfaces picker failures from Open folder instead of a silent no-op", async () => {
		const onPickWorkspaceDirectory = vi.fn(async () => {
			throw new Error(
				"No system folder picker found (zenity or kdialog). Type or paste a folder path in the workspace selector instead.",
			);
		});
		await renderControls({ onPickWorkspaceDirectory });
		await openWorkspaceMenu();

		await clickButton("Open folder...");

		expect(container.textContent).toContain("No system folder picker found");
	});
});

async function renderBranchChipControls(overrides: {
	currentBranch: string;
	workIn?: WorkIn;
	onWorkInChange?: (next: WorkIn) => void;
}): Promise<void> {
	renderControls({
		cloudEnabled: false,
		currentBranch: overrides.currentBranch,
		workIn: overrides.workIn,
		onWorkInChange: overrides.onWorkInChange,
		onListGitBranches: vi.fn(async () => ({
			current: overrides.currentBranch,
			branches:
				overrides.currentBranch === "no-git" ? [] : [overrides.currentBranch],
		})),
		workspaceRoot: "/home/beatrix/recipes",
		workspaces: ["/home/beatrix/recipes"],
	});
	await act(async () => {
		await Promise.resolve();
	});
}

describe("WelcomeWorkspaceControls branch chip", () => {
	it("hides the branch chip entirely for a plain (non-git) folder", async () => {
		await renderBranchChipControls({ currentBranch: "no-git" });

		expect(container.textContent).toContain("recipes");
		// No git terminology may leak for non-developers: previously this
		// rendered a chip reading "No branch".
		expect(container.textContent).not.toContain("No branch");
		expect(container.textContent).not.toContain("no-git");
		const buttons = [...container.querySelectorAll("button")];
		expect(buttons).toHaveLength(1);
	});

	it("keeps the branch switcher chip for git repositories", async () => {
		await renderBranchChipControls({ currentBranch: "main" });

		expect(container.textContent).toContain("recipes");
		expect(container.textContent).toContain("main");
		const buttons = [...container.querySelectorAll("button")];
		expect(buttons).toHaveLength(2);
	});

	it("offers Open folder wording instead of Add project", async () => {
		await renderBranchChipControls({ currentBranch: "no-git" });

		await clickButton("recipes");
		await vi.waitFor(() => {
			expect(container.textContent).toContain("Open folder...");
		});
		expect(container.textContent).not.toContain("Add project");
	});
});

describe("WelcomeWorkspaceControls worktree toggle", () => {
	const worktreeSwitch = () =>
		container.querySelector<HTMLInputElement>('[role="switch"]');

	it("sits right of the branch chip as a switch and turns on Worktree", async () => {
		const onWorkInChange = vi.fn();
		await renderBranchChipControls({
			currentBranch: "main",
			workIn: "local",
			onWorkInChange,
		});

		// No second "Local" chip: the environment selector already says Local.
		expect(container.textContent).not.toContain("Local");
		const label = worktreeSwitch()?.closest("label");
		expect(label?.textContent).toBe("Worktree");
		expect(worktreeSwitch()?.checked).toBe(false);
		expect(
			container.querySelector('[aria-label="About worktrees"]'),
		).not.toBeNull();

		await click(label as HTMLElement);

		expect(onWorkInChange).toHaveBeenCalledWith("worktree");
	});

	it("turns back off to local when already in worktree mode", async () => {
		const onWorkInChange = vi.fn();
		await renderBranchChipControls({
			currentBranch: "main",
			workIn: "worktree",
			onWorkInChange,
		});
		expect(worktreeSwitch()?.checked).toBe(true);

		await click(worktreeSwitch() as HTMLElement);

		expect(onWorkInChange).toHaveBeenCalledWith("local");
	});

	it("is hidden for a plain (non-git) folder where a worktree is impossible", async () => {
		await renderBranchChipControls({
			currentBranch: "no-git",
			workIn: "local",
			onWorkInChange: vi.fn(),
		});
		expect(worktreeSwitch()).toBeNull();
		expect(container.textContent).not.toContain("Worktree");
	});
});
