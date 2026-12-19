---
maxAssignments: 32
coordinator: >
  Start with research and user flow. Ask product to settle scope and acceptance,
  then run architecture and visual design. Have frontend and backend agree on
  the interface. Test the integrated result before packaging and dev review.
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
    instructions: Build the browser experience. Agree on API details with backend and publish reviewable changes.
  - id: backend
    instructions: Build the API and data layer. Agree on contracts with frontend and publish reviewable changes.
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
