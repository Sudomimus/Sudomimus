# Sudomimus TypeScript SDKs

This workspace contains the TypeScript and JavaScript SDKs for the
[`@sudomimus`](https://www.npmjs.com/org/sudomimus) scope. The source and
examples can lead npm releases. Check the installed package version and its
bundled README before using a feature.

## Runtime

Use Connect, Session and Token in Node.js. Their entry points import Node
cryptography modules. Keep application credentials on the server and invoke
Connect through a backend in browser applications. Device uses Fetch and AbortSignal. Its runtime imports only the shared
response checks and token store from `@sudomimus/session/public-client`.
Neither entry requires Node built-ins.

## Packages

| Package | Spec | Purpose |
| --- | --- | --- |
| [`@sudomimus/connect`](packages/connect) | [`specs/connect.yaml`](../../specs/connect.yaml) | Inquiry lifecycle (Establish / StatusPoll / Redeem / Info) |
| [`@sudomimus/device`](packages/device) | [`specs/device.yaml`](../../specs/device.yaml) | Device authorization for public clients (DeviceAuthorize / DeviceToken) |
| [`@sudomimus/token`](packages/token) | — | Parse and verify Account / Workload access and refresh JWTs |
| [`@sudomimus/native`](packages/native) | [`specs/native.yaml`](../../specs/native.yaml) | Direct-issue (Steam / access key / public key) |
| [`@sudomimus/session`](packages/session) | [`specs/session.yaml`](../../specs/session.yaml) | Session lifecycle (Refresh / Introspect / Logout / RevokeAll) |

## Framework integrations

These packages use the ordinary Connect callback and Session APIs. They are not OIDC clients.

| Package | Purpose |
| --- | --- |
| [`@sudomimus/web`](packages/web) | Shared server-side login/session core and storage contract |
| [`@sudomimus/nextjs`](packages/nextjs) | Next.js App Router handlers |
| [`@sudomimus/react-router`](packages/react-router) | React Router Framework Mode loaders/actions |
| [`@sudomimus/nuxt`](packages/nuxt) | Nuxt server routes on the Node/Nitro preset |

## Develop

Run `pnpm format` to format the TypeScript SDK and examples with Oxfmt.
Validation runs `pnpm format:check` with four spaces, a 120-column print width
and `objectWrap: "collapse"`. Oxlint runs type-aware JavaScript and TypeScript
checks.

```bash
nvm use "$(cat sdks/typescript/.nvmrc)"
pnpm install --frozen-lockfile
cd sdks/typescript
pnpm generate
pnpm compile
pnpm lint
pnpm test
pnpm coverage
```

Generated files live in `packages/*/src/_generated/` and are checked in. After editing a spec, run `pnpm generate` and commit the regenerated files.

See [SDK publishing](../../docs/sdk-publishing.md) for package changesets, quarterly histories, maintenance, and the Node 26 CI workflow.

## Find callers across packages

From `sdks/typescript`, initialize the local CodeGraph index once per checkout.
The first invocation downloads the pinned CLI through pnpm.

```sh
pnpm codegraph init --yes
pnpm codegraph callers 'ConnectWeb.callback'
```

Run `pnpm codegraph sync` after source changes. Use a qualified method name to
find its callers and test references across workspace packages. Check the
[repository examples](../../examples/README.md) separately when changing a public interface.
