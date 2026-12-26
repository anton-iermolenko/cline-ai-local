import { describe, expect, it } from "vitest";
import { resolveProviderRequestHeaders } from "./request-headers";

describe("resolveProviderRequestHeaders", () => {
	it("returns undefined when no custom header layers are configured", () => {
		expect(
			resolveProviderRequestHeaders({
				providerId: "openai-compatible",
				sessionId: "sess-plain",
				defaultSource: "cli",
				coreVersion: "0.2.0",
			}),
		).toBeUndefined();
	});

	it("preserves precedence between stored, config, and session header layers", () => {
		expect(
			resolveProviderRequestHeaders({
				providerId: "openai-compatible",
				sessionId: "sess-plain",
				defaultSource: "cli",
				coreVersion: "0.2.0",
				headers: {
					stored: { "x-stored": "stored" },
					config: { "x-config": "config" },
				},
			}),
		).toEqual({ "x-config": "config" });

		expect(
			resolveProviderRequestHeaders({
				providerId: "openai-compatible",
				sessionId: "sess-plain",
				defaultSource: "cli",
				coreVersion: "0.2.0",
				headers: {
					stored: { "x-stored": "stored" },
					config: { "x-config": "config" },
					session: { "x-session": "session" },
				},
			}),
		).toEqual({ "x-session": "session" });

		expect(
			resolveProviderRequestHeaders({
				providerId: "openai-compatible",
				defaultSource: "cli",
				coreVersion: "0.2.0",
				headers: {
					stored: { "x-stored": "stored" },
				},
			}),
		).toEqual({ "x-stored": "stored" });
	});

	it("returns a copy so callers cannot mutate configured headers", () => {
		const stored = { "x-stored": "stored" };
		const resolved = resolveProviderRequestHeaders({
			providerId: "openai-compatible",
			defaultSource: "cli",
			coreVersion: "0.2.0",
			headers: { stored },
		});
		resolved && (resolved["x-stored"] = "changed");
		expect(stored["x-stored"]).toBe("stored");
	});
});
