/**
 * @author WMXPY
 * @package Native
 * @namespace Root
 * @description Recovery
 */

import type { DirectIssueDeniedError } from "./declare.js";

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function positive(value: unknown): boolean {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function https(value: unknown): boolean {
    return typeof value === "string" && URL.canParse(value) && new URL(value).protocol === "https:";
}

function strings(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function section(value: unknown): boolean {
    if (!record(value) || typeof value.heading !== "string" || !strings(value.paragraphs)) {
        return false;
    }
    const { table, link } = value;
    if (link !== undefined && (!record(link) || typeof link.label !== "string" || !https(link.url))) {
        return false;
    }
    return (
        table === undefined ||
        (record(table) &&
            typeof table.caption === "string" &&
            typeof table.footer === "string" &&
            strings(table.columns) &&
            table.columns.length > 0 &&
            Array.isArray(table.rows) &&
            table.rows.every(
                (row: unknown) =>
                    Array.isArray(row) &&
                    row.every(
                        (cell: unknown) =>
                            record(cell) &&
                            typeof cell.text === "string" &&
                            (cell.url === undefined || https(cell.url)),
                    ),
            ))
    );
}

function readable(locale: unknown): boolean {
    if (!record(locale) || !record(locale.document)) {
        return false;
    }
    const doc = locale.document;
    return (
        typeof locale.contentSha256 === "string" &&
        /^[0-9a-f]{64}$/u.test(locale.contentSha256) &&
        https(locale.versionUrl) &&
        doc.schemaVersion === 1 &&
        typeof doc.title === "string" &&
        !!doc.title.trim() &&
        Array.isArray(doc.sections) &&
        doc.sections.length > 0 &&
        doc.sections.every(section)
    );
}

function validAgreement(value: unknown): boolean {
    return (
        record(value) &&
        value.documentType === "BASIC_TERMS" &&
        positive(value.requiredRevision) &&
        positive(value.requiredAcceptanceEpoch) &&
        record(value.locales) &&
        readable(value.locales["en-US"]) &&
        readable(value.locales["zh-CN"])
    );
}

// Keep the denial and its reason even when a recovery action cannot be offered.
export function checkRecovery(body: DirectIssueDeniedError, steam: boolean): void {
    const { reason, errand } = body;
    const claimGate = reason === "ClaimConsentRequired" || reason === "RequiredClaimDataMissing";
    if (
        !claimGate ||
        typeof errand?.errandKey !== "string" ||
        !errand.errandKey.trim() ||
        !https(errand.url) ||
        typeof errand.expiresAt !== "string" ||
        !(Date.parse(errand.expiresAt) > Date.now())
    ) {
        delete body.errand;
    }
    if (!steam || reason !== "LegalAgreementRequired" || !body.agreement || !validAgreement(body.agreement)) {
        delete body.agreement;
    }
    if (steam || reason !== "LegalAgreementRequired" || !https(body.termsUrl)) {
        delete body.termsUrl;
    }
}
