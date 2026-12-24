"""Check the SDK release order offline before entering a registry step."""

import re
import sys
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
    if len(sys.argv) != 2 or sys.argv[1] not in releases:
        raise SystemExit("Usage: check-publish-order.py python|csharp")
    read, order = releases[sys.argv[1]]
    check(dict(read()), order)
    print(*order)
