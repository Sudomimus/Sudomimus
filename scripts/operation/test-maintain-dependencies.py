"""Regression checks for release timestamps and fallback selection."""

import io
import unittest
from datetime import datetime
from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

maintenance = import_module("maintain-dependencies")


class ReleaseAgeTests(unittest.TestCase):
    def test_nuget_fractional_seconds(self):
        entry = b'{"listed":true,"published":"2026-12-20T22:56:32.53+00:00"}'
        with patch.object(maintenance, "urlopen", return_value=io.BytesIO(entry)):
            self.assertEqual(
                maintenance.published_at("YamlDotNet", "18.1.2"),
                datetime.fromisoformat("2026-12-20T22:56:32.530+00:00").timestamp(),
            )

    def test_manifest_falls_back_to_exact_cutoff_in_preview_and_apply(self):
        cutoff = datetime.fromisoformat("2026-12-23T00:00:00+00:00").timestamp()
        dates = {"1.3": None, "1.2": cutoff + 1, "1.1": cutoff}
        pattern = r"(?P<name>Lib)=(?P<version>[\d.]+)"
        with (
            TemporaryDirectory() as directory,
            patch.object(maintenance, "CUTOFF", cutoff),
            patch.object(maintenance, "releases", return_value=list(dates)),
            patch.object(
                maintenance, "published_at", side_effect=lambda name, v: dates[v]
            ),
        ):
            path = Path(directory) / "manifest"
            path.write_text("Lib=1.0")
            self.assertTrue(maintenance.update_manifest(path, pattern, True))
            self.assertEqual(path.read_text(), "Lib=1.0")
            maintenance.update_manifest(path, pattern, False)
            self.assertEqual(path.read_text(), "Lib=1.1")

    def test_go_ignores_old_commit_without_proxy_evidence(self):
        module = (
            '{"Go":"1.22.0","Require":[{"Path":"example.org/lib","Version":"v1.0.0"}]}'
        )
        with (
            patch.object(
                maintenance,
                "command",
                side_effect=[module, "example.org/lib v1.0.0 v1.1.0"],
            ),
            patch.object(maintenance, "urlopen", side_effect=OSError("unavailable")),
            patch.object(maintenance.subprocess, "run") as run,
        ):
            self.assertFalse(maintenance.update_go(False))
            run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
