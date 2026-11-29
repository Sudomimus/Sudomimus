# Sudomimus TypeScript SDKs

This workspace hosts the TypeScript / JavaScript SDKs published to npm under the [`@sudomimus`](https://www.npmjs.com/org/sudomimus) scope.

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

```bash
cd sdks/typescript
nvm use
pnpm install --frozen-lockfile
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
