# Validation and delivery

- Check acceptance requirements using evidence appropriate to the role and deliverable: source review, product evaluation, visual inspection, experiments, or software tests. Distinguish observed results from assumptions and unverified behavior.
- For software changes, run applicable repository checks at the requested verification depth after prerequisite setup. Validate a proposed PR in its exact commit/worktree, using isolation when needed. CI or custom scripts do not replace required local checks merely because normal setup takes effort.
- Report checks actually performed. If a restriction or setup failure blocks validation, give the attempted step, observed error, and remaining uncertainty.
- Scale validation to the change. For code, prefer relevant existing tests and add regression coverage for meaningful behavior. Once scoped requirements and checks are satisfied, deliver; further checking needs a new change, failure, or unresolved concern.
