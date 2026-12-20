# Defect: <observable problem>

Copy this template to `qa/defects/<unique-slug>.md`. Link that path from a [BUG]
board item created with goal_task, then record the returned task ID here. This
template is not an actual defect. Board status/owner are authoritative on the
shared board; preserve the original report when appending fix/retest evidence.

## Identity and impact

- Board ID:
- Related epic/feature and requirement revision:
- Catalog case and test-pack run:
- Proposed severity and priority, with impact:
- Reported by / observed at:

## Reproduction environment and data

- Application commit/build and URL:
- Browser, viewport, relevant environment/configuration:
- Migration and seed/fixture revision:
- Preconditions and relevant entity IDs:
- Minimal reproduction fixture or seed command:

Version minimal sanitized data under `qa/defects/<unique-slug>/` when needed.
Explain how to create/migrate/seed the database and apply that fixture using the
platform's normal tooling. Do not exchange database dumps or include secrets or
personal data. Link relevant media fixtures and their provenance.

## Steps to reproduce

1. <concrete starting action>
2. <action that triggers the problem>
3. <where to observe it>

## Expected and actual results

- Expected result, linked to the agreed feature/acceptance:
- Actual observed result:
- Reproducibility/frequency and scope:

## Evidence

- Screenshot/video or bounded log paths:
- Test-run record:
- Other related board IDs:

## Fix and verification updates

Append dated entries, rather than overwriting original evidence:

- Author: cause, integrated fix commit, changed behavior, setup/data changes.
- Tester: retested commit, case IDs, seed/fixture revision, exact observations,
  regression coverage and remaining gaps.
- Coordinator: verified closure or explicit disposition with rationale and
  required PM/architect agreement. Reopen the board item if the problem recurs.
