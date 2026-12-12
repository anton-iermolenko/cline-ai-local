"""Exercise the release checkout refspecs against a disposable repository."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class ReleaseFetchTests(unittest.TestCase):
    def test_fetches_release_history_and_main_without_other_branches(self):
        with tempfile.TemporaryDirectory(prefix="ai-local-release-fetch-") as temp:
            root = Path(temp)
            source, remote, checkout = (root / name for name in ("source", "remote.git", "checkout"))
            env = dict(os.environ, GIT_AUTHOR_NAME="CI fixture", GIT_AUTHOR_EMAIL="ci@example.test",
                       GIT_COMMITTER_NAME="CI fixture", GIT_COMMITTER_EMAIL="ci@example.test")

            def git(*args, cwd=root):
                return subprocess.run(["git", *map(str, args)], cwd=cwd, env=env, check=True,
                                      capture_output=True, text=True).stdout.strip()

            git("init", "--initial-branch=local-main", source)
            (source / "source.txt").write_text("release source\n")
            git("add", "source.txt", cwd=source)
            git("-c", "core.hooksPath=", "commit", "-m", "fixture", cwd=source)
            git("tag", "-a", "fork/test", "-m", "release fixture", cwd=source)
            git("branch", "unrelated-upstream-branch", cwd=source)
            git("clone", "--bare", source, remote)
            git("clone", "--depth=1", "--no-tags", "--branch=fork/test", remote.as_uri(), checkout)
            git("fetch", "--quiet", "--no-tags", "--unshallow", "origin",
                "+refs/tags/fork/test:refs/tags/fork/test",
                "+refs/heads/local-main:refs/remotes/origin/local-main", cwd=checkout)
            self.assertEqual(git("cat-file", "-t", "refs/tags/fork/test", cwd=checkout), "tag")
            self.assertEqual(git("rev-parse", "--is-shallow-repository", cwd=checkout), "false")
            self.assertEqual(git("for-each-ref", "--format=%(refname)", "refs/remotes/origin", cwd=checkout),
                             "refs/remotes/origin/local-main")
            git("merge-base", "--is-ancestor", "HEAD", "refs/remotes/origin/local-main", cwd=checkout)


if __name__ == "__main__":
    unittest.main()
