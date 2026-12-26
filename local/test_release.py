"""Release failures must never leave fork versions in upstream source files."""
import importlib.util
import json
import re
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location("release", Path(__file__).with_name("release.py"))
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class ReleaseTests(unittest.TestCase):
    def test_fork_readme_images_are_packaged_rasters_with_retained_svg_sources(self):
        root = Path(__file__).resolve().parent.parent
        introduction = (root / "README.md").read_text()
        images = re.findall(r"!\[[^\]]*\]\(([^)]+)\)", introduction)
        images += re.findall(r'<img\b[^>]*\bsrc="([^"]+)"', introduction)
        self.assertEqual(set(images), set(release.README_IMAGES))
        for relative in images:
            self.assertTrue(relative.endswith(".png"), relative)
            self.assertEqual((root / relative).read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
            if relative != "assets/branding/klynt-banner.png":
                self.assertTrue((root / relative).with_suffix(".svg").exists())

    def test_current_tree_release_identity_and_packaging_surface(self):
        root = Path(__file__).resolve().parent.parent
        config = release.read_release(root)
        identity = release.verify_release_identity(root, config)
        self.assertEqual(identity["displayName"], "Klynt")
        self.assertEqual(identity["version"], config["version"])
        self.assertEqual(identity["repository"], "https://github.com/anton-iermolenko/klynt-ai-local")
        self.assertEqual(identity["extensionId"], "aiermolenko.klynt")
        self.assertEqual(identity["cliCommand"], "klynt")
        self.assertEqual(identity["artifacts"]["vsix"], f"klynt-ai-local-{config['version']}.vsix")
        self.assertEqual(identity["artifacts"]["cliArchiveAmd64"], f"klynt-ai-local-{config['version']}-linux-amd64.tar.gz")
        surface = release.verify_packaging_surface(root)
        self.assertEqual(surface["npmLockfiles"], [])
        self.assertEqual(surface["protobufjsPin"], "7.6.6")
        for retired in release.RETIRED_WORKFLOWS:
            self.assertNotIn(retired, surface["workflows"])

    def test_identity_rejects_stale_manifest_metadata(self):
        root = Path(__file__).resolve().parent.parent
        with tempfile.TemporaryDirectory() as directory:
            copy = Path(directory)
            for relative in ["local/release.json", "local/package-extension.cjs", release.RELEASE_WORKFLOW,
                             *release.MANIFESTS.values()]:
                target = copy / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((root / relative).read_bytes())
            config = release.read_release(copy)
            extension_path = copy / release.MANIFESTS["extension"]
            extension = json.loads(extension_path.read_text())
            extension["displayName"] = "Cline / AI Local"
            extension_path.write_text(json.dumps(extension))
            with self.assertRaisesRegex(ValueError, "displayName"):
                release.verify_release_identity(copy, config)

    def test_packaging_surface_detects_reintroduced_upstream_lock_and_workflow(self):
        root = Path(__file__).resolve().parent.parent
        tracked = release.git(root, "ls-files").splitlines() + ["package-lock.json"]
        with self.assertRaisesRegex(ValueError, "npm lockfiles"):
            release.verify_packaging_surface(root, tracked=tracked)

    def test_fork_identity_namespaces_real_commands_views_settings_and_conditions(self):
        root = Path(__file__).resolve().parent.parent
        original = json.loads((root / release.MANIFESTS["extension"]).read_text())
        fork = release.fork_extension_manifest(original, {"displayName": "Klynt"})
        release.verify_extension_identity(fork)
        self.assertEqual(fork["publisher"] + "." + fork["name"], "aiermolenko.klynt")
        self.assertEqual(original["name"], "claude-dev")
        self.assertEqual(fork["homepage"], original["homepage"])
        self.assertEqual(fork["repository"], original["repository"])
        self.assertEqual(fork["contributes"]["viewsContainers"]["activitybar"][0]["id"], "klynt-ActivityBar")
        self.assertEqual(fork["contributes"]["views"]["klynt-ActivityBar"][0]["id"], "klynt.SidebarProvider")
        self.assertIn("klynt.pushNotifications.responseCompleted", fork["contributes"]["configuration"]["properties"])
        menu = fork["contributes"]["menus"]["view/title"][0]
        self.assertEqual(menu["command"], "klynt.plusButtonClicked")
        self.assertEqual(menu["when"], "view == klynt.SidebarProvider")
        with self.assertRaisesRegex(ValueError, "aiermolenko.klynt"):
            release.verify_extension_identity(original)
        fork["contributes"]["commands"][0]["command"] = "cline.plusButtonClicked"
        with self.assertRaisesRegex(ValueError, "command namespace"):
            release.verify_extension_identity(fork)

    def test_searxng_archive_is_repeatable_and_contains_only_release_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "local").mkdir()
            for name in ("local/setup-searxng.py", "local/searxng.example.json", "LICENSE", "searxng.json"):
                (root / name).write_text("fixture")

            def build_plugin(_root, *args):
                self.assertIn("Bun.Transpiler", args[2])
                Path(args[-1]).write_text('import { createWebProviderPlugin } from "@cline/core";')

            version = "2026.11.2.1"
            with patch.object(release, "run", side_effect=build_plugin):
                archive = release.package_searxng(root, root / "first", version, "2026.11.2", "fixture")
                duplicate = release.package_searxng(root, root / "second", version, "2026.11.2", "fixture")
            self.assertEqual(archive.read_bytes(), duplicate.read_bytes())
            with tarfile.open(archive) as packaged:
                self.assertEqual({Path(path).name for path in packaged.getnames()}, {
                    "LICENSE", "searxng-search.js", "searxng.example.json", "setup-searxng.py", "source-provenance.json",
                })
                with packaged.extractfile(f"klynt-searxng-{version}/source-provenance.json") as provenance:
                    self.assertEqual(json.load(provenance)["compatibleClineVersion"], "2026.11.2")

    def test_failed_build_restores_manifests_readme_and_generated_banner(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            originals = {}
            for name, path in release.MANIFESTS.items():
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True)
                originals[target] = ('{ "name": "' + name + '", "version": "4.1.26", "publisher": "preserved" }\n').encode()
                target.write_bytes(originals[target])
            readme = root / "apps/vscode/README.md"
            originals[readme] = b"original extension readme\n"
            readme.write_bytes(originals[readme])
            (root / "apps/vscode/assets").mkdir()
            for relative in release.README_IMAGES:
                image = root / relative
                image.parent.mkdir(parents=True, exist_ok=True)
                image.write_bytes(b"documentation image fixture")
            (root / "README.md").write_text("<!-- KLYNT_README -->\nLocal-first coding agent.\nassets/branding/klynt-banner.png\n")
            metadata = {"version": "2026.10.1", "displayName": "Klynt", "description": "Local models"}
            with self.assertRaisesRegex(RuntimeError, "compiler failed"):
                with release.stamped_manifests(root, metadata):
                    extension = json.loads((root / release.MANIFESTS["extension"]).read_text())
                    self.assertEqual(extension["version"], "2026.10.1")
                    self.assertEqual(extension["publisher"], "aiermolenko")
                    self.assertEqual(extension["name"], "klynt")
                    self.assertEqual(json.loads((root / release.MANIFESTS["cli"]).read_text())["name"], "cli")
                    self.assertIn("assets/branding/klynt-banner.png", readme.read_text())
                    for relative in release.README_IMAGES:
                        self.assertEqual((root / "apps/vscode" / relative).read_bytes(), b"documentation image fixture")
                    raise RuntimeError("compiler failed")
            for path, expected in originals.items():
                self.assertEqual(path.read_bytes(), expected)
            for relative in release.README_IMAGES:
                self.assertFalse((root / "apps/vscode" / relative).exists())

    def test_successful_stamping_also_restores_identity_and_images(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            paths = [*release.MANIFESTS.values(), "apps/vscode/README.md", "README.md"]
            for relative in paths:
                path = root / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps({"name": "claude-dev", "publisher": "saoudrizwan"}))
            for relative in release.README_IMAGES:
                image = root / relative
                image.parent.mkdir(parents=True, exist_ok=True)
                image.write_bytes(b"fixture")
            original = (root / release.MANIFESTS["extension"]).read_bytes()
            with release.stamped_manifests(root, {"version": "2026.12.3", "displayName": "Klynt", "description": "Local models"}):
                release.verify_extension_identity(json.loads((root / release.MANIFESTS["extension"]).read_text()))
            self.assertEqual((root / release.MANIFESTS["extension"]).read_bytes(), original)
            self.assertTrue(all(not (root / "apps/vscode" / relative).exists() for relative in release.README_IMAGES))

    def test_only_explicit_development_build_can_reuse_a_tagged_version(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "local").mkdir()
            (root / "local/release.json").write_text(json.dumps({"version": "2026.10.2", "displayName": "Klynt", "description": "Local models"}))
            for name in [*release.MANIFESTS.values(), "sdk/packages/core/package.json"]:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('{"version":"1.0.0"}')
            def fake_git(_root, *args):
                return {("merge-base", "HEAD", "refs/remotes/origin/main"): "upstream", ("rev-parse", "HEAD"): "new-source", ("rev-parse", "HEAD^{tree}"): "new-tree", ("branch", "--show-current"): "local-main"}[args]
            with patch.object(release, "git", side_effect=fake_git), patch.object(release.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout="tagged-source")) as command:
                with self.assertRaisesRegex(ValueError, "already identifies another commit"):
                    release.provenance(root)
                record = release.provenance(root, development=True)
                self.assertEqual(record["forkVersion"], "2026.10.2")
                self.assertEqual(record["sourceCommit"], "new-source")
                self.assertEqual(record["extensionId"], "aiermolenko.klynt")
                self.assertTrue(all(call.args[0][1:3] == ["rev-parse", "--verify"] for call in command.call_args_list))

    def test_version_rejects_invalid_month_leading_zero_and_suffix(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "local").mkdir()
            for version in ["2026.13.1", "2026.01.1", "2026.10.0", "2026.10.1-ai-local"]:
                (root / "local/release.json").write_text(json.dumps({"version": version}))
                with self.assertRaises(ValueError):
                    release.read_release(root)


if __name__ == "__main__":
    unittest.main()
