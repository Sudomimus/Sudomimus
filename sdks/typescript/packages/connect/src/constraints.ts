/**
 * @author WMXPY
 * @package Connect
 * @namespace Root
 * @description Constraints
 */

import type { EstablishRequest } from "./declare.js";
import { ConnectConfigError } from "./error.js";

function requireList(values: unknown, key: string): asserts values is unknown[] {
    if (!Array.isArray(values) || values.length === 0) {
        throw new ConnectConfigError(key + " requires a nonempty list.");
    }
}

export function validateEstablish(request: EstablishRequest): void {
    for (const key of ["authenticationConstraints", "realizeConstraints", "returnMethods"] as const) {
        if (request[key] !== undefined) {
            requireList(request[key], key);
        }
    }
    for (const rule of request.authenticationConstraints ?? []) {
        if (rule.method === "STEAM_TICKET") {
            const ids = rule.payload.allowedSteamAppIds;
            requireList(ids, "allowedSteamAppIds");
            if (
                ids.length > 128 ||
                new Set(ids).size !== ids.length ||
                ids.some((id) => !Number.isInteger(id) || id < 1 || id > 0xffffffff)
            ) {
                throw new ConnectConfigError("Invalid Steam application IDs.");
            }
        }
        if (rule.method.endsWith("_BYOA") || rule.method === "ENTERPRISE_FEDERATION_APPLICATION_MANAGED") {
            const anchor = "connectorAnchor" in rule.payload && rule.payload.connectorAnchor;
            if (typeof anchor !== "string" || !anchor.trim()) {
                throw new ConnectConfigError("Missing connectorAnchor for " + rule.method);
            }
        }
    }
    for (const rule of request.realizeConstraints ?? []) {
        if (rule.constraintType === "EVERYONE") {
            if (Object.keys(rule.payload).length) {
                throw new ConnectConfigError("EVERYONE requires an empty payload.");
            }
            continue;
        }
        const key = {
            EMAIL: "allowedEmails",
            STEAM_ID: "allowedSteamIds",
            ACCOUNT_ALIAS: "allowedAccountAliases",
            SECTOR_SUBJECT: "allowedSectorSubjects",
        }[rule.constraintType];
        const payload: Record<string, unknown> = rule.payload;
        const values = payload[key];
        requireList(values, key);
        if (
            Object.keys(payload).length !== 1 ||
            values.some(
                (value) =>
                    typeof value !== "string" ||
                    (rule.constraintType === "STEAM_ID" && !/^(?:\*|[0-9]{1,20})$/u.test(value)),
            )
        ) {
            throw new ConnectConfigError("Invalid " + key + " constraint.");
        }
    }
}
