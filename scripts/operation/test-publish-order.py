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
