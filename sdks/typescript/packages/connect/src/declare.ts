/**
 * @author WMXPY
 * @package Connect
 * @namespace Root
 * @description Declare
 */

import type { components, paths } from "./_generated/schema.js";

export type ConnectSchemas = components["schemas"];
export type ConnectPaths = paths;

export type HealthResponse = components["schemas"]["HealthResponse"];
export type EstablishRequest = components["schemas"]["EstablishRequest"];
export type EstablishResponse = components["schemas"]["EstablishResponse"];
export type StatusPollRequest = components["schemas"]["StatusPollRequest"];
export type StatusPollResponse = components["schemas"]["StatusPollResponse"];
export type StatusPollPendingResponse = components["schemas"]["StatusPollPendingResponse"];
export type StatusPollRealizedResponse = components["schemas"]["StatusPollRealizedResponse"];
export type RedeemRequest = components["schemas"]["RedeemRequest"];
export type RedeemResponse = components["schemas"]["RedeemResponse"];
export type ClaimsStateView = components["schemas"]["ClaimsStateView"];
export type ClaimRequirementStateView = components["schemas"]["ClaimRequirementStateView"];
export type InfoRequest = components["schemas"]["InfoRequest"];
export type InfoResponse = components["schemas"]["InfoResponse"];

export type AuthenticationRuleConstraint = components["schemas"]["AuthenticationRuleConstraint"];
export type AuthenticationRuleConstraintGitLabOAuth = components["schemas"]["AuthenticationRuleConstraintGitLabOAuth"];
export type AuthenticationRuleConstraintMicrosoftOAuth =
    components["schemas"]["AuthenticationRuleConstraintMicrosoftOAuth"];
export type AuthenticationRuleConstraintGitHubOAuthByoa =
    components["schemas"]["AuthenticationRuleConstraintGitHubOAuthByoa"];
export type AuthenticationRuleConstraintDiscordOAuthByoa =
    components["schemas"]["AuthenticationRuleConstraintDiscordOAuthByoa"];
export type AuthenticationRuleConstraintGoogleOAuthByoa =
    components["schemas"]["AuthenticationRuleConstraintGoogleOAuthByoa"];
export type AuthenticationRuleConstraintGitLabOAuthByoa =
    components["schemas"]["AuthenticationRuleConstraintGitLabOAuthByoa"];
export type AuthenticationRuleConstraintXOAuthByoa = components["schemas"]["AuthenticationRuleConstraintXOAuthByoa"];
export type AuthenticationRuleConstraintBattleNetOAuthByoa =
    components["schemas"]["AuthenticationRuleConstraintBattleNetOAuthByoa"];
export type AuthenticationRuleConstraintMicrosoftOAuthByoa =
    components["schemas"]["AuthenticationRuleConstraintMicrosoftOAuthByoa"];
export type AuthenticationRuleConstraintEnterpriseFederationApplicationManaged =
    components["schemas"]["AuthenticationRuleConstraintEnterpriseFederationApplicationManaged"];
export type AuthenticationRuleConstraintEnterpriseFederationDomainManaged =
    components["schemas"]["AuthenticationRuleConstraintEnterpriseFederationDomainManaged"];
export type AuthenticationRulePasskeyUsernamelessPayload =
    components["schemas"]["AuthenticationRulePasskeyUsernamelessPayload"];
export type AuthenticationRulePasskeyReasonedPayload =
    components["schemas"]["AuthenticationRulePasskeyReasonedPayload"];
export type AuthenticationRuleEmailVerificationPayload =
    components["schemas"]["AuthenticationRuleEmailVerificationPayload"];
export type AuthenticationRuleSteamTicketPayload = components["schemas"]["AuthenticationRuleSteamTicketPayload"];
export type AuthenticationRuleSteamOpenIdPayload = components["schemas"]["AuthenticationRuleSteamOpenIdPayload"];
export type AuthenticationRuleAccessKeyDirectPayload =
    components["schemas"]["AuthenticationRuleAccessKeyDirectPayload"];
export type AuthenticationRuleGoogleOAuthPayload = components["schemas"]["AuthenticationRuleGoogleOAuthPayload"];
export type AuthenticationRuleGitHubOAuthPayload = components["schemas"]["AuthenticationRuleGitHubOAuthPayload"];
export type AuthenticationRuleDiscordOAuthPayload = components["schemas"]["AuthenticationRuleDiscordOAuthPayload"];
export type AuthenticationRuleBattleNetOAuthPayload = components["schemas"]["AuthenticationRuleBattleNetOAuthPayload"];
export type AuthenticationRuleXOAuthPayload = components["schemas"]["AuthenticationRuleXOAuthPayload"];
export type AuthenticationRuleGitHubOAuthByoaPayload =
    components["schemas"]["AuthenticationRuleGitHubOAuthByoaPayload"];
export type AuthenticationRuleDiscordOAuthByoaPayload =
    components["schemas"]["AuthenticationRuleDiscordOAuthByoaPayload"];
export type AuthenticationRuleGoogleOAuthByoaPayload =
    components["schemas"]["AuthenticationRuleGoogleOAuthByoaPayload"];
export type AuthenticationRuleOAuthConnectorPayload = components["schemas"]["AuthenticationRuleOAuthConnectorPayload"];
export type AuthenticationRuleEnterpriseFederationApplicationManagedPayload =
    components["schemas"]["AuthenticationRuleEnterpriseFederationApplicationManagedPayload"];
export type AuthenticationRuleEnterpriseFederationDomainManagedPayload =
    components["schemas"]["AuthenticationRuleEnterpriseFederationDomainManagedPayload"];

export type RealizeRuleConstraint = components["schemas"]["RealizeRuleConstraint"];
export type RealizeRuleEmailPayload = components["schemas"]["RealizeRuleEmailPayload"];
export type RealizeRuleSteamIdPayload = components["schemas"]["RealizeRuleSteamIdPayload"];
export type RealizeRuleAccountAliasPayload = components["schemas"]["RealizeRuleAccountAliasPayload"];
export type RealizeRuleSectorSubjectPayload = components["schemas"]["RealizeRuleSectorSubjectPayload"];
export type RealizeRuleEveryonePayload = components["schemas"]["RealizeRuleEveryonePayload"];

export type ReturnMethodDeclaration = components["schemas"]["ReturnMethodDeclaration"];
export type ReturnMethodCallback = components["schemas"]["ReturnMethodCallback"];
export type ReturnMethodStatusPoll = components["schemas"]["ReturnMethodStatusPoll"];
export type ReturnMethodReveal = components["schemas"]["ReturnMethodReveal"];

export type ConnectErrorBody = components["schemas"]["Error"];

export const AUTHENTICATION_METHOD = {
    PASSKEY_USERNAMELESS: "PASSKEY_USERNAMELESS",
    PASSKEY_REASONED: "PASSKEY_REASONED",
    EMAIL_VERIFICATION: "EMAIL_VERIFICATION",
    STEAM_TICKET: "STEAM_TICKET",
    STEAM_OPENID: "STEAM_OPENID",
    ACCESS_KEY_DIRECT: "ACCESS_KEY_DIRECT",
    GOOGLE_OAUTH: "GOOGLE_OAUTH",
    GITHUB_OAUTH: "GITHUB_OAUTH",
    DISCORD_OAUTH: "DISCORD_OAUTH",
    BATTLENET_OAUTH: "BATTLENET_OAUTH",
    X_OAUTH: "X_OAUTH",
    GITLAB_OAUTH: "GITLAB_OAUTH",
    MICROSOFT_OAUTH: "MICROSOFT_OAUTH",
    GITHUB_OAUTH_BYOA: "GITHUB_OAUTH_BYOA",
    DISCORD_OAUTH_BYOA: "DISCORD_OAUTH_BYOA",
    GOOGLE_OAUTH_BYOA: "GOOGLE_OAUTH_BYOA",
    GITLAB_OAUTH_BYOA: "GITLAB_OAUTH_BYOA",
    X_OAUTH_BYOA: "X_OAUTH_BYOA",
    BATTLENET_OAUTH_BYOA: "BATTLENET_OAUTH_BYOA",
    MICROSOFT_OAUTH_BYOA: "MICROSOFT_OAUTH_BYOA",
    ENTERPRISE_FEDERATION_APPLICATION_MANAGED: "ENTERPRISE_FEDERATION_APPLICATION_MANAGED",
    ENTERPRISE_FEDERATION_DOMAIN_MANAGED: "ENTERPRISE_FEDERATION_DOMAIN_MANAGED",
} as const satisfies { [K in AuthenticationMethod]?: K };
export type AuthenticationMethod = AuthenticationRuleConstraint["method"];

export const REALIZE_CONSTRAINT_TYPE = {
    EMAIL: "EMAIL",
    STEAM_ID: "STEAM_ID",
    ACCOUNT_ALIAS: "ACCOUNT_ALIAS",
    SECTOR_SUBJECT: "SECTOR_SUBJECT",
    EVERYONE: "EVERYONE",
} as const satisfies { [K in RealizeConstraintType]?: K };
export type RealizeConstraintType = RealizeRuleConstraint["constraintType"];

export const RETURN_METHOD = { CALLBACK: "CALLBACK", STATUS_POLL: "STATUS_POLL", REVEAL: "REVEAL" } as const satisfies {
    [K in ReturnMethod]?: K;
};
export type ReturnMethod = ReturnMethodDeclaration["type"];

/**
 * Signature for a BYO (bring-your-own) client-auth JWT signer.
 *
 * The signer receives the exact JSON string that will be sent on the wire
 * and MUST return a signed JWT whose `body_sha256` claim is the standard
 * base64 of `SHA-256(rawBody)` over UTF-8 bytes.
 */
export type ConnectClientAuthSigner = (rawBody: string) => Promise<string>;

export type ConnectClientAuthWithKey = {
    /** Application anchor — embedded as the JWT `iss` claim. */
    readonly applicationAnchor: string;

    /** PEM-encoded RS256 private key paired with the application's registered client-auth public key. */
    readonly privateKeyPem: string;
    readonly signer?: never;

    /**
     * JWT lifetime in seconds (`exp - iat`). Defaults to
     * {@link CLIENT_JWT_DEFAULT_LIFETIME_SECONDS}. The server rejects
     * lifetimes above {@link CLIENT_JWT_MAX_LIFETIME_SECONDS}.
     */
    readonly lifetimeSeconds?: number;

    /**
     * Override the JWT `jti` generator. Defaults to `crypto.randomUUID()`.
     * Each call MUST produce a fresh value — the server enforces single-use
     * replay protection.
     */
    readonly jtiGenerator?: () => string;
};

export type ConnectClientAuthWithSigner = {
    readonly applicationAnchor: string;
    readonly signer: ConnectClientAuthSigner;
    readonly privateKeyPem?: never;
};

export type ConnectClientAuthConfig = ConnectClientAuthWithKey | ConnectClientAuthWithSigner;

export interface ConnectClientOptions {
    baseUrl?: string;
    sessionBaseUrl?: string;
    fetch?: typeof globalThis.fetch;
    clientAuth?: ConnectClientAuthConfig;
}
