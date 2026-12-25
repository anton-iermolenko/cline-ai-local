"use client";

import type { AgendaTaskRecord } from "@cline/shared";
import {
	AgentConversationLayout,
	type AgentQuickAction,
	AgentQuickActions,
	AgentWelcomeHero,
} from "@cline/ui";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgendaTaskReviewDialog } from "@/components/agenda-task-review-dialog";
import { useWorkspace } from "@/contexts/workspace-context";
import { isAgendaTaskExpired, useAgendaTasks } from "@/hooks/use-agenda-tasks";
import { AGENDA_UI_ENABLED } from "@/lib/feature-flags";
import type { WorkIn } from "@/lib/work-in-selection";
import { WelcomeWorkspaceControls } from "./welcome-workspace-controls";

export function WelcomeScreen({
	active,
	body,
	composer,
	notice,
	environmentSelector,
	gitBranch,
	onListGitBranches,
	onSwitchGitBranch,
	workIn,
	onWorkInChange,
	onOpenSession,
	terminalToggle,
	bottomInset = 0,
}: {
	active: boolean;
	body: ReactNode;
	composer: ReactNode;
	/** Rendered above the composer on the welcome state (e.g. setup notice). */
	notice?: ReactNode;
	/** Branch name, "no-git" for a non-repo folder, null while discovery is pending. */
	gitBranch: string | null;
	environmentSelector: ReactNode;
	onListGitBranches: () => Promise<{ current: string; branches: string[] }>;
	onSwitchGitBranch: (branch: string) => Promise<boolean>;
	workIn?: WorkIn;
	onWorkInChange?: (next: WorkIn) => void;
	onOpenSession?: (sessionId: string) => void | Promise<void>;
	/** Rendered at the end of the workspace controls row. */
	terminalToggle?: ReactNode;
	/** Height taken from the pane below (the terminal drawer). */
	bottomInset?: number;
}) {
	// The welcome column pads the hero from the top of the window, so a drawer
	// opening underneath pushes the composer below the fold; bring it back.
	const composerRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const composer = composerRef.current;
		if (!active || bottomInset <= 0 || !composer) return;
		// Observing the composer (fires once on observe) covers both the
		// initial mount and later layout settling, e.g. the setup notice or
		// workspace controls arriving after the first paint.
		const observer = new ResizeObserver(() => {
			composer.scrollIntoView({ block: "end" });
		});
		observer.observe(composer);
		return () => observer.disconnect();
	}, [active, bottomInset]);
	const {
		workspaceRoot,
		workspaces,
		refreshWorkspaces,
		switchWorkspace,
		pickWorkspaceDirectory,
		selectChat,
	} = useWorkspace();

	const agenda = useAgendaTasks(
		{
			scope: "workspace",
			workspaceRoot,
			types: ["suggestion", "reminder", "follow-up"],
			statuses: ["pending_approval", "approved", "in_progress", "failed"],
			limit: 8,
		},
		AGENDA_UI_ENABLED && active && workspaceRoot.trim().length > 0,
	);
	const [runningTaskId, setRunningTaskId] = useState<string | null>(null);
	const [reviewTask, setReviewTask] = useState<AgendaTaskRecord | null>(null);
	const quickActionTasks = useMemo(
		() => agenda.tasks.filter((task) => !isAgendaTaskExpired(task)).slice(0, 4),
		[agenda.tasks],
	);
	const actions = useMemo<AgentQuickAction[]>(
		() =>
			quickActionTasks.map((task) => ({
				id: task.taskId,
				label: task.title,
				description:
					task.description ||
					`${task.type === "follow-up" ? "Follow-up" : task.type === "reminder" ? "Reminder" : "Suggestion"} · P${task.priority}`,
				value: task.instructions,
			})),
		[quickActionTasks],
	);

	const handleTaskAction = useCallback(
		async (task: AgendaTaskRecord) => {
			setRunningTaskId(task.taskId);
			try {
				if (task.status === "in_progress" && task.lastSessionId) {
					await onOpenSession?.(task.lastSessionId);
					return;
				}
				let runnable = task;
				if (runnable.status === "pending_approval") {
					runnable = await agenda.approveTask(runnable);
				}
				if (runnable.status === "in_progress" && runnable.lastSessionId) {
					await onOpenSession?.(runnable.lastSessionId);
					return;
				}
				if (runnable.status === "approved" || runnable.status === "failed") {
					const started = await agenda.runTask(runnable);
					if (started.lastSessionId) {
						await onOpenSession?.(started.lastSessionId);
					}
				}
			} catch {
				// useAgendaTasks renders the command failure with the quick actions.
			} finally {
				setRunningTaskId(null);
			}
		},
		[agenda.approveTask, agenda.runTask, onOpenSession],
	);

	useEffect(() => {
		if (active) void refreshWorkspaces();
	}, [active, refreshWorkspaces]);

	return (
		<AgentConversationLayout
			welcome={active}
			body={body}
			bodyClassName="cline-view-enter"
			composer={<div ref={composerRef}>{composer}</div>}
			notice={notice}
			welcomeHeader={
				<div className="cline-view-enter">
					<h1 className="sr-only">What would you like to build?</h1>
					<AgentWelcomeHero />

					<div className="mt-11 flex min-w-0 items-center gap-2">
						{environmentSelector}
						<WelcomeWorkspaceControls
							currentBranch={gitBranch}
							onListGitBranches={onListGitBranches}
							onPickWorkspaceDirectory={pickWorkspaceDirectory}
							onRefreshWorkspaces={refreshWorkspaces}
							onSelectChat={selectChat}
							onSwitchGitBranch={onSwitchGitBranch}
							onSwitchWorkspace={switchWorkspace}
							onWorkInChange={onWorkInChange}
							workIn={workIn}
							workspaceRoot={workspaceRoot}
							workspaces={workspaces}
						/>
						{terminalToggle ? (
							<div className="ml-auto shrink-0">{terminalToggle}</div>
						) : null}
					</div>
				</div>
			}
			welcomeFooter={
				<>
					{active && AGENDA_UI_ENABLED ? (
						<>
							<AgentQuickActions
								actions={actions}
								className="cline-view-enter mt-11"
								disabled={runningTaskId !== null}
								onSelect={(action) => {
									const task = quickActionTasks.find(
										(candidate) => candidate.taskId === action.id,
									);
									if (!task) return;
									if (task.status === "pending_approval") {
										setReviewTask(task);
									} else {
										void handleTaskAction(task);
									}
								}}
							/>
							<AgendaTaskReviewDialog
								confirmLabel="Approve and start"
								onConfirm={async (task) => {
									await handleTaskAction(task);
									setReviewTask(null);
								}}
								onOpenChange={(open) => {
									if (!open) setReviewTask(null);
								}}
								open={reviewTask !== null}
								pending={runningTaskId === reviewTask?.taskId}
								task={reviewTask}
							/>
							{agenda.error ? (
								<p className="mt-2 text-xs text-destructive" role="alert">
									{agenda.error}
								</p>
							) : null}
						</>
					) : null}
				</>
			}
		/>
	);
}
