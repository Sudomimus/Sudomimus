/**
 * @author WMXPY
 * @package Session
 * @namespace Root
 * @description Public Client
 */

import type { ClaimRequirementStateView, ClaimsStateView, HealthResponse } from "./declare.js";

export * from "./token-store.js";

const claimKeys: readonly (keyof ClaimsStateView)[] = ["email", "firstName", "lastName", "avatar", "avatarAnimation"];
const requirements = new Set<ClaimRequirementStateView["requirement"]>([
    "SYNTHETIC_ONLY",
    "OFF",
    "OPTIONAL",
    "REQUIRED",
    "SYNTHETIC_FALLBACK",
]);
const states = new Set<ClaimRequirementStateView["state"]>(["UNKNOWN", "GRANTED", "DENIED"]);

export function hasCompleteClaims(claims: Partial<ClaimsStateView> | null | undefined): boolean {
    return claimKeys.every((key) => {
        const claim = claims?.[key];
        return Boolean(claim && requirements.has(claim.requirement) && states.has(claim.state));
    });
}

export function validateHealth(value: { status: string; service: string; version: string } | null): HealthResponse {
    if (value?.status !== "ok" || typeof value.service !== "string" || typeof value.version !== "string") {
        throw new TypeError("Invalid health response.");
    }
    return { status: value.status, service: value.service, version: value.version };
}
