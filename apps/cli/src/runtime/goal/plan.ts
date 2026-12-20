import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";

export const roleId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);

const planHeader = z.strictObject({
	maxAssignments: z.number().int().min(1).max(1000).default(24),
	coordinator: z.string().trim().max(2000).optional(),
	roles: z
		.array(
			z.strictObject({
				id: roleId.refine(
					(id) => id !== "coordinator" && !Object.hasOwn(Object.prototype, id),
				),
				instructions: z.string().trim().min(1).max(2500),
				mcpTools: z.array(z.string().regex(/^[a-zA-Z0-9_-]+$/)).default([]),
			}),
		)
		.min(1)
		.max(16),
});

export type GoalRole = z.infer<typeof planHeader>["roles"][number];
export type GoalPlan = z.infer<typeof planHeader> & { objective: string };

export function parseGoalPlan(markdown: string): GoalPlan {
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(
		markdown.replace(/^\uFEFF/, ""),
	);
	if (!match)
		throw new Error("The goal file needs YAML front matter with a roles list.");
	const header = planHeader.parse(parse(match[1], { maxAliasCount: 0 }));
	const objective = match[2].trim();
	if (!objective || objective.length > 16000) {
		throw new Error(
			"Write the goal and acceptance criteria in the Markdown body (1–16000 characters).",
		);
	}
	if (new Set(header.roles.map(({ id }) => id)).size !== header.roles.length) {
		throw new Error("Each goal role needs a unique id.");
	}
	return { ...header, objective };
}

export async function readGoalPlan(path: string): Promise<GoalPlan> {
	return parseGoalPlan(await readFile(path, "utf8"));
}
