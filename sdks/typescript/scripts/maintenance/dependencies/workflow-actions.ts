/**
 * @author WMXPY
 * @package Scripts
 * @namespace Scripts_Maintenance_Dependencies
 * @description Workflow Actions
 */

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { minimumReleaseAge } from "./package-manager.ts";
import { repositoryRoot } from "./process.ts";

export const workflowDirectory = resolve(repositoryRoot, "../../.github/workflows");
export const workflowFiles = () => readdirSync(workflowDirectory).filter((file) => /\.ya?ml$/.test(file));
const pin =
    /^([ \t]*(?:- )?uses:[ \t]+)([\w.-]+\/[\w.-]+)((?:\/[\w.-]+)*)@(?:([a-f0-9]{40})[ \t]+# )?(v\d+(?:\.\d+\.\d+)?)[ \t]*$/gm;

export function eligibleTags(repo: string, rows: string, cutoff: number): string[] {
    const tags: string[] = [];
    for (const row of rows.split("\n")) {
        const [tag, published] = row.split("\t");
        if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
            continue;
        }
        const time = Date.parse(published);
        if (!Number.isFinite(time)) {
            console.warn(`Skipping ${repo}@${tag}: missing or invalid publication time`);
        } else if (time <= cutoff) {
            tags.push(tag);
        }
    }
    return tags;
}

export function pinActions(
    source: string,
    releases: (repo: string) => string[],
    commit: (repo: string, tag: string) => string,
): string {
    return source.replace(pin, (line, prefix, repo, path, sha, version: string) => {
        const major = version.split(".")[0];
        const tag = releases(repo)
            .filter((name) => /^v\d+\.\d+\.\d+$/.test(name) && name.startsWith(major + "."))
            .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
        if (!tag) {
            console.warn(`No eligible release for ${repo}@${major}, keeping current reference`);
            return line;
        }
        if (sha && tag.localeCompare(version, "en", { numeric: true }) <= 0) {
            return line;
        }
        const target = commit(repo, tag);
        if (!/^[a-f0-9]{40}$/.test(target)) {
            throw new Error(`Invalid release commit for ${repo}@${tag}`);
        }
        return `${prefix}${repo}${path}@${target} # ${tag}`;
    });
}

function api(endpoint: string, field: string, ...options: string[]) {
    return execFileSync("gh", ["api", "--hostname", "github.com", ...options, "repos/" + endpoint, "--jq", field], {
        encoding: "utf8",
    }).trim();
}

export async function updateActions(dryRun: boolean): Promise<number> {
    const cutoff = Date.now() - minimumReleaseAge() * 60_000;
    const changes = new Map<string, string>();
    const tags = new Map<string, string[]>();
    const commits = new Map<string, string>();
    for (const filename of workflowFiles()) {
        const file = resolve(workflowDirectory, filename);
        const current = readFileSync(file, "utf8");
        const updated = pinActions(
            current,
            (repo) => {
                if (!tags.has(repo)) {
                    tags.set(
                        repo,
                        eligibleTags(
                            repo,
                            api(
                                repo + "/releases?per_page=100",
                                ".[] | select(.draft == false and .prerelease == false) | [.tag_name, .published_at] | @tsv",
                                "--paginate",
                            ),
                            cutoff,
                        ),
                    );
                }
                return tags.get(repo)!;
            },
            (repo, tag) => {
                const key = repo + "/commits/" + tag;
                if (!commits.has(key)) {
                    commits.set(key, api(key, ".sha"));
                }
                console.log(`${filename}: ${repo} -> ${tag}`);
                return commits.get(key)!;
            },
        );
        if (updated !== current) {
            changes.set(file, updated);
        }
    }
    if (!dryRun) {
        for (const [file, content] of changes) {
            writeFileSync(file, content);
        }
    }
    return changes.size;
}
