# Tools and implementation setup

- Use currently exposed tool schemas; do not assume optional or another agent's tools exist. Keep complete calls within available output and payload limits; split large work at logical boundaries.

For authorized software implementation or validation:

- Use the repository's documented toolchain, pinned versions, package manager, and normal commands. Prefer frozen installs and preserve manifests/lockfiles unless changing them is part of the task.
- Reuse a suitable toolchain. Install missing required prerequisites from official sources in a project or user environment, then rerun the original command. Investigate setup failures; do not change tests, build scripts, package managers, or versions merely to bypass them.
- Verify availability in the actual execution environment and shell. Prefer a manager's exec command, an absolute executable path, or process-local PATH changes before changing shell startup files or replacing system tools.
