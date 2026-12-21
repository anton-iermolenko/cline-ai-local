# Goal teams in Cline AI Local

Use a Markdown goal file to define the result, acceptance criteria, coordinator
instructions and exact worker roster. Start in Act mode with `/goal goal.md`, or
run `cline --goal goal.md --tui`. Quote paths containing spaces. The current chat
switches to the saved goal coordinator; the previous chat remains in History.
Use `/clear` to return to a regular chat.

## Roles and context

Workers and coordinator use their role identity and responsibilities as the
base system prompt. Goal sessions do not automatically inject the coding Act
prompt. Act remains the execution mode for tool access. Each worker is a full,
persistent Cline session with the configured model and normal session compaction.
Configured global/project rules still load. Validation is appropriate to the
role: sources and product evaluations, rendered design comparisons, architecture
experiments or software tests as applicable.

Use the same project folder and goal file to resume. `--restart-role frontend`
starts a new conversation for that role while retaining its worktree and tools.
Edit the goal file between launches; keep it as a consolidated current brief.
User chat steering is saved in conversation history, not automatically written
back into the file. Record durable scope changes in the goal and route them to
affected roles. `maxAssignments` accepts 1–1000 and counts delegated assignments
including corrections; raise it explicitly when more work is authorized.

## One repository and a worktree per role

Cline adds the launch folder's `.cline-goals/` directory to the project's
`.gitignore` before creating linked worktrees. Commit the goal and ignore setup
in the central checkout before workers integrate. Each role gets a branch and
worktree under `.cline-goals/<goal>/roles/<id>/<checkout>/worktree`, plus separate
tool/cache and MCP-download directories. All worktrees share the same Git history.
New worktrees start from committed project code, not uncommitted project files.

Assignments refresh clean worktrees from the latest central commit by default.
Set `refresh: false` to let an author recover uncommitted work or resolve an
interrupted merge. Branches remain attached. Dirty work is never reset away.

Workers commit and merge their own documents, assets and code with
`goal_integrate`, naming the changed files and a commit summary. An already
committed changeset can use an empty paths list. Integration is serialized: the
worker first merges the current central commit into its branch, then its branch
is fast-forwarded into the central checkout. Conflicts remain in the author's
worktree for that author to resolve and retry. A dirty central checkout or a
changed central branch blocks integration rather than overwriting user work.
The central branch is the branch on which the goal was opened; it need not be
named main. Integration does not push to a remote.

`goal_report` with done is accepted only when the role worktree is clean and its
committed HEAD is integrated centrally. Read-only reviews can finish without a
new commit. `goal_publish` remains available for optional immutable-by-convention
file snapshots; it does not merge or apply anything. Tool/environment isolation
is organizational: roles share the process's filesystem permissions.

Older goal state migrates to linked worktrees while preserving existing session
IDs and legacy clone directories. Prior completion reports are cleared so the
new workflow is reviewed. Legacy work is not blindly copied over newer central
files; the next assignment identifies the preserved clone for targeted recovery.

## Coordinator-routed review

Workers send questions, handoffs and findings only to coordinator with
`goal_message`. Coordinator routes inputs and assigns a reviewer with
`goal_assign`, including exact document paths and integrated commits. A message
alone does not wake a worker. Reassign the author for corrections, then repeat
affected reviews. `goal_status` lists role states, reports, integrated commits,
recent integrations, messages and published snapshots.

For example, product reviews market research, UX and visual design; architect
reviews developer changes against agreed contracts; tester reviews developer
behavior and checks the integrated solution when engineering is ready. The
coordinator checks progress and evidence rather than copying files or performing
worker merges. Close with `goal_finish` only after required roles report success
and the coordinator records verification evidence. The model remains responsible
for judging whether evidence satisfies acceptance; successful tool calls alone
are not proof.

## Shared work and defect board

Goal sessions reuse the SDK's AgentTeamsRuntime board and native team task/log
tool implementations as `goal_task` and `goal_mission_log`. This does not start
another team of agents. All roles share task IDs, owners, dependency checks,
statuses and evidence history while retaining full goal sessions and compaction.
The board persists in `.cline-goals/<goal>/board.json` and has a generated
`board.md` view; `goal_status` returns these paths and a bounded snapshot. Use the
tools to update it, rather than editing either generated runtime file.

Use [FEATURE], [BUG], [FIX] and [REVIEW] title prefixes. Task descriptions link
requirements and versioned evidence; keep large reproduction data in the Git
checkout. Coordinator routes work by task ID. Authors log integrated fix commits
and reproduction/seed revisions; testers log retest evidence. Only coordinator
can complete [BUG]/[DEFECT] cards, after verification or explicit disposition.
`goal_finish` refuses done while defect cards remain open. Native board statuses
are pending, in_progress, blocked and completed; record "ready for retest" or
other phase details in the task-linked mission log and block reason.

Creating a card with an assignee queues ownership with status pending. Supply
`dependsOn` as actual task IDs, or an explicit empty array for independent work;
text in a description or block reason does not enforce dependencies. Coordinator
can repair existing cards with `goal_task` action `update`, a `taskId` and `reason`:
change `assignee` (null clears it), replace `dependsOn`, or set `status: pending`.
Unknown dependencies, cycles and unknown owners are rejected before changes.

Pass the board `taskId` to `goal_assign` for tracked work. Cline checks ownership
and dependencies before dispatch, claims the card when the worker runs, and marks
unfinished interrupted work blocked. Unresolved dependencies prevent claim,
dispatch and completion. A role with unfinished owned cards must supply taskId.
A board owner is not evidence that a role is running;
check role states through `goal_status`. Resume interrupted work in the same role
with `refresh: false` when the worktree has unfinished changes. Its conversation
and files are retained.

Keep defect reports under `qa/defects/` with the board ID, requirement/feature and
test case/run IDs, severity/priority, tested commit/environment, reproduction
steps, expected/actual results, fixture/seed references and evidence paths. Use
minimal versioned reproduction fixtures and setup commands rather than database
dumps. Preserve original findings when adding fix and verification evidence.
Start from the [defect report template](goal-defect.example.md).
Reports and fixtures are committed and merged by their author as normal goal
deliverables. The board persists outside Git in goal runtime state, like session
state; it links these reviewable Git records rather than replacing them.

## Tools and deployment environments

Commands run in the current environment, including a code-server container.
Default to installing tools project-locally or in the role's tool directory;
Python projects should use a virtual environment. Normal shell/MCP approvals follow startup
policy; use `--auto-approve false` to request approvals.

Before completing an assignment or handing control back, workers must gracefully
stop their private dev/preview servers, watchers, background builds/tests,
automation browsers and database/container instances, using bounded commands,
and verify shutdown. Record exact process/service identities and restart commands
when starting resources. Preserve project files, database data and evidence.
Never use broad process-name kills or stop other roles' work, the editor, Cline
or its Hub. Leaving a private resource running requires explicit coordinator
approval and a recorded transfer with its next owner and stop/restart commands.

DevOps is authorized to provision shared resources for other roles and keep them
running across assignment handoffs. Document their purpose, identity, endpoints,
consumers, lifecycle owner and stop/restart commands for coordinator and consumers.
DevOps retains ownership until explicitly transferred and coordinates shutdown
when consumers no longer need the service. Other roles leave shared resources
running and clean up their own private clients and processes.

Include private-resource cleanup verification, intentionally running shared
services and their owners, approved transfers and failures in `goal_report`;
unresolved private-resource cleanup requires blocked. The coordinator checks this
before accepting completion. These actor instructions are repeated on every
assignment, including resumed workers.

The architect may choose shared/system-wide dependencies and records the version,
location, setup commands and rationale in the architecture decision log. For a
PostgreSQL project, evaluate a shared instance with a restricted login and separate
database per data-using role and preview, versus private instances for independent
versions, configuration or lifecycle. Restrict cross-database access explicitly;
shared resources and superuser actions remain shared. Version migrations, seeds
and setup commands so roles reproduce their own data without database dumps.

List exact already-configured MCP tool names under each role's `mcpTools`, such
as `research__search`. Other MCP tools remain disabled for that role. The
configured SearXNG plugin can supply `web_search`; page tools remain built in.
Persist the project and ordinary Cline config/session data across container
replacement. Specify the local deployment target and access in the goal file.

Start from the [website team example](goal-team.example.md) and remove roles you
do not need.
