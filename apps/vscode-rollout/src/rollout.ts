import type * as vscode from "vscode";
import type { Bundle } from "./cohort";

/**
 * Rollout flag evaluation is retired in this local build. The loader always
 * keeps its cached/legacy decision and never contacts a flag service.
 */
export async function refreshCohort(
	_context: vscode.ExtensionContext,
): Promise<void> {}

export const LOADER_DECISION_EVENT = "extension.rollout.loader_decision";

export async function reportLoaderDecision(
	_context: vscode.ExtensionContext,
	_bundle: Bundle,
	_options: {
		fallback: boolean;
		attemptedBundle?: Bundle;
		doubleFailure?: boolean;
		errorMessage?: string;
		msSinceLastActivation?: number;
		override?: "env" | "setting";
	},
): Promise<void> {}
