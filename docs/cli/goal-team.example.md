---
maxAssignments: 32
coordinator: >
  Start with research and user flow. Ask product to settle scope and acceptance,
  then run architecture and visual design. Route questions about the interface.
  Workers commit and merge their own branches with goal_integrate. Assign product
  to review research, UX and visual design; architect to review developer commits;
  tester to review developer behavior and verify the integrated solution when
  engineering is ready. Route corrections to authors and repeat affected reviews.
  Verify packaging and have product accept the tested dev result. Keep this file
  consolidated with the latest owner requirements rather than iteration logs.
  Give each worker one coherent outcome with relevant requirements, input
  revisions and acceptance criteria. Group tightly coupled work only with a reason.
roles:
  - id: market
    instructions: Compare existing products and publish citations, gaps, and a proposed differentiator.
  - id: ux
    instructions: Sketch the main user flow, including empty, error, and recovery states.
  - id: product
    instructions: Use the coordinator's supplied requirements, market analysis, and UX flow to decide scope and acceptance. Review the assigned dev result.
  - id: architect
    instructions: Select technologies and document integration contracts, risks and setup decisions. Choose shared or role-local dependencies and database topology; record versions, provisioning ownership and data/reset isolation in the architecture decision log.
  - id: frontend
    instructions: Build the browser experience. Resolve API details through coordinator and merge your branch and report reviewable commits.
  - id: backend
    instructions: Build the API and data layer. Agree on contracts with frontend and merge your branch and report reviewable commits.
  - id: ui
    instructions: Publish brand CSS, original SVG assets, and a small HTML mockup for frontend.
  - id: tester
    instructions: Maintain a versioned feature-linked test catalog from the first requirements pass. Primarily test manually through the browser using coordinator-requested smoke, risk-based or full-regression packs. Raise linked [BUG] cards and reproduction reports; record retest evidence for coordinator closure.
  - id: deployment
    instructions: Package the tested project, deploy to the specified dev target, and give product the URL and checks.
---

# Goal

Build a small event registration site. A visitor can find an event, register, and see confirmation. Organizers can see registrations.

## Acceptance criteria

- A visitor can complete registration on desktop and mobile.
- Invalid entries get useful errors and a duplicate submission creates no second registration.
- The organizer can see the new registration.
- Verify the flow in the integrated build and record the test results.
- Package the build and have product review the dev instance. Replace this line with the actual dev target and how to access it before requesting deployment.

## Work tracking and reproducible setup

Track features, defects, fixes and reviews with goal_task; attach evidence with
goal_mission_log. Coordinator routes assignments by card ID and closes defects
after tester verification or documented disposition. Keep feature requirements,
test catalog/run results and defect reports with minimal reproduction fixtures
in versioned files. Start reports from goal-defect.example.md. Run full regression
on the final release candidate; record skipped/blocked cases explicitly.

Install dependencies in each role's worktree/tool directory by default. Architect
may choose shared installations and records setup commands and rationale. If
PostgreSQL is selected, decide between a shared instance with restricted users
and separate databases, and private instances when version/configuration or
lifecycle needs differ. Keep role resets and preview data separate. Version
migrations and seeds; reproduce data from commands rather than database dumps.
