import { describe, expect, it } from "vitest";
import { KLYNT_DEFAULT_COLOR, KLYNT_FRAMES, KLYNT_FRAME_MS } from "./klynt-frames";
import { KLYNT_CREDIT, KLYNT_REPOSITORY_URL, KLYNT_SPLASH_STATIC, KLYNT_TAGLINE } from "./klynt-splash-static";

describe("Klynt splash animation", () => {
	it("decodes the 12-frame 28x12 ember animation", () => {
		expect(KLYNT_FRAMES).toHaveLength(12);
		expect(KLYNT_FRAME_MS).toBe(90);
		expect(KLYNT_DEFAULT_COLOR).toBe("#FF7A3D");
		for (const frame of KLYNT_FRAMES) {
			expect(frame.rows).toHaveLength(12);
			for (const row of frame.rows) expect(row).toHaveLength(28);
		}
		const colors = KLYNT_FRAMES.flatMap((frame) => Object.values(frame.colors).map((color) => color.toLowerCase()));
		expect(colors).toContain("#fff4e6");
		expect(colors).toContain("#ff793d");
	});

	it("provides Klynt tagline, owner repository and credit for help surfaces", () => {
		expect(KLYNT_TAGLINE).toBe("Klynt — local-first coding agent");
		expect(KLYNT_REPOSITORY_URL).toBe("https://github.com/anton-iermolenko/klynt-ai-local");
		expect(KLYNT_CREDIT).toMatch(/originally created by Cline Bot Inc\. and contributors/);
		expect(KLYNT_SPLASH_STATIC).toContain("█");
	});
});
