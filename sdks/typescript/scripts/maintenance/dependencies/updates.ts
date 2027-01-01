/**
 * @author WMXPY
 * @package Scripts
 * @namespace Scripts_Maintenance_Dependencies
 * @description Updates
 */

import { repositoryRoot, run } from "./process.ts";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDocument } from "yaml";

type OutdatedEntry = { readonly latest: string; readonly current?: string; readonly dependencyType?: string };
type Outdated = Record<string, OutdatedEntry>;
type CommandResult = {
    readonly error?: Error;
    readonly status: number | null;
    readonly stdout?: string;
    readonly stderr?: string;
};

export const parseOutdated = (result: CommandResult): Outdated => {
    if (result.error) {
        throw result.error;
    }
    if (![0, 1].includes(result.status ?? -1)) {
        throw new Error(result.stderr || "pnpm outdated failed");
    }
    const data = JSON.parse(result.stdout ?? "") as unknown;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("pnpm outdated must return an object");
    }
    for (const [name, entry] of Object.entries(data)) {
        if (!entry || typeof entry !== "object" || !("latest" in entry) || typeof entry.latest !== "string") {
            throw new Error(`Missing latest version for ${name}`);
        }
        for (const field of ["current", "dependencyType"] as const) {
            if (field in entry && typeof Reflect.get(entry, field) !== "string") {
                throw new Error(`Invalid ${field} for ${name}`);
            }
        }
    }
    return data as Outdated;
};

const outdated = () => {
    const args = [
        "--silent",
        "outdated",
        "-r",
        "--include-workspace-root",
        "--filter",
        "!@sudomimus-examples/*",
        "--format",
        "json",
    ];
    return parseOutdated(spawnSync("pnpm", args, { cwd: repositoryRoot, encoding: "utf8" }));
};

export const selectUpdates = (data: Outdated, ignored: readonly string[]) => {
    return Object.entries(data).filter(([name, entry]) => {
        const current = entry.current;
        if (!current || ignored.includes(name) || entry.dependencyType === "githubAction") {
            return false;
        }
        return (
            /^\d+\.\d+\.\d+$/.test(entry.latest) &&
            current.split(".")[0] === entry.latest.split(".")[0] &&
            current.localeCompare(entry.latest, "en", { numeric: true }) < 0
        );
    });
};

export const updateDependencies = async (dryRun: boolean): Promise<number> => {
    const workspace = parseDocument(readFileSync(join(repositoryRoot, "pnpm-workspace.yaml"), "utf8")).toJS();
    const ignored = workspace.update?.ignoreDeps ?? [];
    const data = outdated();
    const updates = selectUpdates(data, ignored);
    for (const name of Object.keys(data)) {
        if (!updates.some(([candidate]) => candidate === name)) {
            const message = data[name].current ? "Excluded by update policy" : "Current version unavailable";
            console.log(`${message}: ${name}`);
        }
    }
    for (const [name, entry] of updates) {
        console.log(`${name}: ${entry.current} -> ${entry.latest}`);
    }
    if (!updates.length) {
        console.log("No eligible package updates.");
    } else if (!dryRun) {
        const targets = updates.map(([name, entry]) => `${name}@${entry.latest}`);
        run("pnpm", ["update", "-r", "--include-workspace-root", "--filter", "!@sudomimus-examples/*", ...targets]);
    }
    return updates.length;
};
