# Goal teams in Cline AI Local

Use a Markdown goal file to name the team and define the result it should deliver. The coordinator is your current Cline session. The `roles` list declares the exact worker roster. Give frontend and backend separate IDs if you want separate conversations and checkouts.

From an open Cline terminal UI in Act mode, enter `/goal goal.md`. Quote a path containing spaces. This switches to the saved coordinator conversation or starts it on first use. The previous chat stays in History. Use `/clear` to leave the goal and return to a regular chat.

You can also start it from the shell.

```sh
cline --goal goal.md --tui
cline --goal goal.md
cline --goal goal.md --tui --restart-role frontend
```

Run these commands from the same folder and use the same goal file to resume. `--restart-role` starts a fresh conversation for that role and keeps its checkout, installed project tools, and published files. The role gets its starting instructions and reviews the current checkout on its next assignment. Other roles and the coordinator keep their conversations. You can edit the goal file between launches. Raise `maxAssignments` if you explicitly want to continue beyond the existing assignment budget.

The coordinator reads the goal and the roster, sends one concrete assignment at a time to each busy role, and routes messages when a recipient is ready. Roles use `goal_message` to share decisions or requests and `goal_report` to return evidence or name a blocker. The coordinator can send corrections to the same role. The run can close with a completed goal only after every requested role reports success and the coordinator records verification evidence. Decide what evidence counts in the Markdown body. A successful tool call or worker report alone does not verify acceptance criteria.

In the TUI, live transcript entries carry a short coordinator or worker label. A worker defaults to a compact role and instance label such as `market-1`. The coordinator may choose a unique label of up to eight characters on assignment, such as `market1`. A re-awakened worker keeps its label and conversation. An explicit role restart creates a new worker instance. History uses titles like `[shop][goal.md][market1]` for new and reopened goals.

The CLI creates an ignored `.cline-goals/` subfolder where you launch it. Each goal has a shared `artifacts/` directory and a `roles/<id>/` directory with a separate Git checkout, tool setup, and MCP downloads. Commands run in the current environment, including inside a code-server container. Roles share its process and filesystem permissions. Install tools into the project or the role's own tool directory. Cline configures private npm directories and Python package caches. Use a virtual environment inside the role checkout for Python dependencies.

New role checkouts start from the project's committed code. To exchange work, publish individual files or a patch with `goal_publish`, then send the recipient the returned path. Publication makes a separate copy and does not apply it to the project. The coordinator reviews and integrates changes in the project checkout. A subsequent assignment can ask Cline to refresh a clean role checkout from the updated project commit. Dirty or diverged worker checkouts are preserved so the coordinator can decide how to integrate them.

Workers run the normal shared Act prompt and full Cline sessions, using the configured model and context compaction. Tool command approvals follow the coordinator's startup policy. Use `--auto-approve false` for prompts before normal shell and MCP calls. Cline enables explicitly listed MCP tools for each role. Enter the exact tool name shown by Cline, for example `research__search`. The tool must already be configured. A worker can copy one of its verified MCP downloads into its checkout and publish that file for another role.

In code-server, keep the project directory and the ordinary Cline configuration and session data on persistent mounts to resume after replacing the container. A deployment role has whatever tools and dev endpoint access are available in that environment. Specify the dev target in the goal and provide access through the existing CLI or an authorized MCP tool.

## Example goal

Start with the [website team example](goal-team.example.md) and remove roles you do not need. You can start with just `frontend`, `backend`, and `tester`.
