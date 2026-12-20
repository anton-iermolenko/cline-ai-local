import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
	AgentTeamsRuntime,
	createAgentTeamsTools,
	createDelegatedAgentConfigProvider,
	reviveTeamStateDates,
	type TeamEvent,
} from "@cline/core";
import {
	type AgentTool,
	TeamMessageType,
	type TeamRuntimeState,
	type TeamTask,
	zodToJsonSchema,
} from "@cline/shared";
import { z } from "zod";

const taskId = z.string().min(1);
const dependencies = z
	.array(taskId)
	.refine(
		(ids) => new Set(ids).size === ids.length,
		"Use each dependency ID once",
	);
const taskInput = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("create"),
		title: z.string().min(1),
		description: z.string().min(1),
		assignee: z.string().min(1).nullish(),
		dependsOn: dependencies.describe(
			"Required dependency task IDs; use [] for independent work",
		),
	}),
	z.strictObject({
		action: z.literal("list"),
		assignee: z.string().min(1).nullish(),
		status: z
			.enum(["pending", "in_progress", "blocked", "completed"])
			.nullish(),
	}),
	z.strictObject({ action: z.literal("claim"), taskId }),
	z.strictObject({
		action: z.literal("complete"),
		taskId,
		summary: z.string().min(1),
	}),
	z.strictObject({
		action: z.literal("block"),
		taskId,
		reason: z.string().min(1),
	}),
	z
		.strictObject({
			action: z.literal("update"),
			taskId,
			assignee: z.string().min(1).nullable().optional(),
			dependsOn: dependencies.optional(),
			status: z.literal("pending").optional(),
			reason: z.string().min(1),
		})
		.refine(
			(input) =>
				input.assignee !== undefined ||
				input.dependsOn !== undefined ||
				input.status !== undefined,
			"Supply assignee, dependsOn or status=pending to update",
		),
]);

const isDefect = (title: string) => /^\[(?:BUG|DEFECT)\]/i.test(title);
const cell = (value: string | undefined) =>
	(value ?? "—").replaceAll("|", "\\|").replaceAll(/\r?\n/g, " ");

/** Goal sessions share the existing team board, without spawning team agents. */
export class GoalBoard {
	readonly statePath: string;
	readonly viewPath: string;
	readonly runtime: AgentTeamsRuntime;
	private readonly requesters: Set<string>;
	onEvent?: (event: TeamEvent) => void;

	constructor(directory: string, roles: readonly string[]) {
		this.requesters = new Set(["coordinator", ...roles]);
		mkdirSync(directory, { recursive: true });
		this.statePath = join(directory, "board.json");
		this.viewPath = join(directory, "board.md");
		this.runtime = new AgentTeamsRuntime({
			teamName: "goal-board",
			leadAgentId: "coordinator",
			onTeamEvent: (event) => this.onEvent?.(event),
		});
		let state = this.runtime.exportState();
		if (existsSync(this.statePath)) {
			const saved = JSON.parse(readFileSync(this.statePath, "utf8")) as {
				version: number;
				state: TeamRuntimeState;
			};
			if (saved.version !== 1 || !Array.isArray(saved.state?.tasks))
				throw new Error(
					"Invalid saved goal board; preserve the file and repair it before resuming.",
				);
			state = reviveTeamStateDates(saved.state);
		}
		// Hydration registers board-only members with no SessionRuntime. GoalTeam
		// owns their actual sessions; native team execution tools are never exposed.
		for (const agentId of roles) {
			if (!state.members.some((member) => member.agentId === agentId))
				state.members.push({ agentId, role: "teammate", status: "stopped" });
		}
		this.runtime.hydrateState(state);
		this.save();
	}

	private write(path: string, text: string) {
		const temp = `${path}.${process.pid}.tmp`;
		writeFileSync(temp, text, { mode: 0o600 });
		renameSync(temp, path);
	}

	private save() {
		const state = this.runtime.exportState();
		this.write(this.statePath, JSON.stringify({ version: 1, state }, null, 2));
		const rows = state.tasks.map(
			(t) =>
				`| ${cell(t.id)} | ${cell(t.status)} | ${cell(t.assignee)} | ${cell(t.title)} | ${cell(t.dependsOn.join(", "))} | ${cell(t.summary)} |`,
		);
		const history = state.missionLog
			.slice(-30)
			.map(
				(e) =>
					`- ${e.ts.toISOString()} · ${cell(e.agentId)} · ${cell(e.taskId)} · ${cell(e.summary)}${e.evidence?.length ? ` — ${e.evidence.map(cell).join(", ")}` : ""}`,
			);
		this.write(
			this.viewPath,
			[
				"# Goal work board",
				"",
				"Generated view of Cline's shared team board. Update through goal_task and goal_mission_log; this view is not an editable source.",
				"",
				"| ID | Status | Owner | Work item | Dependencies | Latest result |",
				"| --- | --- | --- | --- | --- | --- |",
				...rows,
				"",
				"## Recent updates",
				"",
				...history,
				"",
			].join("\n"),
		);
	}

	get openDefects() {
		return this.runtime
			.listTasks()
			.filter((t) => isDefect(t.title) && t.status !== "completed");
	}

	private task(id: string) {
		const task = this.runtime.getTask(id);
		if (!task) throw new Error(`Unknown goal board task "${id}"`);
		return task;
	}

	private validateOwner(owner: string | null | undefined) {
		if (owner && !this.requesters.has(owner))
			throw new Error(`Unknown goal board role "${owner}"`);
	}

	private validateDependencies(id: string | undefined, ids: string[]) {
		for (const dependency of ids) {
			this.task(dependency);
			const pending = [dependency];
			const visited = new Set<string>();
			while (pending.length) {
				const next = pending.pop()!;
				if (next === id)
					throw new Error(
						"Task dependencies must not contain a cycle or self-reference",
					);
				if (visited.has(next)) continue;
				visited.add(next);
				pending.push(...this.task(next).dependsOn);
			}
		}
	}

	private assertReady(id: string) {
		const task = this.task(id);
		const waiting = task.dependsOn.filter(
			(dependency) => this.task(dependency).status !== "completed",
		);
		if (waiting.length)
			throw new Error(
				`Task "${id}" is blocked by dependencies: ${waiting.join(", ")}`,
			);
		return task;
	}

	assertDispatch(id: string | undefined, role: string) {
		this.validateOwner(role);
		if (!id) {
			const owned = this.runtime
				.listTasks()
				.filter(
					(task) => task.assignee === role && task.status !== "completed",
				);
			if (owned.length)
				throw new Error(
					`Pass taskId to dispatch ${role}'s unfinished board work: ${owned.map((task) => task.id).join(", ")}`,
				);
			return;
		}
		const task = this.assertReady(id);
		if (task.status === "completed")
			throw new Error(
				`Task "${id}" is already completed; reopen it explicitly before dispatch`,
			);
		if (task.assignee && task.assignee !== role)
			throw new Error(
				`Task "${id}" belongs to ${task.assignee}; coordinator must update its owner before dispatch to ${role}`,
			);
	}

	startTask(id: string, role: string) {
		this.assertDispatch(id, role);
		this.runtime.claimTask(id, role);
		this.save();
	}

	blockTask(id: string, role: string, reason: string) {
		if (this.task(id).status === "completed") return;
		this.runtime.blockTask(id, role, reason);
		this.save();
	}

	private amendTask(id: string, changes: Partial<TeamTask>) {
		// This runtime contains board-only members: hydration updates records
		// without creating or interrupting GoalTeam's separately owned sessions.
		const state = this.runtime.exportState();
		const task = state.tasks.find((task) => task.id === id);
		if (!task) throw new Error(`Unknown goal board task "${id}"`);
		Object.assign(task, changes, { updatedAt: new Date() });
		this.runtime.hydrateState(state);
		this.onEvent?.({ type: TeamMessageType.TeamTaskUpdated, task });
		return task;
	}

	snapshot() {
		const tasks = this.runtime.listTaskItems();
		return {
			statePath: this.statePath,
			viewPath: this.viewPath,
			taskCounts: this.runtime.getSnapshot().taskCounts,
			openDefects: this.openDefects.map((t) => t.id),
			tasks: [
				...tasks.filter((t) => t.status !== "completed"),
				...tasks.filter((t) => t.status === "completed").reverse(),
			].slice(0, 40),
			recentUpdates: this.runtime.exportState().missionLog.slice(-12),
		};
	}

	tools(requesterId: string): AgentTool[] {
		if (!this.requesters.has(requesterId))
			throw new Error(`Unknown goal board role "${requesterId}"`);
		// Only board tools are exposed. Worker execution and messages remain goal-owned.
		const provider = createDelegatedAgentConfigProvider({
			providerId: "goal-board",
			modelId: "board",
			apiKey: "",
		});
		return createAgentTeamsTools({
			runtime: this.runtime,
			requesterId,
			teammateConfigProvider: provider,
			includeSpawnTool: false,
			allowSpawn: false,
		})
			.filter(
				(tool) => tool.name === "team_task" || tool.name === "team_mission_log",
			)
			.map((tool) => ({
				...tool,
				name: tool.name === "team_task" ? "goal_task" : "goal_mission_log",
				inputSchema:
					tool.name === "team_task"
						? zodToJsonSchema(taskInput)
						: tool.inputSchema,
				description:
					tool.name === "team_task"
						? "Manage goal board items with create/list/claim/block/complete, or coordinator-only update. Create requires title, description and dependsOn (explicit [] for independent work); optional assignee sets ownership, leaving status pending. Coordinator update requires taskId and reason; change assignee (null clears), replace dependsOn, or return status to pending. Use real IDs in dependsOn; prose cannot enforce dependencies. claim requires taskId; block requires taskId/reason; complete requires taskId/summary. Pass taskId to goal_assign to start assigned work; unresolved dependencies block claim, dispatch and completion. Use [FEATURE], [BUG], [FIX] or [REVIEW] titles and linked Git evidence. Only coordinator may complete defects after verification or explicit disposition."
						: `${tool.description} Use taskId to attach progress, fix commits, evidence paths and retest findings to a board item. This logs evidence; it does not send a message or wake a role.`,
				execute: async (input, context) => {
					if (tool.name !== "team_task") {
						const result = await tool.execute(input, context);
						this.save();
						return result;
					}
					const args = taskInput.parse(input);
					if (args.action === "update") {
						if (requesterId !== "coordinator")
							throw new Error(
								"Only coordinator may update board ownership, dependencies or queued status",
							);
						this.task(args.taskId);
						this.validateOwner(args.assignee);
						if (args.dependsOn)
							this.validateDependencies(args.taskId, args.dependsOn);
						const changes: Partial<TeamTask> = {};
						if (args.assignee !== undefined)
							changes.assignee = args.assignee ?? undefined;
						if (args.dependsOn !== undefined)
							changes.dependsOn = args.dependsOn;
						if (args.status) {
							changes.status = args.status;
							changes.summary = args.reason;
						}
						const task = this.amendTask(args.taskId, changes);
						this.runtime.appendMissionLog({
							agentId: requesterId,
							taskId: task.id,
							kind: "decision",
							summary: `Updated board item: ${args.reason}`,
							evidence: [JSON.stringify(changes)],
						});
						this.save();
						return { action: "update", taskId: task.id, status: task.status };
					}
					if (args.action === "create") {
						this.validateOwner(args.assignee);
						this.validateDependencies(undefined, args.dependsOn);
					}
					if (args.action === "claim" || args.action === "complete") {
						const task = this.assertReady(args.taskId);
						if (
							args.action === "claim" &&
							requesterId !== "coordinator" &&
							task.assignee &&
							task.assignee !== requesterId
						)
							throw new Error(
								`Task belongs to ${task.assignee}; ask coordinator to update its owner`,
							);
					}
					if (args.action === "complete" && requesterId !== "coordinator") {
						const task = args.taskId
							? this.runtime.getTask(args.taskId)
							: undefined;
						if (task && isDefect(task.title))
							throw new Error(
								"Only coordinator closes defects after reviewing tester verification or a documented disposition. Record fix/retest evidence with goal_mission_log and notify coordinator.",
							);
					}
					const result = await tool.execute(
						args.action === "create" ? { ...args, assignee: undefined } : args,
						context,
					);
					if (args.action === "create" && args.assignee)
						this.amendTask((result as { taskId: string }).taskId, {
							assignee: args.assignee,
						});
					this.save();
					if (tool.name === "team_task" && args.action === "claim")
						return {
							...(result as object),
							nextStep:
								"Perform the coordinator's goal assignment with your own tools. Record evidence with goal_mission_log, integrate changed files with goal_integrate, then complete the board item when its review requirements are met. Defects are closed by coordinator.",
						};
					return result;
				},
			}));
	}
}
