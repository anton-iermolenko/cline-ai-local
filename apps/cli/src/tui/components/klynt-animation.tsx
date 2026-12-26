import { useEffect, useState } from "react";
import { KLYNT_DEFAULT_COLOR, KLYNT_FRAME_MS, KLYNT_FRAMES, type KlyntFrame } from "./klynt-frames";

function isInteractiveAnimation(): boolean {
	return process.stdout.isTTY === true && !process.env.NO_COLOR;
}

interface ColorSegment {
	text: string;
	fg: string;
}

function buildRowSegments(
	row: string,
	rowIdx: number,
	colors: Record<string, string>,
	defaultColor: string,
): ColorSegment[] {
	const segments: ColorSegment[] = [];
	let currentFg = defaultColor;
	let currentText = "";

	for (let col = 0; col < row.length; col++) {
		const key = `${col},${rowIdx}`;
		const fg = colors[key] ?? defaultColor;
		if (fg !== currentFg) {
			if (currentText) segments.push({ text: currentText, fg: currentFg });
			currentFg = fg;
			currentText = row[col] ?? "";
		} else {
			currentText += row[col] ?? "";
		}
	}
	if (currentText) segments.push({ text: currentText, fg: currentFg });
	return segments;
}

function KlyntFrameView(props: { frame: KlyntFrame; defaultColor: string }) {
	const { frame, defaultColor } = props;
	return (
		<box flexDirection="column">
			{frame.rows.map((row, rowIdx) => {
				const segments = buildRowSegments(row, rowIdx, frame.colors, defaultColor);
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: static animation frame with fixed row order
					<text key={`row-${rowIdx}`}>
						{segments.map((seg, j) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: static animation frame with fixed row order
							<span key={`seg-${rowIdx}-${j}`} fg={seg.fg}>
								{seg.text}
							</span>
						))}
					</text>
				);
			})}
		</box>
	);
}

export function KlyntAnimation(props: { defaultColor?: string }) {
	const [frameIndex, setFrameIndex] = useState(0);

	useEffect(() => {
		if (!isInteractiveAnimation()) return;
		const interval = setInterval(() => {
			setFrameIndex((current) => (current + 1) % KLYNT_FRAMES.length);
		}, KLYNT_FRAME_MS);
		return () => clearInterval(interval);
	}, []);

	const frame = KLYNT_FRAMES[frameIndex] ?? KLYNT_FRAMES[0];
	if (!frame) return null;

	return (
		<box flexDirection="column" alignItems="center" width="100%">
			<KlyntFrameView frame={frame} defaultColor={props.defaultColor ?? KLYNT_DEFAULT_COLOR} />
		</box>
	);
}
