# Local cleanup for /goal teams

Follow the bullet matching your system prompt. Ignore this rule in ordinary chats.

- **Goal team worker with `goal_report`:** Before handoff, finish or stop private
  builds and gracefully shut down your private deployments, servers, databases,
  watchers and browsers. Preserve data and verify shutdown. Target only your own
  processes. Leave shared services and deployments running. Never assume another
  role will reuse your setup. Report only private resources left running or
  cleanup failures.
- **Goal coordinator:** If a worker reports private resources still running,
  resolve this before dispatching the next task. For reuse, tell the next worker
  which resources to use and assign responsibility for cleanup after use.
  Otherwise, use `goal_assign` to have the owner shut them down and confirm.
  Leave shared services and deployments running.
