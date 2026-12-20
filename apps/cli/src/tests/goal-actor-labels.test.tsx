// @jsxImportSource @opentui/react
import { afterEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import { ChatMessageList } from "../tui/components/chat-message-list";

const renderers: { destroy: () => void }[] = [];
afterEach(async () => {
	await act(async () => {
		for (const renderer of renderers.splice(0)) renderer.destroy();
	});
});

test("keeps actor labels on the message, tool-call and thinking rows", async () => {
	const ui = await testRender(
		<ChatMessageList
			entries={[
				{
					kind: "assistant_text",
					text: "Scope accepted",
					streaming: false,
					actorLabel: "product",
				},
				{
					kind: "tool_call",
					toolName: "read_files",
					inputSummary: "/tmp/review.md",
					streaming: false,
					actorLabel: "worker1",
				},
			]}
			isStreaming
			streamingActorLabel="design"
		/>,
		{ width: 100, height: 22 },
	);
	renderers.push(ui.renderer);
	await ui.waitForFrame(
		(frame) => frame.includes("Scope accepted") && frame.includes("Thinking"),
	);
	const frame = ui.captureCharFrame();
	expect(frame).toMatch(/\[product\][^\n]*Scope accepted/);
	expect(frame).toMatch(/\[worker1\][^\n]*Read/i);
	expect(frame).toMatch(/\[design\][^\n]*Thinking/);
});
