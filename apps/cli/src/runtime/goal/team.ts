import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, realpath } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { basename, join, relative, resolve } from "node:path";
import {
	type ClineCore,
	createShellExecutor,
	FILE_EDITOR_TOOL_NAMES,
	type ToolPolicy,
} from "@cline/core";
import {
	type AgentTool,
	type AgentToolContext,
	createSessionId,
	createTool,
	formatUserInputBlock,
	zodToJsonSchema,
} from "@cline/shared";
import { z } from "zod";
import type { Config } from "../../utils/types";
import { GoalBoard } from "./board";
import { type GoalPlan, type GoalRole, readGoalPlan, roleId } from "./plan";
import {
	assertIntegrated,
	excludeGoalDirectory,
	git,
	integrateCheckout,
	prepareCheckout,
	publishArtifact,
	refreshCheckout,
	roleEnvironment,
} from "./workspace";

function createGoalTool<Schema extends z.ZodType, Result>(definition: {
	name: string;
	description: string;
	inputSchema: Schema;
	timeoutMs?: number;
	lifecycle?: { completesRun: true };
	execute: (
		input: z.infer<Schema>,
		context: AgentToolContext,
	) => Promise<Result>;
}): AgentTool {
	return createTool<unknown, Result>({
		...definition,
		inputSchema: zodToJsonSchema(definition.inputSchema),
		execute: (input, context) =>
			definition.execute(definition.inputSchema.parse(input), context),
	});
}

const status = z.enum(["idle", "working", "done", "blocked", "interrupted"]);
const note = z.string().trim().min(1).max(1600);

const workerResourceCleanup = `Before completing an assignment or handing control back to coordinator, including goal_report with done or blocked, shut down your private local development resources: dev/preview servers, watchers, background builds/tests, browser automation and private database/container instances. Track their exact PIDs/process groups, service/container IDs, ports and restart commands when launching them. Use graceful, bounded shutdowns and verify they stopped; preserve project files, database data and evidence.
DevOps is authorized to provision and keep designated shared resources running for other roles across assignment handoffs. Document their purpose, service identity, endpoints, consumers, owner and stop/restart commands for coordinator and users of the service. DevOps retains lifecycle ownership until explicitly transferred and coordinates shutdown once consumers no longer need the service. Other roles must leave these shared resources running.
Target only resources you own. Do not use broad process-name kills or stop other roles' work, the editor, Cline or its Hub. A private resource may stay running with explicit coordinator-approved ownership transfer; record its purpose, new owner, identity and stop/restart commands. Include private-resource cleanup verification, intentionally running shared services, approved transfers and any shutdown failures in the handoff summary; unresolved private-resource cleanup must be reported as blocked.`;
const actorLabel = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,7}$/);
const memberSchema = z.object({
	sessionId: z.string(),
	checkoutId: z.string().uuid(),
	instance: z.number().int().positive().default(1),
	defaultLabel: actorLabel.optional(),
	label: actorLabel.optional(),
	baseline: z.string().optional(),
	status,
	report: z.string().optional(),
	integratedCommit: z.string().optional(),
	boardTaskId: z.string().optional(),
});
const stateSchema = z.object({
	version: z.literal(1),
	workspace: z.literal("worktrees").optional(),
	integrationBranch: z.string().optional(),
	integrations: z
		.array(
			z.object({
				role: roleId,
				branch: z.string(),
				commit: z.string(),
				summary: note,
			}),
		)
		.default([]),
	coordinatorSessionId: z.string(),
	assignments: z.number().int().nonnegative(),
	members: z.record(roleId, memberSchema),
	mail: z.array(
		z.object({
			id: z.string().uuid(),
			from: roleId,
			to: roleId,
			body: note,
			delivered: z.boolean(),
		}),
	),
	artifacts: z.array(
		z.object({ role: roleId, path: z.string(), summary: note }),
	),
	outcome: z
		.object({ status: z.enum(["done", "blocked"]), evidence: note })
		.optional(),
});
type Member = z.infer<typeof memberSchema>;
type GoalState = z.infer<typeof stateSchema>;

function member(): Member {
	return {
		sessionId: createSessionId(),
		checkoutId: randomUUID(),
		instance: 1,
		status: "idle",
	};
}

// A localhost listener reserves the goal for the lifetime of this process.
// The OS releases it after a crash, so a stale lock cannot prevent resuming.
async function lockGoal(key: string): Promise<Server> {
	const server = createServer((connection) => connection.destroy());
	const port = 20000 + (Number.parseInt(key.slice(0, 6), 16) % 20000);
	await new Promise<void>((done, fail) => {
		server.once("error", fail);
		server.listen({ host: "127.0.0.1", port, exclusive: true }, done);
	}).catch((cause) => {
		throw new Error(
			"The goal is already open or its local lock port is unavailable.",
			{ cause },
		);
	});
	server.unref();
	return server;
}

export class GoalTeam {
	private readonly liveSessions = new Map<
		string,
		{
			report?: { status: "done" | "blocked"; summary: string };
		}
	>();
	private readonly running = new Set<string>();
	private readonly artifacts: string;
	private readonly stateFile: string;
	private readonly board: GoalBoard;

	private constructor(
		readonly plan: GoalPlan,
		private readonly repo: string,
		private readonly goalFile: string,
		private readonly directory: string,
		private readonly state: GoalState,
		private readonly lock: Server,
	) {
		this.artifacts = join(directory, "artifacts");
		this.stateFile = join(directory, "state.json");
		this.board = new GoalBoard(
			directory,
			plan.roles.map(({ id }) => id),
		);
		for (const [role, member] of Object.entries(state.members)) {
			if (
				member.status === "interrupted" &&
				member.boardTaskId &&
				this.board.runtime.getTask(member.boardTaskId)?.status === "in_progress"
			)
				this.board.blockTask(
					member.boardTaskId,
					role,
					"Assignment interrupted; resume the same role/task, using refresh=false when its worktree has unfinished changes.",
				);
		}
	}

	static async open(
		path: string,
		cwd: string,
		restart?: string,
	): Promise<GoalTeam> {
		const goalFile = await realpath(resolve(cwd, path));
		const plan = await readGoalPlan(goalFile);
		const repo = await realpath(await git(cwd, "rev-parse", "--show-toplevel"));
		await git(repo, "rev-parse", "--verify", "HEAD");
		if (restart && !plan.roles.some(({ id }) => id === restart)) {
			throw new Error(`Unknown goal role: ${restart}`);
		}
		const key = createHash("sha256")
			.update(JSON.stringify([repo, goalFile]))
			.digest("hex");
		const goalRoot = join(await realpath(cwd), ".cline-goals");
		const directory = join(goalRoot, key.slice(0, 12));
		const lock = await lockGoal(key);
		try {
			await excludeGoalDirectory(repo, goalRoot);
			await mkdir(goalRoot, { recursive: true });
			if (relative(goalRoot, await realpath(goalRoot))) {
				throw new Error(
					"The .cline-goals directory must not redirect outside the launch folder.",
				);
			}
			await mkdir(join(directory, "artifacts"), { recursive: true });
			const statePath = join(directory, "state.json");
			const state: GoalState = existsSync(statePath)
				? stateSchema.parse(JSON.parse(readFileSync(statePath, "utf8")))
				: {
						version: 1,
						integrations: [],
						coordinatorSessionId: createSessionId(),
						members: {},
						mail: [],
						assignments: 0,
						artifacts: [],
					};

			const migrated = state.workspace !== "worktrees";
			state.workspace = "worktrees";
			state.integrationBranch ??= await git(
				repo,
				"symbolic-ref",
				"--short",
				"HEAD",
			);
			if (migrated) state.outcome = undefined;
			for (const role of plan.roles) {
				state.members[role.id] ??= member();

				const current = state.members[role.id];
				if (migrated) {
					current.baseline = undefined;
					current.status = "idle";
					current.report = undefined;
					current.integratedCommit = undefined;
				}
				if (current.status === "working") current.status = "interrupted";
				if (role.id === restart) {
					state.members[role.id] = {
						...current,
						sessionId: createSessionId(),
						instance: current.instance + 1,
						label: undefined,
						defaultLabel: undefined,
						status: "idle",
						report: undefined,
					};
				}
			}
			const labels = new Set(["coord"]);
			for (const member of Object.values(state.members)) {
				for (const label of [member.label, member.defaultLabel]) {
					if (label) labels.add(label.toLowerCase());
				}
			}
			for (const [id, member] of Object.entries(state.members)) {
				if (member.defaultLabel) continue;
				const prefix = id.replaceAll("-", "");
				const instance = member.instance.toString(36).slice(-4);
				let label: string;
				let collision = 0;
				do {
					const suffix = `-${instance}${collision ? collision.toString(36) : ""}`;
					label = `${prefix.slice(0, 8 - suffix.length)}${suffix}`;
					collision++;
				} while (labels.has(label));
				labels.add(label);
				member.defaultLabel = label;
			}
			const goal = new GoalTeam(plan, repo, goalFile, directory, state, lock);
			goal.save();
			return goal;
		} catch (error) {
			lock.close();
			throw error;
		}
	}

	async matches(file: string, cwd: string): Promise<boolean> {
		return (
			relative(this.goalFile, await realpath(resolve(cwd, file))) === "" &&
			relative(resolve(this.directory, "../.."), await realpath(cwd)) === ""
		);
	}

	close(): void {
		if (this.lock.listening) this.lock.close();
	}

	get coordinatorSessionId(): string {
		return this.state.coordinatorSessionId;
	}

	getSessionActor(
		sessionId: string,
	): { label: string; worker: boolean } | undefined {
		if (sessionId === this.coordinatorSessionId)
			return { label: "coord", worker: false };
		const match = Object.entries(this.state.members).find(
			([, member]) => member.sessionId === sessionId,
		);
		if (!match) return undefined;
		const [id, member] = match;
		return {
			label: member.label ?? member.defaultLabel ?? id.slice(0, 8),
			worker: true,
		};
	}

	private historyTitle(sessionId: string): string {
		const label = this.getSessionActor(sessionId)?.label ?? "coord";
		return `[${basename(this.repo)}][${basename(this.goalFile)}][${label}]`;
	}

	async refreshHistoryTitles(core: ClineCore): Promise<void> {
		const ids = [
			this.coordinatorSessionId,
			...Object.values(this.state.members).map((member) => member.sessionId),
		];
		for (const id of ids)
			await core.update(id, { title: this.historyTitle(id) });
	}

	get outcome(): "done" | "blocked" | undefined {
		return this.state.outcome?.status;
	}

	get systemPrompt(): string {
		return `You are the goal coordinator. Organize the named specialists, clarify inputs, route questions and review evidence. Your responsibility is coordination and acceptance, not taking over the specialists' deliverables.

${this.prompt}`;
	}

	private branch(role: string): string {
		return `codex/goal-${basename(this.directory)}-${role}-${this.state.members[role].checkoutId.slice(0, 8)}`;
	}

	get prompt(): string {
		return [
			"Coordinate this goal. Call goal_status first. Use only the listed roles and keep each focused on its own deliverable.",
			"Use goal_task and goal_mission_log for the persistent shared board. Link [FEATURE], [BUG], [FIX] and [REVIEW] items to versioned requirements, defect reports and evidence. Route work through coordinator. Defects stay open until coordinator records verified closure or a documented disposition.",
			"Creating a card with an assignee only queues it. Always set dependsOn to real task IDs (or [] for independent work), never just prose. Use goal_task action=update with taskId and reason to correct ownership/dependencies or return work to pending. Dispatch tracked work with goal_assign taskId: prerequisites are checked before dispatch and the card starts when the worker runs. Check role states separately from board ownership. Resume interrupted dirty worktrees with refresh=false; preserve their files and conversation.",
			"When a role is done, check its evidence, route messages, and wake the next role. Wake the same role for corrections.",
			"Require workers to stop their private development resources before handing back control and report cleanup verification. DevOps may provision and retain shared resources for other roles across handoffs; require documented lifecycle ownership, consumers and stop/restart commands, and coordinate shutdown when no longer needed. Approve private-resource ownership transfers explicitly; route unresolved private-resource cleanup back to the owner before accepting completion.",
			"Workers commit and merge their own role branches with goal_integrate. Route all role questions and feedback through the coordinator. Assign peer reviews of the integrated commits to the relevant specialists and send findings back to the author for correction.",
			"Before the first assignment, commit the goal definition and .gitignore setup in the central repository, preserving unrelated edits. Keep the current goal file consolidated when the user changes scope. Verify the integrated result against the acceptance criteria before goal_finish. If blocked, say what is needed.",
			this.plan.coordinator,
			"Requested roles:",
			...this.plan.roles.map((role) => `- ${role.id}: ${role.instructions}`),
			"Goal from the user's Markdown file:",
			this.plan.objective,
		]
			.filter(Boolean)
			.join("\n\n");
	}

	private save(): void {
		const temp = `${this.stateFile}.${process.pid}.tmp`;
		writeFileSync(temp, JSON.stringify(this.state, null, 2), { mode: 0o600 });
		renameSync(temp, this.stateFile);
	}

	private messages(to: string) {
		return this.state.mail
			.filter((msg) => msg.to === to && !msg.delivered)
			.slice(0, 12);
	}

	private sendMessage(from: string, to: string, body: string) {
		if (from !== "coordinator" && to !== "coordinator")
			throw new Error(
				"Route handoffs, questions and review findings through the coordinator.",
			);
		if (
			to === from ||
			(to !== "coordinator" && !this.plan.roles.some(({ id }) => id === to))
		) {
			throw new Error(
				`Choose a different role from the goal roster. Unknown or invalid recipient: ${to}`,
			);
		}
		if (
			this.state.mail.filter((msg) => msg.from === from && !msg.delivered)
				.length >= 24
		) {
			throw new Error(
				"Too many undelivered messages. Return to the coordinator so recipients can catch up.",
			);
		}
		this.state.mail.push({
			id: randomUUID(),
			from,
			to,
			body,
			delivered: false,
		});
		this.save();
		return { queuedFor: to };
	}

	tools(core: ClineCore, config: Config): NonNullable<Config["extraTools"]> {
		this.board.onEvent = config.onTeamEvent;
		return [
			...this.board.tools("coordinator"),
			createGoalTool({
				name: "goal_status",
				description:
					"Read the exact roster, current reports, messages, published paths and remaining assignments.",
				inputSchema: z.object({}),
				execute: async () => ({
					remainingAssignments: Math.max(
						0,
						this.plan.maxAssignments - this.state.assignments,
					),
					outcome: this.state.outcome,
					board: this.board.snapshot(),
					integrationBranch: this.state.integrationBranch,
					integrations: this.state.integrations.slice(-32),
					members: this.plan.roles.map(({ id }) => ({
						id,
						branch: this.branch(id),
						integratedCommit: this.state.members[id].integratedCommit,
						boardTaskId: this.state.members[id].boardTaskId,
						label: this.getSessionActor(this.state.members[id].sessionId)
							?.label,
						status: this.state.members[id].status,
						report: this.state.members[id].report,
						pendingMessages: this.messages(id).length,
					})),
					mail: this.messages("coordinator"),
					artifacts: this.state.artifacts.slice(-32).map((item) => ({
						...item,
						path: join(this.artifacts, item.path),
					})),
				}),
			}),
			createGoalTool({
				name: "goal_ack",
				description: "Acknowledge coordinator messages after acting on them.",
				inputSchema: z.object({ ids: z.array(z.string().uuid()).max(12) }),
				execute: async ({ ids }) => {
					for (const msg of this.messages("coordinator")) {
						if (ids.includes(msg.id)) msg.delivered = true;
					}
					this.save();
					return { acknowledged: true };
				},
			}),
			this.messageTool("coordinator"),
			createGoalTool({
				name: "goal_assign",
				description:
					"Wake one named role, deliver its messages, wait for its report. Pass taskId for tracked work: checks the card owner/dependencies and starts it at dispatch. Reuses its conversation. Optionally choose a unique TUI label of up to 8 characters. By default refresh the clean role worktree from central. Set refresh=false to preserve unfinished work or resolve conflicts. Interrupted tracked work is marked blocked, not completed.",
				inputSchema: z.object({
					role: roleId,
					task: note,
					taskId: z.string().min(1).optional(),
					refresh: z.boolean().optional(),
					label: actorLabel.optional(),
				}),
				timeoutMs: 60 * 60 * 1000,
				execute: async (input, ctx) => {
					const role = this.plan.roles.find(({ id }) => id === input.role);
					if (!role) throw new Error(`Unknown role: ${input.role}`);
					return await this.assign(
						core,
						config,
						role,
						input.task,
						input.refresh !== false,
						ctx.signal,
						input.label,
						input.taskId,
					);
				},
			}),
			createGoalTool({
				name: "goal_finish",
				description:
					"Close the current goal run. Include concrete verification evidence for done, or the next required action for blocked.",
				inputSchema: z.object({
					status: z.enum(["done", "blocked"]),
					evidence: note,
				}),
				lifecycle: { completesRun: true },
				execute: async (outcome) => {
					if (this.running.size)
						throw new Error("Wait for assigned roles before closing the goal.");
					const unfinished = this.plan.roles.filter(
						({ id }) => this.state.members[id].status !== "done",
					);
					if (outcome.status === "done" && unfinished.length) {
						throw new Error(
							`These roles still need a successful report: ${unfinished.map(({ id }) => id).join(", ")}.`,
						);
					}
					if (outcome.status === "done" && this.board.openDefects.length)
						throw new Error(
							`Resolve or explicitly disposition open defects before closing the goal: ${this.board.openDefects.map((t) => t.id).join(", ")}`,
						);
					this.state.outcome = outcome;
					this.save();
					return outcome;
				},
			}),
		];
	}

	private messageTool(from: string) {
		return createGoalTool({
			name: "goal_message",
			description:
				"Route a short handoff, question, or decision through the coordinator. Workers may message only coordinator; coordinator may message any listed role.",
			inputSchema: z.object({ to: roleId, body: note }),
			execute: async ({ to, body }) => this.sendMessage(from, to, body),
		});
	}

	private workerTools(
		role: string,
		checkout: string,
		report: (next: { status: "done" | "blocked"; summary: string }) => void,
	): NonNullable<Config["extraTools"]> {
		return [
			...this.board.tools(role),
			this.messageTool(role),
			createGoalTool({
				name: "goal_integrate",
				description:
					"Commit explicitly named files in your role worktree, merge the latest central commit into your branch, then merge your branch into the central checkout. Resolve any conflicts in your own worktree and retry. Use empty paths if already committed. Report the returned integrated commit for review.",
				inputSchema: z.object({
					paths: z.array(z.string().min(1).max(500)).max(200).default([]),
					summary: note,
				}),
				execute: async ({ paths, summary }) => {
					const result = await integrateCheckout(
						this.repo,
						checkout,
						this.state.integrationBranch!,
						this.branch(role),
						paths,
						summary,
					);
					this.state.members[role].integratedCommit = result.commit;
					this.state.integrations.push({ role, ...result, summary });
					this.save();
					return result;
				},
			}),
			createGoalTool({
				name: "goal_publish",
				description:
					"Publish a copy of one completed file from your checkout. Use a checkout-relative path.",
				inputSchema: z.object({
					path: z.string().min(1).max(500),
					summary: note,
				}),
				execute: async ({ path, summary }) => {
					const artifact = await publishArtifact(
						checkout,
						this.artifacts,
						role,
						path,
					);
					this.state.artifacts.push({ role, path: artifact, summary });
					this.save();
					return { path: join(this.artifacts, artifact), summary };
				},
			}),
			createGoalTool({
				name: "goal_report",
				description:
					"Finish this assignment after shutting down your private development resources and verifying they stopped. DevOps-managed shared resources may remain running for other roles. Include cleanup verification, intentionally running shared services and their lifecycle owner, coordinator-approved private-resource transfers and shutdown failures in the summary; unresolved private-resource cleanup requires blocked. For done, changes must be committed and merged into the central repository. Report role-appropriate verification, integrated commit and deliverable paths, or name the blocker for the coordinator.",
				inputSchema: z.object({
					status: z.enum(["done", "blocked"]),
					summary: note,
				}),
				lifecycle: { completesRun: true },
				execute: async (result) => {
					if (result.status === "done")
						await assertIntegrated(this.repo, checkout);
					report(result);
					return result;
				},
			}),
		];
	}

	private async assign(
		core: ClineCore,
		config: Config,
		role: GoalRole,
		task: string,
		refresh: boolean,
		signal?: AbortSignal,
		label?: string,
		boardTaskId?: string,
	) {
		if (this.running.has(role.id))
			throw new Error(`${role.id} is already working.`);
		if (this.state.assignments >= this.plan.maxAssignments)
			throw new Error(
				"Goal assignment limit reached. Report the remaining work with goal_finish.",
			);
		signal?.throwIfAborted();
		this.board.assertDispatch(boardTaskId, role.id);
		const active = this.state.members[role.id];
		if (label && !active.label) {
			const taken =
				label.toLowerCase() === "coord" ||
				Object.entries(this.state.members).some(
					([id, member]) =>
						id !== role.id &&
						[member.label, member.defaultLabel].some(
							(candidate) => candidate?.toLowerCase() === label.toLowerCase(),
						),
				);
			if (taken)
				throw new Error(
					`Choose a unique worker label. ${label} is already in use.`,
				);
			active.label = label;
		}
		const home = join(this.directory, "roles", role.id, active.checkoutId);
		const checkout = join(home, "worktree");
		const legacyCheckout = join(home, "repo");
		this.running.add(role.id);
		active.status = "working";
		active.report = undefined;
		active.boardTaskId = boardTaskId;
		this.state.assignments++;
		this.state.outcome = undefined;
		let stopRequested = false;
		let boardStarted = false;
		const abort = () => {
			stopRequested = true;
			void core.abort(active.sessionId, signal?.reason).catch(() => {});
		};
		signal?.addEventListener("abort", abort, { once: true });
		try {
			this.save();
			if (!existsSync(checkout)) {
				await prepareCheckout(this.repo, checkout, this.branch(role.id));
				active.baseline = await git(checkout, "rev-parse", "HEAD");
				this.save();
			}
			if (refresh) {
				active.baseline = await refreshCheckout(this.repo, checkout);
				this.save();
			}
			const mail = this.messages(role.id);
			const existing = this.liveSessions.get(active.sessionId);
			const prior = existing
				? undefined
				: await core.readMessages(active.sessionId);
			const turn = existing ?? {};
			delete turn.report;
			if (!existing) {
				const downloads = join(home, "downloads");
				await mkdir(downloads, { recursive: true });
				const env = await roleEnvironment(
					join(home, "tools"),
					this.artifacts,
					downloads,
				);
				const tools = this.workerTools(role.id, checkout, (next) => {
					turn.report = next;
				});
				const policies: Record<string, ToolPolicy> = {
					"*": { enabled: false },
				};
				for (const name of [
					"run_commands",
					"wait_for_process",
					"read_files",
					"search_codebase",
					"web_search",
					"load_web_page",
					"search_web_page",
					"read_web_page_content",
					...FILE_EDITOR_TOOL_NAMES,
				]) {
					if (config.toolPolicies[name]?.enabled !== false) {
						policies[name] = {
							enabled: true,
							autoApprove:
								config.toolPolicies[name]?.autoApprove ??
								config.toolPolicies["*"]?.autoApprove,
						};
					}
				}
				for (const tool of tools)
					policies[tool.name] = { enabled: true, autoApprove: true };
				for (const name of role.mcpTools) {
					if (name.includes("__") && !name.startsWith("goal_")) {
						policies[name] = {
							enabled: true,
							autoApprove:
								config.toolPolicies[name]?.autoApprove ??
								config.toolPolicies["*"]?.autoApprove,
						};
					}
				}
				const systemPrompt = `You are ${role.id} on this goal team.
Your identity and responsibilities:
${role.instructions}

Work within your assigned role and deliverable. The coordinator routes all questions, dependencies and review findings; send goal_message only to coordinator.
Environment: ${process.platform}. Worktree: ${checkout}. Role branch: ${this.branch(role.id)}. Central repository: ${this.repo}. Central branch: ${this.state.integrationBranch}.
Use absolute file paths and run commands in your worktree. Default to installing tools project-locally or in CLINE_GOAL_TOOLS; follow the architect's documented shared/system-wide setup decisions. Keep shared artifacts read-only.
Use goal_task to read/create/claim shared board items. Use goal_mission_log for task-linked evidence and fix/retest updates; notify coordinator for routing. Link bugs to versioned reproduction reports and data. Coordinator closes defect cards after verification.
Read the exact assigned inputs and revisions. Validate your deliverable with evidence appropriate to your role: source checks, product evaluation, visual inspection, experiments or software tests as applicable.
Commit completed documents, assets or code and merge your branch with goal_integrate before reporting done. Resolve merge conflicts in your own worktree. Do not edit or switch the central checkout directly.
Use goal_publish for optional evidence snapshots. Report the integrated commit, inputs reviewed, observations, remaining questions and deliverable paths with goal_report. A review may report findings without implementing fixes.
${workerResourceCleanup}
Read current repository state before work, especially after a restart. Historical instructions to use a separate clone or publish-only integration are superseded by this worktree workflow.`;
				signal?.throwIfAborted();
				await core.start({
					config: {
						providerId: config.providerId,
						modelId: config.modelId,
						apiKey: config.apiKey,
						baseUrl: config.baseUrl,
						headers: config.headers,
						providerConfig: config.providerConfig,
						knownModels: config.knownModels,
						thinking: config.thinking,
						reasoningEffort: config.reasoningEffort,
						thinkingBudgetTokens: config.thinkingBudgetTokens,
						maxTokensPerTurn: config.maxTokensPerTurn,
						temperature: config.temperature,
						compaction: config.compaction,
						execution: config.execution,
						cwd: checkout,
						workspaceRoot: checkout,
						sessionId: active.sessionId,
						systemPrompt,
						mode: "act",
						enableTools: true,
						enableSpawnAgent: false,
						enableAgentTeams: false,
						disableMcpSettingsTools: role.mcpTools.length === 0,
						mcpDownloadDirectory: downloads,
						requireCompletionTool: true,
						toolPolicies: policies,
						extraTools: tools,
						checkpoint: { enabled: false },
					},
					capabilities: {
						toolExecutors: { bash: createShellExecutor({ env }) },
					},
					toolPolicies: policies,
					initialMessages: prior ?? undefined,
					interactive: true,
					sessionMetadata: {
						goalRole: role.id,
						title: this.historyTitle(active.sessionId),
					},
				});
				this.liveSessions.set(active.sessionId, turn);
			}
			signal?.throwIfAborted();
			await core.update(active.sessionId, {
				title: this.historyTitle(active.sessionId),
			});
			if (boardTaskId) {
				this.board.startTask(boardTaskId, role.id);
				boardStarted = true;
			}
			const result = await core.send({
				sessionId: active.sessionId,
				prompt: formatUserInputBlock(
					[
						!existing && !prior?.length
							? `Project goal:\n${this.plan.objective}\nReview the current checkout before starting.`
							: undefined,
						refresh
							? `Checkout updated to ${active.baseline}. Review the changes relevant to your role.`
							: undefined,
						`Current workflow: work on role branch ${this.branch(role.id)} in ${checkout}; integrate completed changes with goal_integrate. Route questions through coordinator.`,
						existsSync(legacyCheckout)
							? `A pre-worktree clone is preserved at ${legacyCheckout}. Inspect it for unfinished work relevant to this assignment; do not blindly overwrite newer central changes with old files.`
							: undefined,
						workerResourceCleanup,
						`Assignment from coordinator: ${task}`,
						boardTaskId
							? `Board task: ${boardTaskId}. Already claimed for this dispatch. Record progress/evidence on this card; complete ordinary deliverables when review requirements are met. Notify coordinator for defect closure.`
							: undefined,
						...mail.map(({ from, body }) => `Message from ${from}: ${body}`),
					]
						.filter(Boolean)
						.join("\n\n"),
					"act",
				),
			});
			if (stopRequested || result?.finishReason === "aborted") {
				throw new Error("Role assignment was interrupted.");
			}
			const report = this.liveSessions.get(active.sessionId)?.report;
			if (result?.finishReason === "completed" && report) {
				active.status = report.status;
				active.report = report.summary;
				for (const msg of mail) msg.delivered = true;
			} else {
				active.status = "blocked";
				active.report =
					`Assignment ended without a usable report (${result?.finishReason ?? "no result"}). ${result?.text.slice(-1000) ?? ""}`.trim();
			}
		} catch (error) {
			active.status = stopRequested ? "interrupted" : "blocked";
			active.report = (
				error instanceof Error ? error.message : String(error)
			).slice(0, 1500);
		} finally {
			signal?.removeEventListener("abort", abort);
			this.running.delete(role.id);
			if (boardTaskId && boardStarted && active.status !== "done")
				this.board.blockTask(
					boardTaskId,
					role.id,
					active.report ??
						"Assignment interrupted or blocked; coordinator must route recovery.",
				);
			this.save();
		}
		return {
			role: role.id,
			taskId: boardTaskId,
			label: this.getSessionActor(active.sessionId)?.label,
			status: active.status,
			report: active.report,
			waitingForDelivery: [
				...new Set(
					this.state.mail
						.filter((message) => message.from === role.id && !message.delivered)
						.map((message) => message.to),
				),
			],
		};
	}
}
