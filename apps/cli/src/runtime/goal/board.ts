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
import type { AgentTool, TeamRuntimeState } from "@cline/shared";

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
				description:
					tool.name === "team_task"
						? `${tool.description} Use [FEATURE], [BUG], [FIX] or [REVIEW] title prefixes. Keep detailed requirements and reproduction evidence in linked Git files. Only coordinator may complete [BUG]/[DEFECT] items after verification or an explicit documented disposition.`
						: `${tool.description} Use taskId to attach progress, fix commits, evidence paths and retest findings to a board item. This logs evidence; it does not send a message or wake a role.`,
				execute: async (input, context) => {
					const args = input as { action?: string; taskId?: string };
					if (
						tool.name === "team_task" &&
						args.action === "complete" &&
						requesterId !== "coordinator"
					) {
						const task = args.taskId
							? this.runtime.getTask(args.taskId)
							: undefined;
						if (task && isDefect(task.title))
							throw new Error(
								"Only coordinator closes defects after reviewing tester verification or a documented disposition. Record fix/retest evidence with goal_mission_log and notify coordinator.",
							);
					}
					const result = await tool.execute(input, context);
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
