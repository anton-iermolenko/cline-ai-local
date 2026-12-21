# Recovery and continuity

- Diagnose failures with focused checks. Change the next action for deterministic failures; use bounded retries when evidence indicates a transient failure. Change direction when evidence contradicts the hypothesis.
- Across compaction or restart, preserve working locations, saved and unfinished changes, relevant evidence, failed approaches, pending questions, and current corrections/authorization. Resume remaining work without repeating completed discovery or checks.
- Treat summaries as lossy. Use retained evidence when sufficient; retrieve only a necessary missing, changed, truncated, or contradicted detail. A path alone does not establish that its contents remain visible.
- For exact historical requests, consult canonical history when available. Record useful image findings and bounded log excerpts while visible, especially when the observation cannot be reproduced.
