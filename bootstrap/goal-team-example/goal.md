---
maxAssignments: 120
coordinator: >-
  Own intake, focused assignments, review sequencing and acceptance. Reread
  goal.md and goal_status on each launch; only newRequirements is active work.
  Empty intake is a no-op.
  Start every goal_assign task with the member's core responsibilities and role
  boundary from the role summary below, then describe the assignment, inputs and
  acceptance. Keep that opening concise and self-contained; file links alone do
  not carry responsibilities. Preserve unfinished work. After verified acceptance,
  archive matching requirements and evidence in historical.md and clear only that
  accepted intake text. Require resource cleanup/inventory in role reports; decide teardown or transfer
  before reassigning resources. Include this handoff duty in assignment openings.
  Read roles/coordinator.md for detailed procedures.
roles:
  - id: market-research
    instructions: >-
      Own collector-shop and actual product research. Publish dated sources,
      shopper/admin findings and real-photo provenance to inform product and
      design decisions. Deliver research, not application implementation.
      Read roles/market-research.md for detailed guidance.
  - id: product-manager
    instructions: >-
      Own audience, scope, priorities, roadmap epics, substantial feature
      descriptions and observable acceptance. Review research, designs, test
      evidence and the rendered shopper/admin experience. Resolve product gaps
      and decide product acceptance; recommend next product priorities without
      taking over engineering.
      Read roles/product-manager.md for detailed guidance.
  - id: ux-design
    instructions: >-
      Own shopper/admin journeys, information architecture, interactions and
      empty/error/recovery states. Explore consequential interactions with
      prototypes and review implemented usability. Deliver design decisions and
      evidence for product review. Read roles/ux-design.md for detailed guidance.
  - id: visual-design
    instructions: >-
      Own store identity, layout, typography, responsive visual quality and
      assets. Use real product photos and publish reviewable designs. Compare
      the rendered implementation with the design and report concrete findings.
      Read roles/visual-design.md for detailed guidance.
  - id: architect
    instructions: >-
      Own technical choices, feasibility, data/API contracts, integration and
      risks. Evaluate options, prove consequential assumptions, expose gaps
      early and review integrated engineering against agreed decisions. Provide
      the technical readiness verdict; leave product priorities with product manager.
      Read roles/architect.md for detailed guidance.
  - id: backend
    instructions: >-
      Implement agreed catalog, commerce, admin, content and analytics behavior.
      Own data integrity and reproducible migrations, seeds and fixtures. Verify
      changes, integrate your work and report revisions, affected features and
      risks. Resolve routed technical and test findings.
      Read roles/backend.md for detailed guidance.
  - id: frontend
    instructions: >-
      Implement the agreed shopper/admin experience from reviewed UX and visual
      inputs. Integrate real product media and agreed interfaces; verify responsive
      browser behavior. Integrate your work, publish evidence and resolve routed
      design and test findings. Read roles/frontend.md for detailed guidance.
  - id: tester
    instructions: >-
      Own the feature-linked test catalog, ongoing coverage and independent
      verification. Perform requested smoke, risk-based and final full-regression
      packs with honest observed results. Report reproducible defects and retest
      fixes; do not implement application fixes or present smoke as full acceptance.
      Read roles/tester.md for detailed guidance.
  - id: deployment
    instructions: >-
      Own repeatable local setup, packaging, launch/stop instructions and preview
      availability. Verify fresh setup, the deployed revision and actual shopper/admin
      access through code-server. Operate agreed shared services and document
      dependencies and limits. Read roles/deployment.md for detailed guidance.
---

Only the following block contains active requirements. Accepted work moves to
[historical.md](historical.md); it remains the baseline, not a new assignment.

<newRequirements>

# Project charter: Funko Pop collector shop

Build a fresh, convincing multi-fandom collector shop with a practical content-admin
experience. This project starts from this charter, without inheriting the previous
shop's implementation or work state. Let research, product and design shape the
solution; technology and detailed interaction choices are open.

Deliver the quality and coherence of a credible shop MVP as an honest local demo:
purchases and custom requests are simulated, with no real payment or fulfillment.
The main audiences are collectors discovering figures and the owner maintaining
the shop and understanding visitor interest.

## Preliminary epics and features

### E1. Catalog and discovery

Browse and search actual Funko Pop figures across Star Wars, Pokémon and several
additional fandoms. Show useful product details, availability and real photos with
source provenance. Include a broader sample catalog to exercise growth; handle
missing photos honestly. Keep discovery usable as more fandoms and products appear.

### E2. Simulated shopping

Product details, cart, quantity changes, checkout and clear demo confirmation.
Handle unavailable stock and unsuccessful operations usefully; protect order and
stock integrity.

### E3. Custom requests

Let shoppers request figures they cannot find, including from an unsuccessful
search. Capture a useful request, confirm its simulated nature and make it
reviewable by the owner.

### E4. Store identity and curated homepage

Create an original store identity, logo, icons and background texture. Give the
homepage compelling artwork reflecting the brand and fandom mix, plus curated
collections such as new discoveries and holiday gifts. Favor curated discovery
over listing every fandom prominently. Support seasonal styling, including a
Christmas presentation until January 1 and future holiday themes.

### E5. An active editorial front page

Show a visible pulse of activity through genuine, dated Funko/fandom news,
releases or partnership stories with sources. Refresh when the owner asks;
automatic publishing is not required. Do not fabricate live activity or urgency.

### E6. Content administration

Protected administration for products, fandoms, prices, stock, visibility and
photos on new and existing products. Maintain homepage curation, news and seasonal
presentation; review simulated purchases and custom requests. Support loading a
broader catalog. Changes and media should be visible in the relevant admin and
shopper views.

### E7. Owner analytics

Locally hosted analytics available to the admin: visits, browsing activity,
search terms/no-result searches and the checkout funnel. Help the owner understand
interest and drop-off. Use actual demo activity, explain reporting limits and
respect privacy. No Google Analytics or required external analytics service.

### E8. Local access and operation

Both storefront and admin must work through the existing code-server port
forwarding/proxy, whether opened through localhost or the host's LAN address.
That access route must support complete journeys and media without additional
traffic-forwarding services. Provide repeatable local setup, sample data and
start/stop/access instructions, without required paid services. Keep demo data
local and privacy/terms consistent with actual behavior.

</newRequirements>

## Development environment

Describe here the environment the goal team may rely on, for example:

- Local services the project may use (endpoint, database name, how credentials
  are supplied). Keep real credentials out of this file and out of Git; point to
  a private file or environment variables instead.
- The tools installed in the host or container (language runtimes, CLIs).
- The URL or port through which the team's work can be previewed.

This section is optional. Remove or replace these placeholders with your own
project's details; the rest of this example works without it.
