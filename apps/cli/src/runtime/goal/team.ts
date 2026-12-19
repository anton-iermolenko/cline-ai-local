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
import { resolveSystemPrompt } from "../prompt";
import { type GoalPlan, type GoalRole, readGoalPlan, roleId } from "./plan";
import {
	excludeGoalDirectory,
	git,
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
});
const stateSchema = z.object({
	version: z.literal(1),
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
						coordinatorSessionId: createSessionId(),
						members: {},
						mail: [],
						assignments: 0,
						artifacts: [],
					};
			for (const role of plan.roles) {
				state.members[role.id] ??= member();
				const current = state.members[role.id];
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

	get prompt(): string {
		return [
			"Coordinate this goal. Call goal_status first. Use only the listed roles and keep each focused on its own deliverable.",
			"When a role is done, check its evidence, route messages, and wake the next role. Wake the same role for corrections.",
			"Integrate published files deliberately. Verify the result against the acceptance criteria before goal_finish. If blocked, say what is needed.",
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
		return [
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
					members: this.plan.roles.map(({ id }) => ({
						id,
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
					"Wake one named role, deliver its messages, wait for its report. Reuses its conversation. Optionally choose a unique TUI label of up to 8 characters, like market1. The first label stays with the worker session. Set refresh only to update a clean checkout to the coordinator's current commit.",
				inputSchema: z.object({
					role: roleId,
					task: note,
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
						input.refresh === true,
						ctx.signal,
						input.label,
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
				"Send a short handoff, question, or decision to a named role or coordinator. The coordinator wakes the recipient.",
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
			this.messageTool(role),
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
					"Finish this assignment. Report what you verified and which artifacts others need, or name the blocker and who can help.",
				inputSchema: z.object({
					status: z.enum(["done", "blocked"]),
					summary: note,
				}),
				lifecycle: { completesRun: true },
				execute: async (result) => {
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
	) {
		if (this.running.has(role.id))
			throw new Error(`${role.id} is already working.`);
		if (this.state.assignments >= this.plan.maxAssignments)
			throw new Error(
				"Goal assignment limit reached. Report the remaining work with goal_finish.",
			);
		signal?.throwIfAborted();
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
		const checkout = join(home, "repo");
		this.running.add(role.id);
		active.status = "working";
		active.report = undefined;
		this.state.assignments++;
		this.state.outcome = undefined;
		let stopRequested = false;
		const abort = () => {
			stopRequested = true;
			void core.abort(active.sessionId, signal?.reason).catch(() => {});
		};
		signal?.addEventListener("abort", abort, { once: true });
		try {
			this.save();
			if (!active.baseline) {
				if (existsSync(checkout)) {
					// Preserve the unfinished clone and use a new checkout next time.
					active.checkoutId = randomUUID();
					throw new Error(
						"Recovered an incomplete checkout. Wake this role again to create a clean checkout.",
					);
				}
				await prepareCheckout(this.repo, checkout);
				active.baseline = await git(checkout, "rev-parse", "HEAD");
				this.save();
			}
			if (refresh) {
				active.baseline = await refreshCheckout(
					this.repo,
					checkout,
					active.baseline,
				);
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
				const systemPrompt = await resolveSystemPrompt({
					cwd: checkout,
					providerId: config.providerId,
					mode: "act",
					rules: `You are ${role.id} on the goal team. ${role.instructions}
Work in your own checkout: ${checkout}
Install tools project-locally or in CLINE_GOAL_TOOLS. Keep shared artifacts read-only.
Coordinate via goal_message. Work only on your assigned deliverable. Publish finished files and end with goal_report.
Read relevant state before editing, especially after a restart. Use tests and report observed evidence.`,
				});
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
						`Assignment from coordinator: ${task}`,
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
			this.save();
		}
		return {
			role: role.id,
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
