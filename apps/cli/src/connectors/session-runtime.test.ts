import { describe, expect, it } from "vitest";
import { isReusableConnectorSession } from "./session-runtime";

describe("isReusableConnectorSession", () => {
	it("rejects missing and terminal sessions", () => {
		expect(isReusableConnectorSession(undefined)).toBe(false);
		expect(isReusableConnectorSession({ sessionId: "" })).toBe(false);
		expect(
			isReusableConnectorSession({ sessionId: "s1", status: "completed" }),
		).toBe(false);
		expect(
			isReusableConnectorSession({ sessionId: "s1", status: "failed" }),
		).toBe(false);
		expect(
			isReusableConnectorSession({ sessionId: "s1", status: "aborted" }),
		).toBe(false);
		expect(
			isReusableConnectorSession({ sessionId: "s1", status: "cancelled" }),
		).toBe(false);
	});

	it("accepts live and status-omitted sessions", () => {
		expect(
			isReusableConnectorSession({ sessionId: "s1", status: "running" }),
		).toBe(true);
		expect(
			isReusableConnectorSession({ sessionId: "s1", status: "idle" }),
		).toBe(true);
		expect(isReusableConnectorSession({ sessionId: "s1" })).toBe(true);
	});
});
