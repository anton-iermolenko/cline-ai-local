import encodedFrames from "./klynt-frames.generated.json";

export interface KlyntFrame {
	rows: string[];
	colors: Record<string, string>;
}

interface EncodedKlyntFrames {
	schema: 1;
	name: string;
	cols: number;
	rows: number;
	frame_count: number;
	frame_ms: number;
	default_color: string;
	frames: KlyntFrame[];
}

function decodeKlyntFrames(encoded: EncodedKlyntFrames): KlyntFrame[] {
	if (encoded.schema !== 1) {
		throw new Error(`Unsupported Klynt frame schema ${encoded.schema}`);
	}
	if (encoded.frames.length !== encoded.frame_count) {
		throw new Error(`Klynt frame count ${encoded.frames.length} does not match ${encoded.frame_count}`);
	}
	for (const frame of encoded.frames) {
		if (frame.rows.length !== encoded.rows) {
			throw new Error(`Klynt frame has ${frame.rows.length} rows, expected ${encoded.rows}`);
		}
		for (const row of frame.rows) {
			if (row.length !== encoded.cols) {
				throw new Error(`Klynt frame row has ${row.length} columns, expected ${encoded.cols}`);
			}
		}
	}
	return encoded.frames;
}

const encoded = encodedFrames as unknown as EncodedKlyntFrames;

export const KLYNT_FRAMES: KlyntFrame[] = decodeKlyntFrames(encoded);
export const KLYNT_FRAME_MS = encoded.frame_ms;
export const KLYNT_DEFAULT_COLOR = encoded.default_color;
