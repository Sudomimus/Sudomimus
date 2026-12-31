"""Maintain the SDK languages and examples from the root Make targets."""

import argparse
import json
import re
import subprocess
import sys
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from functools import lru_cache
from pathlib import Path
from time import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree

CUTOFF = time() - timedelta(days=7).total_seconds()
PYTHON = ["sdks/python", "examples/python"]
EXAMPLES = ["examples/typescript/node", "examples/typescript/react"]


def command(directory, *args):
    return subprocess.check_output(args, cwd=directory, text=True)


def version(value):
    return tuple(map(int, value.split(".")))


@lru_cache
def releases(name):
    if ":" in name:
        group, artifact = name.split(":")
        path = group.replace(".", "/") + "/" + artifact
        url = f"https://repo.maven.apache.org/maven2/{path}/maven-metadata.xml"
        with urlopen(url, timeout=30) as response:
            return [
                node.text
                for node in ElementTree.parse(response).findall(".//versions/version")
            ]
    url = f"https://api.nuget.org/v3-flatcontainer/{name.lower()}/index.json"
    with urlopen(url, timeout=30) as response:
        return json.load(response)["versions"]


def published_at(name, candidate):
    if candidate.startswith("v"):
        # A commit can predate publication. Require evidence from the module proxy.
        escaped = re.sub("[A-Z]", lambda m: "!" + m[0].lower(), name)
        url = f"https://proxy.golang.org/{escaped}/@v/{candidate}.mod"
        with urlopen(Request(url, method="HEAD"), timeout=30) as response:
            stamp = parsedate_to_datetime(response.headers["Last-Modified"])
            return stamp.timestamp() if stamp.tzinfo else None
    if ":" in name:
        group, artifact = name.split(":")
        query = urlencode(
            {"q": f"g:{group} AND a:{artifact} AND v:{candidate}", "wt": "json"}
        )
        with urlopen(
            f"https://central.sonatype.com/solrsearch/select?{query}", timeout=30
        ) as response:
            docs = json.load(response)["response"]["docs"]
        for doc in docs:
            if doc["id"] == f"{name}:{candidate}":
                return doc["timestamp"] / 1000
        return None
    url = f"https://api.nuget.org/v3/registration5-semver1/{name.lower()}/{candidate}.json"
    with urlopen(url, timeout=30) as response:
        entry = json.load(response)
    if entry.get("listed") is True:
        # NuGet can emit seven fractional digits. Python supports six.
        stamp = re.sub(r"(\.\d{6})\d+", r"\1", entry["published"])
        fmt = "%Y-%m-%dT%H:%M:%S.%f%z" if "." in stamp else "%Y-%m-%dT%H:%M:%S%z"
        return datetime.strptime(stamp, fmt).timestamp()
    return None


@lru_cache
def eligible(name, candidate):
    try:
        published = published_at(name, candidate)
        if not published or published <= 0:
            raise ValueError("missing publication time or unlisted release")
    except (OSError, ValueError, TypeError, KeyError, OverflowError) as error:
        print(
            f"Skipping {name}@{candidate}: cannot verify publication time ({error})",
            file=sys.stderr,
        )
        return False
    if published > CUTOFF:
        print(f"Skipping {name}@{candidate}: less than 7 days old")
        return False
    return True


def update_manifest(path, pattern, preview):
    def replace(match):
        name, current = match.group("name", "version")
        candidates = (
            v for v in releases(name) if re.fullmatch(r"\d+(?:\.\d+){1,3}", v)
        )
        compatible = [v for v in candidates if v.split(".")[0] == current.split(".")[0]]
        target = current
        for candidate in sorted(compatible, key=version, reverse=True):
            if version(candidate) <= version(current):
                break
            if eligible(name, candidate):
                target = candidate
                break
        if target != current:
            print(f"{path}: {name} {current} -> {target}")
        return match[0][: match.start("version") - match.start()] + target

    original = path.read_text()
    updated = re.sub(pattern, replace, original)
    if original != updated and not preview:
        path.write_text(updated)
    return original != updated


def update_go(preview):
    directory = "sdks/go"
    module = json.loads(command(directory, "go", "mod", "edit", "-json"))
    updates = []
    for dep in module["Require"]:
        if dep.get("Indirect"):
            continue
        name = dep["Path"]
        versions = command(
            directory, "go", "list", "-m", "-mod=readonly", "-versions", name
        ).split()[1:]
        for candidate in reversed(versions):
            if not re.fullmatch(r"v\d+\.\d+\.\d+", candidate):
                continue
            if version(candidate[1:]) <= version(dep["Version"][1:]):
                break
            if not eligible(name, candidate):
                continue
            target = f"{name}@{candidate}"
            info = json.loads(
                command(directory, "go", "list", "-m", "-mod=readonly", "-json", target)
            )
            if version(info.get("GoVersion", "0")) > version(module["Go"]):
                print(f"Skipping {target}: requires Go {info['GoVersion']}")
                continue
            print(f"{name}: {dep['Version']} -> {candidate}")
            updates.append(target)
            break
    if updates and not preview:
        subprocess.run(["go", "get", *updates], cwd=directory, check=True)
    return bool(updates)


def update(preview):
    changed = False
    for directory in PYTHON:
        args = ["uv", "lock", "--upgrade"]
        if preview:
            result = subprocess.run(
                args + ["--dry-run"],
                cwd=directory,
                stderr=subprocess.PIPE,
                text=True,
                check=True,
            )
            print(result.stderr, end="")
            changed |= bool(
                re.search(r"^(Add|Remove|Update) ", result.stderr, re.MULTILINE)
            )
        else:
            subprocess.run(args, cwd=directory, check=True)
    for directory in EXAMPLES:
        if preview:
            result = subprocess.run(
                ["pnpm", "outdated", "--compatible", "--format", "json"],
                check=False,
                cwd=directory,
                text=True,
                stdout=subprocess.PIPE,
            )
            if result.returncode not in (0, 1):
                result.check_returncode()
            outdated = json.loads(result.stdout)
            print(directory, outdated)
            changed |= bool(outdated)
        else:
            subprocess.run(["pnpm", "update"], cwd=directory, check=True)
    for directory in ["sdks/csharp", "examples/csharp"]:
        for path in sorted(Path(directory).rglob("*.csproj")):
            changed |= update_manifest(
                path,
                r'<PackageReference Include="(?P<name>[\w.-]+)" Version="(?P<version>[\d.]+)',
                preview,
            )
    for path in sorted(Path("sdks/java").glob("*/build.gradle.kts")):
        changed |= update_manifest(
            path, r'"(?P<name>[\w.-]+:[\w.-]+):(?P<version>[\d.]+)(?=")', preview
        )
    return update_go(preview) or changed


def install(preview):
    def run(directory, *args):
        if preview:
            print(f"{directory}: would run", *args)
        else:
            subprocess.run(args, cwd=directory, check=True)

    for directory in PYTHON:
        run(directory, "uv", "sync")
    for directory in EXAMPLES:
        run(directory, "pnpm", "install")
        run(directory, "pnpm", "dedupe")
    run("sdks/go", "go", "mod", "tidy")
    run("sdks/csharp", "dotnet", "restore", "Sudomimus.slnx")
    for project in sorted(Path("examples/csharp").glob("*/*.csproj")):
        run(project.parent, "dotnet", "restore", project.name)
    run("sdks/java", "gradle", "testClasses")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "mode", choices=["depcheck", "update-dependencies", "update-all", "iud"]
    )
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    checking = args.mode == "depcheck"
    changed = False
    if args.mode == "iud":
        install(args.dry_run)
    else:
        changed = update(checking or args.dry_run)
    ts = ["pnpm", "-C", "sdks/typescript", "run", args.mode]
    if args.dry_run:
        ts.append("--dry-run")
    result = subprocess.run(ts, check=False)
    if result.returncode or (checking and changed):
        sys.exit(result.returncode or 1)


if __name__ == "__main__":
    main()
