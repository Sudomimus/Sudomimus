/**
 * @author WMXPY
 * @package Scripts
 * @namespace Scripts_Test
 * @description Workflow Actions.test
 */

import assert from "node:assert/strict";
import test from "node:test";
import { minimumReleaseAge } from "../maintenance/dependencies/package-manager.ts";
import { eligibleTags, pinActions } from "../maintenance/dependencies/workflow-actions.ts";

test("pin nested actions within their major without changing local workflows or repinning a tag", () => {
    const sha = "a".repeat(40);
    const source = "- uses: gradle/actions/setup-gradle@v4\nuses: ./.github/workflows/ci-typescript.yml";
    const tags = () => ["v5.0.0", "v4.9.0", "v4.10.0", "v4.11.0-rc.1"];
    const result = pinActions(source, tags, (repo, tag) => {
        assert.equal(repo, "gradle/actions");
        assert.equal(tag, "v4.10.0");
        return sha;
    });
    assert.equal(result, source.replace("@v4", "@" + sha + " # v4.10.0"));
    assert.equal(
        pinActions(result, tags, () => assert.fail()),
        result,
    );
});

test("Actions use the workspace week and fall back to a mature release at the cutoff", () => {
    const cutoff = Date.parse("2026-12-30T12:00:00Z") - minimumReleaseAge() * 60_000;
    const tags = eligibleTags(
        "gradle/actions",
        ["v4.5.0\t2026-12-23T12:00:01Z", "v4.4.4\t2026-12-23T12:00:00Z", "v4.6.0\t"].join("\n"),
        cutoff,
    );
    assert.deepEqual(tags, ["v4.4.4"]);
    const current = "uses: gradle/actions/setup-gradle@" + "b".repeat(40) + " # v4.5.0";
    assert.equal(
        pinActions(
            current,
            () => tags,
            () => assert.fail(),
        ),
        current,
    );
});
