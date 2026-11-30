#!/usr/bin/env python3
"""Register the packaged SearXNG plugin for the current Cline user."""

import argparse
import json
import os
from pathlib import Path
import subprocess
from tempfile import NamedTemporaryFile


def configured_path(variable, default):
    value = os.environ.get(variable, "").strip()
    return Path(value).expanduser() if value else default


def read_settings(path):
    try:
        settings = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except ValueError as error:
        raise ValueError(f"Invalid Cline global settings in {path}") from error
    if not isinstance(settings, dict):
        raise ValueError(f"Cline global settings must be a JSON object in {path}")
    return settings


def select_provider(path, force):
    settings = read_settings(path)
    if settings.get("webSearchProvider", "searxng") != "searxng" and not force:
        return False
    tools = settings.setdefault("tools", {})
    if not isinstance(tools, dict) or not isinstance(tools.setdefault("web_search", {}), dict):
        raise ValueError(f"Invalid Cline web_search settings in {path}")
    search = tools["web_search"]
    if settings.get("webSearchProvider") == "searxng" and "enabled" in search and not force:
        return True
    settings["webSearchProvider"] = "searxng"
    if force or "enabled" not in search:
        search["enabled"] = True
    path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as staged:
        temporary = Path(staged.name)
        try:
            staged.write(json.dumps(settings, indent=2) + "\n")
            staged.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)
    return True


def main():
    parser = argparse.ArgumentParser(prog="cline-searxng", description=__doc__)
    parser.add_argument("plugin", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("command", nargs="?", choices=("install-plugin",),
                        default="install-plugin", help="register the plugin for the current Cline user")
    parser.add_argument("--select", action="store_true", help="replace an existing search provider choice")
    args = parser.parse_args()
    cline_dir = configured_path("CLINE_DIR", Path.home() / ".cline")
    data_dir = configured_path("CLINE_DATA_DIR", cline_dir / "data")
    global_settings = configured_path("CLINE_GLOBAL_SETTINGS_PATH", data_dir / "settings" / "global-settings.json")
    connection = configured_path("CLINE_SEARXNG_CONFIG", cline_dir / "searxng.json")
    try:
        # A manually installed copy can register the same tool twice.
        entries = (cline_dir / "plugins" / "searxng-search", cline_dir / "plugins" / "searxng-search.js")
        for entry in entries:
            if entry.exists() or entry.is_symlink():
                raise ValueError(f"Move the existing SearXNG plugin out of {entry} before installing the packaged copy.")
        read_settings(global_settings)
        subprocess.run(["cline", "plugin", "install", str(args.plugin), "--force"], check=True)
        if select_provider(global_settings.resolve(), args.select):
            print("SearXNG is selected for Cline web search.")
            if not connection.is_file():
                print(f"Create {connection} with your private SearXNG connection settings. Web search will fail until it is configured.")
        else:
            print("Kept the current search provider. Use cline-searxng install-plugin --select to select SearXNG.")
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"cline-searxng: {error}\n")


if __name__ == "__main__":
    main()
