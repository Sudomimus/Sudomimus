"""Check the SDK release order offline before entering a registry step."""

import argparse
import re
import subprocess
from pathlib import Path
from xml.etree import ElementTree


def python_packages():
    import tomllib

    for path in Path("sdks/python/packages").glob("*/pyproject.toml"):
        project = tomllib.loads(path.read_text(encoding="utf-8"))["project"]
        if project["name"] != path.parent.name or not project["name"].startswith("sudomimus-"):
            raise SystemExit(f"Unexpected Python package name in {path}")
        dependencies = set()
        for requirement in project.get("dependencies", []):
            name = re.split(r"[^a-zA-Z0-9_.-]", requirement.strip(), 1)[0]
            name = re.sub(r"[-_.]+", "-", name.lower())
            if name.startswith("sudomimus-"):
                dependencies.add(name.removeprefix("sudomimus-"))
        yield project["name"].removeprefix("sudomimus-"), dependencies


def python_releases(order, base):
    import tomllib

    directory = "sdks/python/packages"
    paths = set()
    if base != "0" * 40:
        paths = set(
            subprocess.check_output(
                ["git", "ls-tree", "-r", "--name-only", base, "--", directory], text=True
            ).splitlines()
        )

    def version(contents):
        value = tomllib.loads(contents)["project"]["version"]
        if not isinstance(value, str) or not value.strip():
            raise SystemExit("Expected a nonempty Python package version")
        return value

    for name in order:
        path = f"{directory}/sudomimus-{name}/pyproject.toml"
        current = version(Path(path).read_text(encoding="utf-8"))
        if path not in paths or current != version(
            subprocess.check_output(["git", "show", f"{base}:{path}"], text=True)
        ):
            yield name


def csharp_packages():
    for path in Path("sdks/csharp/src").glob("*/*.csproj"):
        project = ElementTree.parse(path)
        if project.findtext(".//IsPackable", "true").lower() == "false":
            continue
        name = project.findtext(".//PackageId", path.stem)
        if name != path.stem or name != path.parent.name or not name.startswith("Sudomimus."):
            raise SystemExit(f"Unexpected C# package name in {path}")
        dependencies = {
            Path(ref.attrib["Include"].replace("\\", "/")).stem.removeprefix("Sudomimus.")
            for ref in project.findall(".//ProjectReference")
        }
        yield name.removeprefix("Sudomimus."), dependencies


def check(packages, order):
    listed = set(order)
    if not packages or len(listed) != len(order) or listed != packages.keys():
        raise SystemExit(f"Expected each of {sorted(packages)} once, got {order}")
    seen = set()
    for name in order:
        missing = packages[name] - seen
        if missing:
            raise SystemExit(f"Publish {sorted(missing)} before {name}")
        seen.add(name)


releases = {
    "python": (python_packages, ["token", "session", "connect", "device", "native", "django"]),
    "csharp": (csharp_packages, ["Token", "Session", "Connect", "Native"]),
}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("language", choices=releases)
    parser.add_argument("--since")
    args = parser.parse_args()
    read, order = releases[args.language]
    check(dict(read()), order)
    if args.since is not None:
        if args.language != "python" or not re.fullmatch("[0-9a-f]{40}", args.since):
            parser.error("--since requires Python and a full push base SHA")
        order = python_releases(order, args.since)
    print(*order)
