/**
 * @author WMXPY
 * @package Scripts
 * @namespace Scripts_Workspace
 * @description Package Manifest
 */

export type PackageManifest = {
    readonly name: string;
    readonly private?: boolean;
    readonly version?: string;
    readonly dependencies?: Record<string, string>;
    readonly optionalDependencies?: Record<string, string>;
    readonly peerDependencies?: Record<string, string>;
};

export function parseManifest(raw: string, file: string): PackageManifest {
    const value: unknown = JSON.parse(raw);
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        !("name" in value) ||
        typeof value.name !== "string"
    ) {
        throw new Error(`Invalid package manifest: ${file}`);
    }
    for (const key of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
        if (!(key in value)) {
            continue;
        }
        const ranges: unknown = Reflect.get(value, key);
        if (!ranges || typeof ranges !== "object" || Array.isArray(ranges)) {
            throw new Error(`Invalid ${key} in ${file}`);
        }
        for (const [name, range] of Object.entries(ranges)) {
            if (typeof range !== "string" || !range.trim()) {
                throw new Error(`Invalid ${key}.${name} in ${file}`);
            }
        }
    }
    return value as PackageManifest;
}
