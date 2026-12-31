/**
 * @author WMXPY
 * @package Scripts
 * @namespace Scripts_Test
 * @description Updates.test
 */

import assert from "node:assert/strict";
import test from "node:test";
import { checkWorkflow } from "../validation/workflows.ts";
import { selectPnpmVersion } from "../maintenance/dependencies/package-manager.ts";
import { parseOutdated, selectUpdates } from "../maintenance/dependencies/updates.ts";

test("catalog updates retain stable same-major upgrades and respect the ignore list", () => {
    const catalog = {
        yaml: { current: "2.9.1", latest: "2.10.0" },
        typescript: { current: "6.0.3", latest: "6.0.4" },
        jest: { current: "30.0.1", latest: "31.0.0" },
        turbo: { current: "2.1.1", latest: "2.2.0-beta.1" },
        pinned: { current: "2.3.1", latest: "2.2.0" },
    };
    assert.deepEqual(selectUpdates(catalog, ["typescript"]), [["yaml", catalog.yaml]]);
});

test("malformed release inputs retain their context", () => {
    assert.throws(() => selectPnpmVersion(null), /registry object/);
    assert.throws(
        () => parseOutdated({ status: 1, stdout: JSON.stringify({ jest: { latest: "2", dependencyType: 2 } }) }),
        /dependencyType for jest/,
    );
    assert.deepEqual(checkWorkflow("jobs: {bad: null, build: {steps: [{run: echo}, {uses: 7}]}}", "test.yml"), [
        "Invalid job bad",
        "Invalid job build step 2",
    ]);
});
