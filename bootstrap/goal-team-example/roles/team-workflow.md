# Shared goal workflow

Read this workflow with your own role definition, including after instruction
changes. It contains the team-wide operating rules; specialist responsibilities
remain in the individual role files.

## Assignments and boundaries

- Coordinator interprets owner intake and supplies each worker one coherent
  outcome, relevant requirements, input revisions, constraints and observable
  acceptance. Workers follow that assignment; ask coordinator for missing context
  instead of interpreting the whole intake as a work queue.
- Keep unrelated outcomes in separate assignments, even for the same owner.
  Combine only when separation would break a tightly coupled implementation or
  verification step, recording the reason. A shared owner or release is insufficient.
- Route questions, handoffs and findings through coordinator with `goal_message`.
  Messages do not wake roles; coordinator routes the next assignment or review.
- Product manager owns `PRODUCT-ROADMAP.md`; architect owns `ARCHITECTURE.md`.
  Treat accepted history as the baseline, not pending work. Keep living documents
  consistent with current decisions, with assumptions and deferred scope visible.
- Distinguish proposed, agreed, implemented, verified and accepted work. Record
  input revisions, reviewer, observations and evidence. Surface gaps at the first
  useful review; a finished document or merged commit is not itself acceptance.

## Integration and resumption

Reuse this project's goal identity, board, conversations, branches and accepted work.
Do not reset runtime snapshots or rename the goal file to restart. Preserve dirty
files and interrupted commits; refresh clean worktrees normally and use
`refresh=false` when recovering unfinished worktree changes.

Workers own their commits, merges and conflict resolution through `goal_integrate`;
report exact integrated revisions and relevant evidence. Coordinator organizes
reviews rather than copying files or merging on workers' behalf. Its accepted-ask
administrative commit is defined in [coordinator instructions](coordinator.md).

## Board and defects

Use `goal_task` and `goal_mission_log`; do not edit generated board/state files.
`goal_status` returns their paths and current records. Keep requirements and
detailed evidence in Git, linked from cards; the board owns status and ownership.

- Prefix cards [FEATURE], [BUG], [FIX] or [REVIEW], with feature IDs and input
  revisions. Owned cards start pending. Supply real `dependsOn` IDs or explicit
  `[]`; prose does not enforce dependencies. Dispatch tracked work with `taskId`.
- Coordinator may change owner/dependencies or requeue a card through
  `action=update` with `taskId` and a reason. Resume interrupted work in its
  existing role/task.
- Anyone may raise a defect. Link `qa/defects/<unique-slug>.md`, starting from
  `qa/defects/TEMPLATE.md`, and record the returned board ID. Preserve original
  findings; supply exact reproduction steps, expected/actual behavior, impact,
  candidate/environment, minimal versioned fixtures and evidence.
- Coordinator triages; author logs integrated fix revisions; tester owns
  reproduction, independent retest and affected regression evidence. Only
  coordinator closes defects after verification or an explicit disposition
  agreed with product manager/architect as appropriate. Reclaim completed defects
  to reopen them. Open defects block goal completion.
- Native states are pending, in_progress, blocked and completed. Record phases
  such as ready-for-retest in the task-linked mission log or block reason.

## Environment and handoffs

Work in the existing code-server project. Verify available tooling and configured
research access; on later runs, reuse suitable project tools after checking them.

Default to dependencies installed from manifests/lockfiles in your own worktree
and a local Python environment when appropriate. Put role-specific CLI/browser
tools in `CLINE_GOAL_TOOLS`; use supplied per-role caches and download directories.
Do not depend on another role's private installation. Follow architect-recorded
shared/system-wide setup and consult `SHARED-RESOURCES.md` when services exist.

Version manifests, locks, setup commands, migrations, seeds and fixtures. Recreate
data through committed definitions rather than exchanging live databases or dumps.
Keep test resets isolated from other roles and preview data. Record schema/fixture
revisions in verification evidence. Keep dependencies, caches, credentials and
mutable runtime data outside Git. Deployment verifies fresh setup from committed
inputs and the agreed architecture.

## Resource cleanup and handoff

Before reporting completion or interruption, stop task-only processes and services,
remove disposable scratch/test state and release temporary allocations that have
no remaining purpose. Preserve unfinished work, useful evidence and resources
needed by another role; do not stop a shared service on your own.

Include a resource inventory in the report: what was removed, what remains and why,
service/PID or endpoint, working/data paths, owner, credential-file location (never
secret values), lifecycle/cleanup commands and any next consumer. Explicitly report
when nothing remains. Record durable shared resources in `SHARED-RESOURCES.md`.

Coordinator decides whether remaining resources are dropped or transferred. An
explicit handoff identifies the next owner, endpoint/state, access and cleanup
responsibility; the receiving role verifies availability before relying on it.
Update the board/runbook with the decision. Shop cleanup must leave the shared
PostgreSQL cluster running; changes to shared infrastructure need separate authority.

## Shared readiness dimensions

Assess functional completeness, robustness and error/empty states, data integrity,
security and privacy honesty, accessibility, performance and asset weight, content
accuracy, admin operability, documentation/runbooks and responsive/visual quality.
Product manager owns product acceptance, architect technical adequacy and tester
observed verification evidence. Detailed test-catalog and execution-pack rules
belong to [tester](tester.md).
