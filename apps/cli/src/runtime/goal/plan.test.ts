import { expect, test } from "vitest";
import { parseGoalPlan } from "./plan";

const goal = `---
roles:
  - id: frontend
    instructions: Build the UI.
  - id: backend
    instructions: Implement the API.
---
# Goal
Build the site and verify signup.
`;

test("takes the exact roster from Markdown", () => {
	const plan = parseGoalPlan(goal);
	expect(plan.roles.map(({ id }) => id)).toEqual(["frontend", "backend"]);
	expect(plan.maxAssignments).toBe(24);
	expect(plan.objective).toContain("verify signup");
});

test("rejects duplicate and reserved role IDs", () => {
	expect(() =>
		parseGoalPlan(goal.replace("id: backend", "id: frontend")),
	).toThrow(/unique id/);
	expect(() =>
		parseGoalPlan(goal.replace("id: backend", "id: coordinator")),
	).toThrow();
	expect(() =>
		parseGoalPlan(goal.replace("id: backend", "id: constructor")),
	).toThrow();
});
