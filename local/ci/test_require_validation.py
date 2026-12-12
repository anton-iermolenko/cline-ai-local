import unittest
from require_validation import WORKFLOWS, require_validation, select_run

SHA = "a" * 40


def run(**overrides):
    return dict(id=1, head_sha=SHA, head_branch="local-main", event="push",
                status="completed", conclusion="success", html_url="https://example.test/run", **overrides)


class ReleaseValidationTests(unittest.TestCase):
    def api(self, runs, ref_type="tag"):
        def request(path):
            if path.startswith("git/ref/"):
                return {"object": {"type": ref_type, "sha": "tag-object"}}
            if path.startswith("git/tags/"):
                return {"object": {"type": "commit", "sha": SHA}}
            return {"workflow_runs": runs(path)}
        return request

    def validate(self, api, **kwargs):
        return require_validation(api, "fork/2026.12.6", report=lambda _: None, **kwargs)

    def test_accepts_all_three_exact_source_workflows(self):
        queried = []
        def runs(path):
            queried.append(path)
            return [run()]
        self.assertEqual(self.validate(self.api(runs)), SHA)
        self.assertEqual(len(queried), len(WORKFLOWS))

    def test_other_commits_branches_and_pr_runs_cannot_authorize_release(self):
        for overrides in ({"head_sha": "b" * 40}, {"head_branch": "feature/work"}, {"event": "pull_request"}):
            candidate = run()
            candidate.update(overrides)
            self.assertIsNone(select_run([candidate], SHA))

    def test_manual_retry_on_exact_tag_is_accepted(self):
        candidate = run()
        candidate.update(event="workflow_dispatch", head_branch="fork/2026.12.6")
        self.assertEqual(self.validate(self.api(lambda _: [candidate])), SHA)

    def test_latest_failed_run_supersedes_old_success(self):
        old, latest = run(), run()
        latest.update(id=2, conclusion="failure")
        with self.assertRaisesRegex(RuntimeError, "did not pass: failure"):
            self.validate(self.api(lambda _: [old, latest]))

    def test_cancelled_and_skipped_runs_do_not_pass(self):
        for conclusion in ("cancelled", "skipped", "timed_out"):
            candidate = run()
            candidate["conclusion"] = conclusion
            with self.assertRaises(RuntimeError):
                self.validate(self.api(lambda _: [candidate]))

    def test_waits_for_matching_pending_run(self):
        elapsed = [0]
        def runs(_):
            candidate = run()
            if elapsed[0] == 0:
                candidate.update(status="in_progress", conclusion=None)
            return [candidate]
        self.assertEqual(self.validate(self.api(runs), clock=lambda: elapsed[0],
                                      sleep=lambda seconds: elapsed.__setitem__(0, elapsed[0] + seconds)), SHA)
        self.assertEqual(elapsed[0], 20)

    def test_missing_runs_fail_with_actionable_error(self):
        with self.assertRaisesRegex(RuntimeError, "No sdk-test.yml run"):
            self.validate(self.api(lambda _: []), registration_timeout=0)

    def test_lightweight_tag_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "annotated"):
            self.validate(self.api(lambda _: [run()], ref_type="commit"))

    def test_wait_is_bounded(self):
        elapsed = [0]
        candidate = run()
        candidate.update(status="in_progress", conclusion=None)
        with self.assertRaises(TimeoutError):
            self.validate(self.api(lambda _: [candidate]), timeout=1,
                          clock=lambda: elapsed[0], sleep=lambda seconds: elapsed.__setitem__(0, elapsed[0] + seconds))


if __name__ == "__main__":
    unittest.main()
