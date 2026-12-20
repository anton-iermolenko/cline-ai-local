import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { GoalBoard } from "./board";

const roots: string[] = [];
const roles = ["backend", "frontend", "tester"];
afterEach(async () => {
	for (const root of roots.splice(0))
		await rm(root, { recursive: true, force: true });
});
async function fixture() {
	const root = await mkdtemp(join(tmpdir(), "cline-goal-board-"));
	roots.push(root);
	return { root, board: new GoalBoard(root, roles) };
}
function call(board: GoalBoard, actor: string, name: string, input: unknown) {
	const tool = board.tools(actor).find((t) => t.name === name);
	if (!tool) throw new Error(`Missing tool ${name}`);
	return tool.execute(input, { agentId: actor, iteration: 1 }) as Promise<any>;
}

test("shares the native task board across roles and retains IDs, dependencies and evidence on resume", async () => {
	const { root, board } = await fixture();
	const feature = await call(board, "coordinator", "goal_task", {
		action: "create",
		title: "[FEATURE] Checkout",
		description: "Requirement: FEATURE-1",
		dependsOn: [],
	});
	const review = await call(board, "tester", "goal_task", {
		action: "create",
		title: "[REVIEW] Checkout smoke",
		description: "Cases: TC-1",
		dependsOn: [feature.taskId],
	});
	await expect(
		call(board, "tester", "goal_task", {
			action: "claim",
			taskId: review.taskId,
		}),
	).rejects.toThrow(/blocked/);
	await call(board, "backend", "goal_task", {
		action: "claim",
		taskId: feature.taskId,
	});
	await call(board, "backend", "goal_task", {
		action: "complete",
		taskId: feature.taskId,
		summary: "Integrated abc123; migrations and seeds recorded",
	});
	const claimed = await call(board, "tester", "goal_task", {
		action: "claim",
		taskId: review.taskId,
	});
	expect(claimed.nextStep).toContain("coordinator's goal assignment");
	expect(claimed.nextStep).not.toContain("team_run_task");
	await call(board, "tester", "goal_mission_log", {
		taskId: review.taskId,
		kind: "handoff",
		summary: "Smoke observed on abc123",
		evidence: ["qa/runs/smoke-1.md"],
	});
	const resumed = new GoalBoard(root, roles);
	expect(resumed.runtime.getMemberIds().sort()).toEqual(
		["coordinator", ...roles].sort(),
	);
	for (const role of roles)
		expect(resumed.runtime.isTeammateActive(role)).toBe(false);
	const listed = await call(resumed, "frontend", "goal_task", {
		action: "list",
	});
	expect(listed.tasks).toHaveLength(2);
	expect(listed.tasks.find((t: any) => t.id === review.taskId).assignee).toBe(
		"tester",
	);
	expect(resumed.snapshot().recentUpdates.at(-1)?.evidence).toEqual([
		"qa/runs/smoke-1.md",
	]);
	expect(resumed.snapshot().recentUpdates.at(-1)?.ts).toBeInstanceOf(Date);
	const next = await call(resumed, "coordinator", "goal_task", {
		action: "create",
		title: "[FIX] Next change",
		description: "Keep ID continuity",
		dependsOn: [],
	});
	expect(next.taskId).toBe("task_0003");
	expect(await readFile(resumed.viewPath, "utf8")).toContain(
		"qa/runs/smoke-1.md",
	);
});

test("authors and testers record evidence while coordinator owns defect closure", async () => {
	const { board } = await fixture();
	const bug = await call(board, "tester", "goal_task", {
		action: "create",
		title: "[BUG] Duplicate order",
		description: "Report: qa/defects/duplicate-order.md; FEATURE-1; TC-2",
		dependsOn: [],
	});
	await call(board, "backend", "goal_task", {
		action: "claim",
		taskId: bug.taskId,
	});
	await call(board, "backend", "goal_mission_log", {
		taskId: bug.taskId,
		kind: "handoff",
		summary: "Fix ready for retest at def456",
		evidence: ["qa/defects/duplicate-order.md"],
	});
	await expect(
		call(board, "backend", "goal_task", {
			action: "complete",
			taskId: bug.taskId,
			summary: "Fixed",
		}),
	).rejects.toThrow(/Only coordinator/);
	await expect(
		call(board, "tester", "goal_task", {
			action: "complete",
			taskId: bug.taskId,
			summary: "Verified",
		}),
	).rejects.toThrow(/Only coordinator/);
	expect(board.openDefects.map((t) => t.id)).toEqual([bug.taskId]);
	await call(board, "tester", "goal_mission_log", {
		taskId: bug.taskId,
		kind: "handoff",
		summary: "Verified def456 with seed v2",
		evidence: ["qa/runs/retest-1.md"],
	});
	await call(board, "coordinator", "goal_task", {
		action: "complete",
		taskId: bug.taskId,
		summary: "Verified by tester at def456; qa/runs/retest-1.md",
	});
	expect(board.openDefects).toHaveLength(0);
	await call(board, "coordinator", "goal_task", {
		action: "claim",
		taskId: bug.taskId,
	});
	expect(board.openDefects.map((t) => t.id)).toEqual([bug.taskId]);
});

test("queues owned work and persists coordinator dependency edits without allowing early execution or completion", async () => {
	const { root, board } = await fixture();
	const first = await call(board, "coordinator", "goal_task", {
		action: "create",
		title: "[FEATURE] Research",
		description: "First input",
		assignee: "backend",
		dependsOn: [],
	});
	const next = await call(board, "coordinator", "goal_task", {
		action: "create",
		title: "[REVIEW] Requirements",
		description: "Review inputs",
		assignee: "tester",
		dependsOn: [],
	});
	expect(first.status).toBe("pending");
	expect(board.runtime.getTask(first.taskId)?.assignee).toBe("backend");
	await call(board, "coordinator", "goal_task", {
		action: "update",
		taskId: next.taskId,
		dependsOn: [first.taskId],
		reason: "Review needs research evidence",
	});
	const resumed = new GoalBoard(root, roles);
	expect(resumed.runtime.getTask(next.taskId)?.dependsOn).toEqual([
		first.taskId,
	]);
	expect(
		resumed.snapshot().tasks.find((task) => task.id === next.taskId)?.blockedBy,
	).toEqual([first.taskId]);
	expect(() => resumed.startTask(next.taskId, "tester")).toThrow(/blocked/);
	await expect(
		call(resumed, "tester", "goal_task", {
			action: "complete",
			taskId: next.taskId,
			summary: "Too soon",
		}),
	).rejects.toThrow(/blocked/);
	await expect(
		call(resumed, "backend", "goal_task", {
			action: "update",
			taskId: next.taskId,
			dependsOn: [],
			reason: "Bypass review",
		}),
	).rejects.toThrow(/Only coordinator/);
	await expect(
		call(resumed, "coordinator", "goal_task", {
			action: "update",
			taskId: first.taskId,
			dependsOn: [next.taskId],
			reason: "Invalid cycle",
		}),
	).rejects.toThrow(/cycle/);
	await expect(
		call(resumed, "coordinator", "goal_task", {
			action: "update",
			taskId: next.taskId,
			dependsOn: ["missing"],
			reason: "Unknown input",
		}),
	).rejects.toThrow(/Unknown goal board task/);
	expect(resumed.runtime.getTask(first.taskId)?.dependsOn).toEqual([]);
	expect(() => resumed.startTask(first.taskId, "frontend")).toThrow(
		/belongs to backend/,
	);
	resumed.startTask(first.taskId, "backend");
	expect(resumed.runtime.getTask(first.taskId)?.status).toBe("in_progress");
	await call(resumed, "backend", "goal_task", {
		action: "complete",
		taskId: first.taskId,
		summary: "Integrated research evidence",
	});
	resumed.startTask(next.taskId, "tester");
	expect(resumed.runtime.getTask(next.taskId)?.status).toBe("in_progress");
	await call(resumed, "coordinator", "goal_task", {
		action: "update",
		taskId: next.taskId,
		assignee: "frontend",
		status: "pending",
		reason: "Reassign review before it runs again",
	});
	expect(resumed.runtime.getTask(next.taskId)).toMatchObject({
		assignee: "frontend",
		status: "pending",
	});
	await expect(
		call(resumed, "tester", "goal_task", {
			action: "claim",
			taskId: next.taskId,
		}),
	).rejects.toThrow(/belongs to frontend/);
	await expect(
		call(resumed, "coordinator", "goal_task", {
			action: "create",
			title: "Invalid",
			description: "Must declare dependencies",
		}),
	).rejects.toThrow(/dependsOn/);
	await expect(
		call(resumed, "coordinator", "goal_task", {
			action: "create",
			title: "Invalid",
			description: "Unknown owner",
			assignee: "unknown",
			dependsOn: [],
		}),
	).rejects.toThrow(/Unknown goal board role/);
	expect(resumed.snapshot().tasks).toHaveLength(2);
});

test("exposes only board tools and preserves a damaged snapshot for repair", async () => {
	const { root, board } = await fixture();
	expect(board.tools("frontend").map((t) => t.name)).toEqual([
		"goal_task",
		"goal_mission_log",
	]);
	const bad = '{"version":1,"state":{}}';
	await writeFile(board.statePath, bad);
	expect(() => new GoalBoard(root, roles)).toThrow(/Invalid saved goal board/);
	expect(await readFile(board.statePath, "utf8")).toBe(bad);
});

test("resumes with new role identities while rejecting callers outside the current roster", async () => {
	const { root, board } = await fixture();
	expect(() => board.tools("unknown")).toThrow(/Unknown goal board role/);
	const resumed = new GoalBoard(root, ["architect"]);
	expect(() => resumed.tools("backend")).toThrow(/Unknown goal board role/);
	await call(resumed, "architect", "goal_mission_log", {
		kind: "progress",
		summary: "Reviewed current requirements",
	});
	expect(resumed.snapshot().recentUpdates.at(-1)?.agentId).toBe("architect");
	expect(resumed.runtime.isTeammateActive("architect")).toBe(false);
});
