#!/usr/bin/env python3
"""Build Klynt releases without committing changes to upstream manifests."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import gzip
import hashlib
import json
import mmap
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent.parent
MANIFESTS = {"cli": "apps/cli/package.json", "extension": "apps/vscode/package.json"}
THIRD_PARTY_NOTICES = "THIRD_PARTY_NOTICES.txt"
EXTENSION_NAME = "klynt"
EXTENSION_PUBLISHER = "aiermolenko"
EXTENSION_ID = f"{EXTENSION_PUBLISHER}.{EXTENSION_NAME}"
README_IMAGES = ("assets/branding/klynt-banner.png", "assets/docs/context-budget.png",
                 "assets/docs/rediscovery.png")


def run(root, *args, env=None):
    subprocess.run(args, cwd=root, check=True, env=env)


def git(root, *args):
    return subprocess.check_output(["git", *args], cwd=root, text=True).strip()


def read_release(root):
    release = json.loads((root / "local/release.json").read_text())
    if not re.fullmatch(r"[1-9]\d{3}\.(?:[1-9]|1[0-2])\.[1-9]\d*", release["version"]):
        raise ValueError("Fork version must be year.month.release, with no leading zeroes")
    for field in ["displayName", "description"]:
        if not isinstance(release[field], str) or not release[field].strip():
            raise ValueError(f"Missing release {field}")
    return release


def resolve_upstream_ref(root):
    for ref in ("refs/remotes/origin/main", "refs/remotes/origin/local-main", "refs/heads/local-main", "local-main"):
        if subprocess.run(["git", "rev-parse", "--verify", "--quiet", ref + "^{commit}"], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            return ref
    raise ValueError("Cannot resolve upstream branch for provenance (expected origin/main or origin/local-main)")


def provenance(root, *, development=False):
    release = read_release(root)
    versions = {name: json.loads((root / path).read_text())["version"] for name, path in MANIFESTS.items()}
    versions["core"] = json.loads((root / "sdk/packages/core/package.json").read_text())["version"]
    upstream = git(root, "merge-base", "HEAD", resolve_upstream_ref(root))
    source = git(root, "rev-parse", "HEAD")
    tag = "fork/" + release["version"]
    tagged = subprocess.run(["git", "rev-parse", "--verify", "refs/tags/" + tag + "^{commit}"], cwd=root, capture_output=True, text=True)
    if not development and tagged.returncode == 0 and tagged.stdout.strip() != source:
        raise ValueError(f"{tag} already identifies another commit; increment local/release.json")
    return {
        "forkVersion": release["version"],
        "displayName": release["displayName"],
        "description": release["description"],
        "extensionId": EXTENSION_ID,
        "sourceCommit": source,
        "sourceBranch": git(root, "branch", "--show-current"),
        "sourceTree": git(root, "rev-parse", "HEAD^{tree}"),
        "upstreamCommit": upstream,
        "upstreamVersions": versions,
        "versions": {"cli": release["version"], "extension": release["version"], "core": versions["core"]},
    }


def fork_extension_manifest(manifest, release):
    """Namespace VS Code contributions without rewriting URLs or upstream source."""
    old_name = manifest["name"]
    old_prefix = "cline" if old_name == "claude-dev" else old_name

    def rewrite(value, key=""):
        if isinstance(value, dict):
            return {rewrite(k): rewrite(v, k) for k, v in value.items()}
        if isinstance(value, list):
            return [rewrite(item, key) for item in value]
        if not isinstance(value, str):
            return value
        if key == "when":
            condition = re.sub(r"\b" + re.escape(old_prefix) + r"\.", EXTENSION_NAME + ".", value)
            return condition.replace(old_name + ".", EXTENSION_NAME + ".")
        for prefix in (old_name + ".", old_name + "-", old_prefix + "."):
            if value.startswith(prefix):
                return EXTENSION_NAME + value[len(prefix) - 1:]
        return value

    result = rewrite(manifest)
    result.update(name=EXTENSION_NAME, publisher=EXTENSION_PUBLISHER)
    contributions = result.get("contributes", {})
    for command in contributions.get("commands", []):
        if command.get("category") in ("Cline", "Klynt"):
            command["category"] = release["displayName"]
    for container in contributions.get("viewsContainers", {}).get("activitybar", []):
        container["title"] = release["displayName"]
    return result


def verify_extension_identity(manifest):
    if manifest.get("name") != EXTENSION_NAME or manifest.get("publisher") != EXTENSION_PUBLISHER:
        raise ValueError(f"Packaged extension must use {EXTENSION_ID}")
    for command in manifest.get("contributes", {}).get("commands", []):
        if not command["command"].startswith(EXTENSION_NAME + "."):
            raise ValueError("Packaged extension command namespace is incorrect")


@contextmanager
def stamped_manifests(root, release):
    """Restore exact original bytes even when a compiler or packaging step fails."""
    originals = {root / path: (root / path).read_bytes() for path in MANIFESTS.values()}
    readme = root / "apps/vscode/README.md"
    originals[readme] = readme.read_bytes()
    images = [(root / relative, root / "apps/vscode" / relative) for relative in README_IMAGES]
    for _source, target in images:
        if target.exists():
            raise ValueError(f"Remove the stale generated extension README image before rebuilding: {target.name}")
    try:
        for path in [root / p for p in MANIFESTS.values()]:
            manifest = json.loads(originals[path])
            if path == root / MANIFESTS["extension"]:
                manifest = fork_extension_manifest(manifest, release)
            for field in ["version", "displayName", "description"]:
                manifest[field] = release[field]
            if release.get("repository"):
                manifest["repository"] = {**manifest.get("repository", {}), "url": release["repository"]}
                manifest["homepage"] = release["repository"]
                manifest["bugs"] = {"url": release["repository"] + "/issues"}
            path.write_text(json.dumps(manifest, indent="\t", ensure_ascii=False) + "\n")
        readme.write_bytes((root / "README.md").read_bytes())
        for source, target in images:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(source.read_bytes())
        yield
    finally:
        for path, contents in originals.items():
            path.write_bytes(contents)
        for _source, target in images:
            target.unlink(missing_ok=True)


def write_provenance(root, record, package):
    for target in [package / "source-provenance.json", root / "apps/cli/dist/source-provenance.json", root / "apps/vscode/dist/source-provenance.json"]:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(record, indent=2) + "\n")


def verify_artifacts(root, record, package, vsix):
    import zipfile
    expected = record["forkVersion"]
    actual = subprocess.check_output([str(package / "bin/klynt"), "--version"], text=True).strip()
    if actual != expected or json.loads((package / "package.json").read_text())["version"] != expected:
        raise ValueError("Compiled CLI version does not match the fork release")
    if not (package / THIRD_PARTY_NOTICES).read_bytes().strip():
        raise ValueError("Compiled CLI third-party notices are empty")
    with zipfile.ZipFile(vsix) as archive:
        if not archive.read("extension/dist/" + THIRD_PARTY_NOTICES).strip():
            raise ValueError("Packaged extension third-party notices are empty")
        manifest = json.loads(archive.read("extension/package.json"))
        if any(manifest[k] != record[k] for k in ["displayName", "description"]):
            raise ValueError("Packaged extension branding does not match the release")
        verify_extension_identity(manifest)
        if manifest["version"] != expected:
            raise ValueError("Packaged extension version is incorrect")
        if json.loads(archive.read("extension/dist/source-provenance.json")) != record:
            raise ValueError("VSIX provenance does not match the CLI")
        for relative in README_IMAGES:
            if archive.read("extension/" + relative) != (root / relative).read_bytes():
                raise ValueError(f"VSIX is missing its fork README image: {relative}")
        if "What this fork provides" not in archive.read(next(name for name in archive.namelist() if name.lower() == "extension/readme.md")).decode():
            raise ValueError("VSIX is missing the fork introduction")
        runtime = record["coreRuntimeBuildId"].encode()
        if runtime not in archive.read("extension/dist/extension.js"):
            raise ValueError("Extension runtime identity does not match provenance")
    bundle_version = subprocess.check_output(["bun", str(root / "apps/cli/dist/index.js"), "--version"], cwd=root, text=True).strip()
    if bundle_version != expected:
        raise ValueError("CLI bundle version does not match the fork release")
    for path in [package / "bin/klynt", root / "apps/cli/dist/index.js"]:
        with path.open("rb") as stream, mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_READ) as content:
            if content.find(runtime) < 0:
                raise ValueError("CLI runtime identity does not match provenance")
    files = [package / "bin/klynt", root / "apps/cli/dist/index.js", vsix]
    artifacts = []
    for path in files:
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        artifacts.append({"path": str(path.relative_to(root)), "bytes": path.stat().st_size, "sha256": digest})
    receipt = {**record, "artifacts": artifacts}
    (root / "apps/vscode/dist/release-artifacts.json").write_text(json.dumps(receipt, indent=2) + "\n")
    return receipt


def package_searxng(root, output, version, cli_version, source_commit):
    name = f"klynt-searxng-{version}"
    output.mkdir(parents=True, exist_ok=True)
    destination = output / f"{name}.tar.gz"
    with TemporaryDirectory() as directory:
        plugin = Path(directory) / "searxng-search.js"
        # Preserve the @cline/core import so the packaged CLI supplies its own SDK.
        run(root, "bun", "--eval", """
const [input, output] = Bun.argv.slice(-2);
const transpiler = new Bun.Transpiler({ loader: "ts", target: "node" });
await Bun.write(output, transpiler.transformSync(await Bun.file(input).text()));
""", "--", "sdk/examples/plugins/searxng-search.ts", str(plugin))
        provenance_file = Path(directory) / "source-provenance.json"
        provenance_file.write_text(json.dumps({
            "pluginVersion": version,
            "compatibleClineVersion": cli_version,
            "sourceCommit": source_commit,
        }, indent=2) + "\n", encoding="utf-8")
        files = [plugin, root / "local/setup-searxng.py", root / "local/searxng.example.json",
                 provenance_file, root / "LICENSE"]
        with destination.open("wb") as stream, gzip.GzipFile(fileobj=stream, mode="wb", mtime=0) as compressed:
            with tarfile.open(fileobj=compressed, mode="w") as archive:
                for path in files:
                    entry = tarfile.TarInfo(f"{name}/{path.name}")
                    entry.size = path.stat().st_size
                    with path.open("rb") as source:
                        archive.addfile(entry, source)
    return destination


def package_release(root, record, package, vsix, arch):
    version = record["forkVersion"]
    platform_name = {"x64": "amd64", "arm64": "arm64"}[arch]
    output = root / "dist/klynt-release" / version
    output.mkdir(parents=True, exist_ok=True)
    cli_name = f"klynt-ai-local-{version}-linux-{platform_name}"
    cli_archive = output / (cli_name + ".tar.gz")
    with tarfile.open(cli_archive, "w:gz") as archive:
        for relative in ("bin/klynt", "package.json", "source-provenance.json", THIRD_PARTY_NOTICES):
            archive.add(package / relative, arcname=cli_name + "/" + relative)
        archive.add(root / "LICENSE", arcname=cli_name + "/LICENSE")
    extension = output / vsix.name
    shutil.copyfile(vsix, extension)
    searxng = package_searxng(root, output, version, version, record["sourceCommit"])
    sums = []
    for artifact in (cli_archive, extension, searxng):
        with artifact.open("rb") as stream:
            sums.append(f"{hashlib.file_digest(stream, 'sha256').hexdigest()}  {artifact.name}\n")
    (output / "SHA256SUMS").write_text("".join(sums))
    return output


def build(root, *, development=False):
    record = provenance(root, development=development)
    if development:
        record["developmentBuild"] = True
    if record["sourceBranch"] != "local-main" or git(root, "status", "--porcelain"):
        raise ValueError("Build releases from a clean, committed local-main checkout")
    if subprocess.check_output(["bun", "--version"], text=True).strip() != "1.4.2":
        raise ValueError("Bun 1.4.2 required")
    arch = {"x86_64": "x64", "aarch64": "arm64"}.get(platform.machine())
    if platform.system() != "Linux" or not arch:
        raise ValueError("This release helper targets Linux x64/arm64")
    package = root / "apps/cli/dist" / ("cli-linux-" + arch)
    # Install against upstream manifests before applying transient fork versions.
    run(root, "bun", "install", "--frozen-lockfile")
    with stamped_manifests(root, read_release(root)):
        run(root, "bun", "run", "build:sdk")
        run(root, "bun", "-F", "@cline/cli", "typecheck")
        run(root, "bun", "apps/cli/script/build.ts", "--single", "--skip-install", "--skip-sdk-build",
            env={**os.environ, "CLINE_LINUX_X64_BASELINE": "1"})
        # Native compilation clears dist; build the Node bundle afterwards.
        run(root, "bun", "-F", "@cline/cli", "build")
        extension = root / "apps/vscode"
        run(extension, "bun", "run", "check-types")
        run(extension, "bun", "run", "build:production")
        record["coreRuntimeBuildId"] = subprocess.check_output(["bun", "--eval", "import {resolveSdkRuntimeBuildId} from './sdk/packages/core/scripts/runtime-build-id'; console.log(resolveSdkRuntimeBuildId(process.cwd()))"], cwd=root, text=True).strip()
        record["builtAtUtc"] = datetime.now(timezone.utc).isoformat()
        write_provenance(root, record, package)
        # Provenance must exist before packaging so the archive includes it.
        run(root, "node", "local/package-extension.cjs")
        vsix = extension / "dist" / ("klynt-ai-local-" + record["forkVersion"] + ".vsix")
        receipt = verify_artifacts(root, record, package, vsix)
    if git(root, "status", "--porcelain"):
        raise ValueError("Build changed tracked source; review before deployment")
    if not development:
        print(f"GitHub release assets: {package_release(root, record, package, vsix, arch)}")
    print(json.dumps(receipt, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["check", "build", "searxng"])
    parser.add_argument("--development", action="store_true", help="Build unpublished test artifacts at the current version without moving its release tag")
    parser.add_argument("--plugin-version", help="SearXNG-only version, formed by appending a revision to the current fork version")
    args = parser.parse_args()
    lock_path = Path(git(ROOT, "rev-parse", "--path-format=absolute", "--git-path", "klynt-build.lock"))
    with lock_path.open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.command == "check":
            print(json.dumps(provenance(ROOT, development=True), indent=2))
        elif args.command == "searxng":
            cli_version = read_release(ROOT)["version"]
            if not args.plugin_version or not re.fullmatch(re.escape(cli_version) + r"\.[1-9]\d*", args.plugin_version):
                parser.error(f"searxng requires --plugin-version {cli_version}.<revision>")
            if git(ROOT, "branch", "--show-current") != "local-main" or git(ROOT, "status", "--porcelain"):
                raise ValueError("Build releases from a clean, committed local-main checkout")
            output = ROOT / "dist/klynt-release" / args.plugin_version
            print(package_searxng(ROOT, output, args.plugin_version, cli_version, git(ROOT, "rev-parse", "HEAD")))
        else:
            def interrupted(signum, _frame):
                raise KeyboardInterrupt(f"Release interrupted by signal {signum}")
            for signum in [signal.SIGTERM, signal.SIGHUP]:
                signal.signal(signum, interrupted)
            build(ROOT, development=args.development)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, subprocess.CalledProcessError, BlockingIOError) as error:
        sys.exit(str(error))
