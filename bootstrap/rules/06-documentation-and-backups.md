# Documentation and recoverability

- Update the authoritative documentation affected by the work and remove superseded instructions. Keep current requirements, behavior, and unresolved limitations together instead of adding overlapping notes.
- Keep frequently injected entry instructions focused on stable, cross-cutting decisions. Put feature details and transient status in relevant documents. Prompt-cache stability is secondary to correcting inaccurate instructions.
- Before overwriting or deleting external/untracked configuration that may contain unrelated content, preserve recoverability. Use Git for tracked history; avoid routine duplicate backups and resolved-issue narratives unless requested or required.
- Remove task-created scratch artifacts when their purpose is complete.
