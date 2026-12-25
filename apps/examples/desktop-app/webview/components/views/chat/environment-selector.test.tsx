// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getInitialChatConfig } from "@/hooks/chat-session/constants";
import {
	EXECUTION_TARGET_STORAGE_KEY,
	writeExecutionTargetToWindow,
} from "@/lib/model-selection";
import type { RemoteEnvironmentProfile } from "@/lib/remote-environments";
import {
	buildEnvironmentSelectorModel,
	EnvironmentSelector,
} from "./environment-selector";

const profiles: RemoteEnvironmentProfile[] = [
	{
		id: "pi-server",
		name: "Raspberry Pi",
		host: "pi.example.com",
		user: "pi",
	},
	{
		id: "build-box",
		name: "Build box",
		host: "builder.example.com",
		user: "ubuntu",
		port: 2200,
	},
];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	if (!("ResizeObserver" in globalThis)) {
		Object.assign(globalThis, {
			ResizeObserver: class {
				observe() {}
				unobserve() {}
				disconnect() {}
			},
		});
	}
	Element.prototype.scrollIntoView ??= () => {};
	Element.prototype.hasPointerCapture ??= () => false;
	Element.prototype.setPointerCapture ??= () => {};
	Element.prototype.releasePointerCapture ??= () => {};
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
});

afterEach(async () => {
	await act(async () => root.unmount());
	container.remove();
	window.localStorage.removeItem(EXECUTION_TARGET_STORAGE_KEY);
	vi.restoreAllMocks();
});

async function click(element: Element): Promise<void> {
	await act(async () => {
		element.dispatchEvent(
			new MouseEvent("click", { bubbles: true, cancelable: true }),
		);
		await Promise.resolve();
	});
}

async function pointerDown(element: Element): Promise<void> {
	await act(async () => {
		element.dispatchEvent(
			new MouseEvent("pointerdown", {
				bubbles: true,
				cancelable: true,
				button: 0,
			}),
		);
		await Promise.resolve();
	});
}

function trigger(): HTMLButtonElement {
	const element = container.querySelector<HTMLButtonElement>(
		"#environment-selector-btn",
	);
	expect(element).not.toBeNull();
	return element as HTMLButtonElement;
}

function menuItemContaining(text: string): HTMLElement {
	const item = Array.from(
		document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
	).find((candidate) => candidate.textContent?.includes(text));
	expect(item).toBeDefined();
	return item as HTMLElement;
}

describe("buildEnvironmentSelectorModel", () => {
	it("builds a sorted remote catalog and identifies the connected profile", () => {
		const model = buildEnvironmentSelectorModel("pi-server", [
			...profiles,
			{ ...profiles[0], name: "Duplicate Pi" },
			{ ...profiles[0], id: undefined, name: "Unsaved" },
		]);

		expect(model).toMatchObject({
			activeKind: "remote",
			activeLabel: "Raspberry Pi",
			local: { id: "local", selected: false },
		});
		expect(model.remotes).toEqual([
			expect.objectContaining({
				id: "build-box",
				label: "Build box",
				selected: false,
			}),
			expect.objectContaining({
				id: "pi-server",
				label: "Raspberry Pi",
				selected: true,
			}),
		]);
	});

	it("does not mislabel an unloaded remote environment as Local", () => {
		expect(buildEnvironmentSelectorModel("remote-loading", [])).toMatchObject({
			activeKind: "remote",
			activeLabel: "Remote",
			local: { selected: false },
		});
	});
});

describe("EnvironmentSelector", () => {
;

;

;

;

	it.each([
		{
			activeEnvironmentId: "pi-server",
			executionTarget: "local" as const,
			choice: "Local",
		},
		{
			activeEnvironmentId: "local",
			executionTarget: "cloud" as const,
			choice: "Build box",
		},
	])("keeps the target unchanged when switching from $activeEnvironmentId to $choice fails", async ({
		activeEnvironmentId,
		executionTarget,
		choice,
	}) => {
		let rejectSwitch!: (error: Error) => void;
		const onSelectEnvironment = vi.fn(
			() =>
				new Promise<void>((_resolve, reject) => {
					rejectSwitch = reject;
				}),
		);
		const onSelectExecutionTarget = vi.fn();
		await act(async () =>
			root.render(
				<EnvironmentSelector
					activeEnvironmentId={activeEnvironmentId}
					executionTarget={executionTarget}
					cloudEnabled
					profiles={profiles}
					onAddSshHost={vi.fn()}
					onSelectEnvironment={onSelectEnvironment}
					onSelectExecutionTarget={onSelectExecutionTarget}
				/>,
			),
		);
		await pointerDown(trigger());
		await click(menuItemContaining(choice));
		expect(onSelectExecutionTarget).not.toHaveBeenCalled();
		await act(async () => rejectSwitch(new Error("switch failed")));
		expect(onSelectExecutionTarget).not.toHaveBeenCalled();
		expect(menuItemContaining(choice)).toBeDefined();
		expect(trigger().disabled).toBe(false);
	});

	it("reopens the menu after a rejected environment switch", async () => {
		const onSelectEnvironment = vi
			.fn()
			.mockRejectedValue(new Error("SSH unavailable"));
		await act(async () => {
			root.render(
				<EnvironmentSelector
					activeEnvironmentId="local"
					onAddSshHost={vi.fn()}
					onSelectEnvironment={onSelectEnvironment}
					profiles={profiles}
				/>,
			);
		});

		await pointerDown(trigger());
		await click(menuItemContaining("Build box"));
		await vi.waitFor(() => {
			expect(onSelectEnvironment).toHaveBeenCalledWith("build-box");
			expect(menuItemContaining("Build box")).toBeDefined();
		});
		expect(trigger().disabled).toBe(false);
	});
});
