# @sudomimus/native

Access keys require an acs_k_ UUID v4 identifier and an acs_t_ secret with 64 lowercase hexadecimal characters. The SDK withholds expired handoffs and invalid Steam terms while preserving the denial reason. Check the handoff expiry again before presenting a delayed action.

TypeScript SDK for the [Sudomimus](https://sudomimus.com) Native API — the direct-issue gateway for native clients (desktop apps, games, headless processes). The client presents a Steam ticket, access key, or signed Ed25519 public-key assertion and receives application access + refresh tokens in one round trip.

Each direct-issue method checks the application anchor, both tokens, and
the requirement and consent state of all five claims. A missing or blank
credential or an invalid claim throws `TypeError`. HTTP denials continue to
raise `NativeApiError`.

## Install

```bash
npm install @sudomimus/native
# or
pnpm add @sudomimus/native
```

## Usage

```typescript
import { NativeClient } from "@sudomimus/native";

const client = new NativeClient();

// const client = new NativeClient({ baseUrl: "https://native.example.com" });
```

### Steam ticket

Acquire the ticket via Steamworks, hex-encode the bytes, and exchange it for tokens. The identity string passed to `GetAuthTicketForWebApi` MUST be exactly `"sudomimus"` — exported as `STEAM_TICKET_IDENTITY`.

```typescript
import { NativeClient, STEAM_TICKET_IDENTITY } from "@sudomimus/native";

// 1. ISteamUser::GetAuthTicketForWebApi(STEAM_TICKET_IDENTITY)
// 2. Wait for the GetTicketForWebApiResponse_t callback.
// 3. Hex-encode the ticket bytes.

const tokens = await client.directIssueSteamTicket({
    applicationAnchor: "your-app-anchor",
    steamTicketHex: "deadbeef...",
    steamAppId: 480,
});

console.log("Sign-in completed.");
```

### Access key

Trade an access-key credential (issued in the admin console) for tokens. Intended for long-lived headless callers — CI runners, server-to-server scripts, automation.

```typescript
const tokens = await client.directIssueAccessKey({
    applicationAnchor: "your-app-anchor",
    accessKeyIdentifier: "acs_k_01890c5e-1234-4abc-9def-0123456789ab",
    accessKeySecret: "acs_t_<64-char lowercase hex secret>",
});
```

### Public key

Provide the registered `pky_...` ID and an Ed25519 signing callback. The SDK binds the exact body bytes, creates a fresh 60-second assertion and 128-bit `jti`, and sends both atomically:

```typescript
const tokens = await client.directIssuePublicKey(
    { applicationAnchor: "your-app-anchor" },
    {
        keyId: "pky_...",
        sign: async (input) => myEd25519Signer.sign(input), // raw 64-byte signature
    },
);
```

### Renewing tokens

The issued tokens share the shape of those minted by Connect's `/redeem`. Use [`@sudomimus/session`](../session)'s `/refresh` to renew the access token without re-presenting a Steam ticket or access key, and [`@sudomimus/token`](../token) to verify the issued JWTs.

### Error handling

All non-2xx HTTP responses surface as `NativeApiError`:

```typescript
import { NativeApiError } from "@sudomimus/native";

try {
    await client.directIssueAccessKey({ /* ... */ });
} catch (err) {
    if (err instanceof NativeApiError) {
        console.error(err.status, err.reason);
    }
}
```

The Native service returns `{ "reason": "<code>" }` for known failures. All access-key credential failures collapse into an opaque `401 AccessKeyDirectDenied`; policy rejections surface as `403`; and `409` distinguishes `ReplayProtectionAlreadySeen` from `AuthorizationArtifactStale`. Steam and access-key admission budgets or failure circuits return `429` with an empty body; unavailable admission counters return a bodyless `503`. Back off before retrying. For `429`, `503`, and `PRIVATE_*` symbols, `err.reason` and `err.body` are both `undefined` and only `err.status` carries signal.

## Claims & errand recovery

A successful direct-issue response includes the current application policy
and the user's consent state in `claims`. Read shared profile values from
Session UserInfo.

```typescript
const tokens = await client.directIssueAccessKey({ /* ... */ });
// tokens.claims.email.requirement -> "SYNTHETIC_ONLY" | "OFF" | "OPTIONAL" | "REQUIRED" | "SYNTHETIC_FALLBACK"
// tokens.claims.email.state       -> "UNKNOWN" | "GRANTED" | "DENIED"
```

When an application **requires** a claim the user hasn't granted (or the account lacks the data), direct-issue can't prompt — it throws a `403` whose body carries an **errand** handoff: a short-lived browser URL where the user grants consent / completes the data. Open it, poll `errandStatus`, then retry:

```typescript
try {
    return await client.directIssueAccessKey(request);
} catch (err) {
    if (err instanceof NativeApiError && err.body && "errand" in err.body && err.body.errand) {
        // Open err.body.errand.url in the user's browser (consent / data entry).
        // err.body.claims tells you what is still owed.
        let status = "PENDING";
        while (status === "PENDING") {
            await sleep(2000);
            ({ status } = await client.errandStatus(err.body.errand.errandKey));
        }
        if (status === "COMPLETED") {
            return await client.directIssueAccessKey(request);
        }
    }
    throw err;
}
```

`errandStatus` is a pure read (safe to poll every ~2s); unknown/expired keys report `EXPIRED`. A retried direct-issue re-hands the same `errandKey` while the ticket has ≥ 15 min left, so polling state never splits.

## Types

HTTP request, response, and error types are generated from [`specs/native.yaml`](../../../../specs/native.yaml) and re-exported by name:

```typescript
import type {
    DirectIssueSteamTicketRequest,
    DirectIssueSteamTicketResponse,
    DirectIssueAccessKeyRequest,
    DirectIssueAccessKeyResponse,
    DirectIssuePublicKeyRequest,
    DirectIssuePublicKeyResponse,
    PublicKeyCredential,
    ClaimsStateView,
    ClaimRequirementStateView,
    ErrandHandoff,
    ErrandStatusResponse,
    DirectIssueDeniedError,
    NativeErrorBody,
} from "@sudomimus/native";
```

## License

[MIT](../../../../LICENSE)

## Basic Terms confirmation

If Steam direct issue returns `403 LegalAgreementRequired`, use `agreement`
from the error body. Render the complete `document` from one locale, including
its table and links, and obtain explicit confirmation. Request a fresh Steam
ticket and send `agreementAcceptance` with the displayed `requiredRevision`,
the selected `locale`, its `contentSha256`, and `confirmed: true`.

A `409 LegalAgreementRevisionMismatch` carries the current `requiredRevision`.
Start a fresh attempt to retrieve the current challenge and ask the player to
confirm that version. For AccessKey or PublicKey, display `termsUrl` and ask the
account holder to accept the terms during a browser sign-in before retrying.

A generic error can omit `reason`. Check that `body` exists and narrow the
union with `"agreement" in body` before reading the optional Steam challenge.
Use `SteamAgreementAcceptance` for the retry data.

[Package release history](.changeset/history/)
