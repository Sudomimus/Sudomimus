# SDK publishing

## TypeScript SDKs

Use Node 26 from `sdks/typescript/.nvmrc` and the pnpm version in
`sdks/typescript/package.json`. Run Make commands from the repository root.
The TypeScript workspace discovers public SDKs and framework integrations under
`sdks/typescript/packages/*`. Each package owns its semantic version.

### Preparing versions

1. Record an English release note with `make changeset`. For a scripted note,
   use `make changeset TARGET=packages/token BUMP=patch SUMMARY="Describe the SDK change."`.
   One Markdown note in `sdks/typescript/.changeset/` may specify multiple workspace
   paths with individual bumps. Tooling-only changes need no package release.
2. Run `make version-dry-run ARGS=--verbose` to review versions before writing.
   The highest requested bump wins per package. Exact runtime `workspace:*`
   dependencies propagate patch releases through consumers. Caret ranges propagate
   when the new version is outside the published range. The planner skips the
   SDK's reserved uniform and staircase digit versions.
3. Run `make version-packages` to update manifests, consume pending notes, and
   write each affected package's UTC-quarter `.changeset/history/YYYY-QN/CHANGELOG.md`
   and `ledger.yaml`. The ledger records the previous version, bump, date, and note
   digests. Dependency-only changes are described in the changelog. The migration
   baseline records the existing manifest version and starts with an empty ledger.
   Review the manifests, notes and histories together. If a process terminates
   during application, inspect the working files before clearing its abandoned
   `.changeset/.version-lock` directory.

### Validating and publishing

`make validate-typescript` checks release plans, workflow conventions, tooling,
lint, compilation, and SDK tests. CI also regenerates the OpenAPI models and
checks the Node and React examples. TypeScript pull requests use the reusable
Node 26 workflow. Before npm publication, the workflow checks generated sources, examples, types, lint and SDK unit tests. Local and pull-request validation also exercise the release tool against a fixture workspace.

Use `make pack` to build tarballs in `sdks/typescript/artifacts/` or
`make publish-dry-run TARGET=packages/web` to preview a publication. The
publish and packing commands accept comma-separated workspace paths or full
npm package names. Omitting the target selects all public packages. Include
unpublished dependencies of an explicitly selected package in the selection.

The `publish-typescript.yml` workflow checks for a changed public version on
push. A manual dispatch on `master` can resume a release. The publish job
runs after validation and uses npm OIDC. Packages publish one at a time in workspace dependency order. Recursive pnpm publication skips
versions already on npm.
Only the publish job receives `id-token: write`.

Each npm package needs a Trusted Publisher for `Sudomimus/Sudomimus`,
workflow `publish-typescript.yml`, no environment, with direct publishing
enabled. For a new package, the owner can run `make publish-initial`
interactively to bootstrap public packages at `0.0.0` and configure trust.
For an existing package, preview the selection with
`make publish-initial TARGET=@sudomimus/token ARGS="--trust-only --dry-run"`.
Use `--trust-only` to configure its trust after reviewing the preview.

### Maintenance

`make depcheck` reports dependency and TypeScript workflow Action updates.
`make update-all ARGS=--dry-run` previews dependency and Action changes.
`update-dependencies`, `update-actions` and `update-self` can run separately.
Action updates use the GitHub CLI to resolve stable releases to full commit
SHAs in the two TypeScript workflows. `iud` installs, updates within existing
constraints, deduplicates, and updates pnpm. `sort-all` normalizes dependency
and workspace ordering. `make organize` also refreshes the cloc inventory
and source headers. Run validation after applying maintenance updates.

## PyPI and NuGet

A push to `master` triggers the Python release workflow for changes to
`sdks/python/packages/*/pyproject.toml` and the C# release workflow for changes to
`sdks/csharp/src/*/*.csproj`. Each language runs one release at a time
and can keep up to 100 runs waiting. Each release runs SDK unit tests and publishes the packages changed by that push
in dependency order. Python CI uses the unit suite on release-manifest pushes. Other source pushes and pull requests also exercise the Django integration. Review version fields before
pushing.

For PyPI, set the GitHub Actions repository secret `UV_PUBLISH_TOKEN`.

The [release order checker](../scripts/operation/check-publish-order.py) owns
both package lists. The publish workflows and the local `deploy-all-python`
and `deploy-all-csharp` targets use its output. Update the order there when
adding a package or changing a dependency. Both CI jobs check manifests, dependency
order, and local publish and dry-run targets on pull requests. The local C#
release also requires Python 3.9 or later.

To inspect either order offline from the repository root, use Python 3.11 or later.

```sh
python3 scripts/operation/check-publish-order.py python
python3 scripts/operation/check-publish-order.py csharp
```

For NuGet, configure [Trusted Publishing](https://learn.microsoft.com/en-us/nuget/nuget-org/trusted-publishing)
on nuget.org for the owner of the `Sudomimus.*` packages. Select GitHub Actions,
enter repository owner `Sudomimus`, repository `Sudomimus`, and workflow file
`publish-csharp.yml`. Leave the environment blank.

Set the GitHub Actions repository secret `NUGET_USER` to the nuget.org profile
name of the user who created the policy. The publish job exchanges its GitHub
OIDC token for a temporary NuGet API key after tests pass. Remove the old
`NUGET_API_KEY` repository secret once the migration is verified.

To retry a failed NuGet release, open **Actions → Publish C# SDKs → Run workflow**
and select `master`. Verify the current source and package versions first.
The manual run builds all four packages from the selected `master` revision in
dependency order and skips versions already published on NuGet. It does not
restore the failed run's commit. Other branches and tags skip the publish job.

Update fixed inter-package dependency versions in the same change as their
dependencies. Update `sdks/python/uv.lock` after changing Python package
metadata; the publish workflow requires the lockfile to be current.

Pack a dependency and its workspace consumers together when their published
manifests pin exact versions. Verify that the Next.js, Nuxt, and React Router
tarballs reference the new `@sudomimus/web` package. Check the generated Python
wheel dependencies against the updated lockfile.

Go keeps its test workflow but has no publish workflow here. Java currently has
local Maven publishing only.
