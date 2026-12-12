"""Require successful branch CI for an exact annotated release tag, without retesting it."""
import json
import os
import sys
import time
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

WORKFLOWS = ("sdk-test.yml", "ext-vscode-test.yml", "ext-vscode-test-e2e.yml")


def select_run(runs, source_sha, release_tag=None):
    candidates = [run for run in runs
                  if run.get("head_sha") == source_sha
                  and run.get("head_branch") in ("local-main", release_tag)
                  and run.get("event") in ("push", "workflow_dispatch")]
    return max(candidates, key=lambda run: run["id"], default=None)


def verdict(run):
    if run is None or run.get("status") != "completed":
        return "waiting"
    return "success" if run.get("conclusion") == "success" else "failed"


def require_validation(api, release_tag, *, timeout=2100, registration_timeout=180,
                       poll_seconds=20, clock=time.monotonic, sleep=time.sleep, report=print):
    if not release_tag.startswith("fork/"):
        raise ValueError("Expected an annotated fork/<version> release tag")
    ref = api("git/ref/tags/" + quote(release_tag, safe="/"))["object"]
    if ref.get("type") != "tag":
        raise ValueError("Release tag must be annotated")
    target = api("git/tags/" + ref["sha"])["object"]
    if target.get("type") != "commit":
        raise ValueError("Release tag must point directly to a commit")
    source_sha = target["sha"]
    report(f"Validating {release_tag} at {source_sha}")
    started = clock()
    previous = {}
    while clock() - started < timeout:
        complete = True
        for workflow in WORKFLOWS:
            query = urlencode({"head_sha": source_sha, "per_page": 100})
            runs = api("actions/workflows/" + workflow + "/runs?" + query)["workflow_runs"]
            run = select_run(runs, source_sha, release_tag)
            status = verdict(run)
            detail = f"{workflow}: {status}" + (f" ({run['html_url']})" if run else " (no matching branch run yet)")
            if previous.get(workflow) != detail:
                report(detail)
                previous[workflow] = detail
            if status == "failed":
                raise RuntimeError(f"{workflow} did not pass: {run.get('conclusion')}; retry branch CI before publication")
            if run is None and clock() - started >= registration_timeout:
                raise RuntimeError(f"No {workflow} run for {source_sha}; push release metadata to local-main or dispatch that workflow on the same source")
            complete = complete and status == "success"
        if complete:
            report("All required branch checks passed for the tagged commit")
            return source_sha
        sleep(poll_seconds)
    raise TimeoutError("Timed out waiting for exact-source branch CI; retry this job after CI completes")


def main():
    repo = os.environ["GITHUB_REPOSITORY"]
    token = os.environ["GH_TOKEN"]
    api_base = os.environ.get("GITHUB_API_URL", "https://api.github.com").rstrip("/")

    def api(path):
        request = Request(f"{api_base}/repos/{repo}/{path}", headers={
            "Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ai-local-release-validation",
        })
        with urlopen(request, timeout=30) as response:
            return json.load(response)

    require_validation(api, os.environ["RELEASE_TAG"])


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Release validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
