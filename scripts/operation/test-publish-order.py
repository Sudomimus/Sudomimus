"""Exercise the actual manifests and reject invalid release plans without credentials."""

import runpy
import sys
from pathlib import Path

checker = runpy.run_path(str(Path(__file__).with_name("check-publish-order.py")))
read, order = checker["releases"][sys.argv[1]]
check = checker["check"]
packages = dict(read())
check(packages, order)

suffix = {"python": "py", "csharp": "cs"}[sys.argv[1]]
targets = {line.partition(":")[0] for line in Path("Makefile").read_text().splitlines()}
for package in order:
    for action in ("publish", "publish-dry-run"):
        target = f"{action}-{package.lower()}-{suffix}"
        if target not in targets:
            raise AssertionError(f"Missing local release target: {target}")

for invalid in [order[:-1], order + order[:1], order + ["extra"], order[::-1]]:
    try:
        check(packages, invalid)
    except SystemExit:
        continue
    raise AssertionError(f"Accepted invalid release order: {invalid}")

if sys.argv[1] == "python":
    from unittest.mock import patch

    # Dependency-only edits must not republish a wheel. New and bumped
    # packages still follow the release order, irrespective of tree order.
    manifests = {
        "sdks/python/packages/sudomimus-django/pyproject.toml": '[project]\nversion = "1.0"',
        "sdks/python/packages/sudomimus-token/pyproject.toml": '[project]\nversion = "1.0"',
    }
    previous = {
        **manifests,
        "sdks/python/packages/sudomimus-token/pyproject.toml": '[project]\nversion = "0.9"',
    }
    manifests["sdks/python/packages/sudomimus-django/pyproject.toml"] += (
        '\ndependencies = ["Django"]'
    )
    manifests["sdks/python/packages/sudomimus-session/pyproject.toml"] = (
        '[project]\nversion = "1.0"'
    )

    def git_output(command, **kwargs):
        if command[1] == "ls-tree":
            return "\n".join(previous)
        return previous[command[2].split(":", 1)[1]]

    with (
        patch("subprocess.check_output", git_output),
        patch.object(Path, "read_text", lambda path, **kwargs: manifests[path.as_posix()]),
    ):
        selected = checker["python_releases"](["token", "session", "django"], "a" * 40)
        assert list(selected) == ["token", "session"]
