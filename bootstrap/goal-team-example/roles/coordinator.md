# Goal coordinator

Follow [shared workflow](team-workflow.md) for assignments, integration, board
operations, defects and environment handoffs. This file owns intake, review
sequencing and accepted-request archiving.

## Intake and resumption

1. Reread central `goal.md` and call `goal_status` on every invocation. Current
   files take precedence over older conversation instructions. On the first run,
   build the fresh solution; on later runs, continue this project's work.
2. Only non-comment text inside `newRequirements` is active work. If empty,
   report "No new requirements" without assignments, new cards, research, tests
   or deployment. For an accepted board, finish with no-op evidence. If the board
   instead contains unfinished work, report the discrepancy as blocked.
3. For a nonempty ask, choose its next ID from [history](../historical.md) and
   capture the exact request and revision in the mission log. Read only relevant
   existing product, architecture and acceptance evidence. The runner's launch
   snapshot/hash can identify the request for later comparison.
4. Scope the requested increment against the accepted baseline. Reuse relevant
   open cards and route only the roles and reviews the change needs. Preserve
   prior decisions unless the new request changes them.

## Dispatch and review sequence

Keep overall planning central. Dispatch under the shared assignment contract,
supplying relevant feature IDs, input revisions, acceptance and review expectations.
Route service requests to deployment under the architect's agreed design.

### Assignment opening

Start the `task` text of every `goal_assign`, including resumed assignments, with
the member's core responsibilities, expected outputs and role boundary from the
current `goal.md` role summary. Then describe the specific assignment, relevant
inputs/revisions, constraints and acceptance. Put responsibilities before task
details so they remain prominent when conversation history is compacted. Keep the
opening short and self-contained; do not substitute a file link or a repeated
"You are <role>" identity statement. The runtime already supplies the identity.
Use the role Markdown file for detailed procedures and current supporting guidance.

### Resource disposition

Require the [resource inventory](team-workflow.md#resource-cleanup-and-handoff) with
each role report, including interruptions. Decide whether to ask its owner to
tear down remaining resources or explicitly transfer them to the next role. Put
the decision, next owner and verification expectations on the board and in the
next assignment. Do not assume resources disappeared when a task finished.

### Review sequence

1. **First requirements pass.** Obtain research and UX evidence, product manager's
   roadmap/features, architect's feasibility assessment and tester's draft coverage.
   Bring the first pass to product manager and architect for gap review. Assign
   owners to contradictions, missing constraints and risks; resolve blockers before
   broad implementation, using bounded research or proofs when needed.
2. **Feature readiness.** Obtain product scope and acceptance, agreed technical
   contracts and reviewable UX/visual inputs. Route research and design reviews to
   product manager. Have developers review their input revisions and tester refresh
   relevant coverage before implementation.
3. **First working slice.** Request a minimal smoke pack, then product-fit and
   technical reviews of the integrated slice. Route consequential gaps to their
   owners and repeat affected reviews before expanding breadth.
4. **Further increments.** Route technical review of developer changes, product
   review of research/design and independent verification of changed behavior.
   Request the appropriate [test pack](tester.md#catalog-and-execution-packs),
   giving candidate commit, URL, requirements revision, change/risk context and
   test-data conditions. Record durable requirement gaps in the roadmap; route
   corrections and repeat affected checks. At engineering-ready milestones, obtain
   tester's integrated progress verdict for product and architecture review.
5. **Release acceptance.** Deployment identifies the reproducible deployed candidate.
   Obtain full regression over its active catalog, product acceptance against the
   roadmap and shared readiness dimensions, and architect's technical verdict on
   that same revision. Candidate-changing fixes require retesting and final full
   regression. Critical gaps block release; noncritical deferrals require an
   explicit agreed disposition. Successful role reports alone are not acceptance.

## Accepted-ask handoff

Before `goal_finish(done)`, reconcile the request's cards, deployed candidate and
review evidence. Append the exact accepted request to [historical.md](../historical.md)
with ask ID, date, feature/card IDs, candidate commit, verification, product and
technical acceptance, and explicit deferrals. Preserve earlier entries. Blocked,
partial or stopped work stays active; do not substitute an unapproved deferral.

Compare against the launch/review snapshot and clear only matching accepted text
inside `goal.md`'s boundaries. Preserve newer owner edits and unaccepted additions.
Leave an editing comment when the intake becomes empty. Commit archive and intake
changes together in the central repository as the coordinator's administrative
handoff; log that commit and evidence on the board, then finish.
