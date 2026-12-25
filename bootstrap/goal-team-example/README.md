# Goal team example

A complete, sanitized example of a `/goal` team setup: a Markdown goal file with
a coordinator and role roster, the role guides it points at, and the helper
script that runs it headlessly. The example project is a simulated Funko Pop
collector shop; it exists to show the pattern, not as a project template.

## Contents

- [`goal.md`](goal.md): YAML front matter (`maxAssignments`, `coordinator`, and
  the `roles:` roster), a short intro, and the active work inside one
  `<newRequirements>...</newRequirements>` block. Each role id maps to a file in
  `roles/`.
- [`roles/`](roles/): one Markdown guide per role (product-manager, architect,
  backend, frontend, tester, deployment, market-research, ux-design,
  visual-design) plus the shared `coordinator.md` and `team-workflow.md`.
- [`goal_run.py`](goal_run.py): helper that starts or resumes the goal headlessly,
  requests a graceful stop, or prints the board. Linux/macOS only (uses `fcntl`
  and `/proc`).

## Use it

Copy `goal.md`, `roles/` and `goal_run.py` into your own project folder and edit
`goal.md` for your work. Replace the example charter and the
`## Development environment` placeholders with your own. See
[Goal teams](../../docs/cli/goal-team.md) for the full model (roles, board,
`goal_task`/`goal_assign`/`goal_integrate`, worktrees, acceptance) and
[the shorter example](../../docs/cli/goal-team.example.md) for a minimal goal
file.

Run from the project folder (the installed `cline` CLI, current profile/model):

```sh
python3 goal_run.py --headless   # start or resume
python3 goal_run.py --status     # launcher status
python3 goal_run.py              # board totals and tasks
python3 goal_run.py --stop       # graceful stop
```

## Sanitized

This copy contains no host names, private paths, credentials or shared-service
details. Point at your own environment in `goal.md`'s Development environment
section without putting secrets in tracked files.