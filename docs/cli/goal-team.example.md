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
roles:
  - id: market
    instructions: Compare existing products and publish citations, gaps, and a proposed differentiator.
  - id: ux
    instructions: Sketch the main user flow, including empty, error, and recovery states.
  - id: product
    instructions: Use the goal, market analysis, and UX flow to decide scope and acceptance. Review the dev result.
  - id: architect
    instructions: Select technologies and document integration contracts and risks.
  - id: frontend
    instructions: Build the browser experience. Resolve API details through coordinator and merge your branch and report reviewable commits.
  - id: backend
    instructions: Build the API and data layer. Agree on contracts with frontend and merge your branch and report reviewable commits.
  - id: ui
    instructions: Publish brand CSS, original SVG assets, and a small HTML mockup for frontend.
  - id: tester
    instructions: Test the integrated flow against acceptance criteria and report failures with reproducible steps.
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
