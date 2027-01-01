# SDK publishing

## TypeScript SDKs

Use Node 26 from `sdks/typescript/.nvmrc` and the pnpm version in the root
`package.json`. Run `pnpm install --frozen-lockfile` once at the repository root
before validation. The SDKs and private Node and React examples share one
lockfile. The examples link local SDKs through `workspace:*` and keep their
own compiler versions. Run Make commands from the repository root.
Release tooling discovers public SDKs and framework integrations under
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

## Repository maintenance

Use Node 26 from `sdks/typescript/.nvmrc`, pnpm, cloc, the authenticated
GitHub CLI, Python 3.9+ with uv, the .NET SDK with solution XML support,
Go, JDK 17 and Gradle 8.14.3 on PATH. With mise, the toolchain can also be
selected for one command using
`mise exec go@1.26 java@temurin-17 gradle@8.14.3 -- make organize update-all iud`.

From the repository root:

- `make depcheck` reports available updates and returns nonzero when any are
  available. `make update-all ARGS=--dry-run` previews the update without
  changing the checkout.
- `make organize update-all iud` refreshes TypeScript ordering, line counts
  and source headers, updates dependencies and Actions, then installs and
  reconciles the workspaces. It does not publish or bump SDK versions.
- `make update-dependencies` and `make update-actions` can run separately.
  Action releases stay on the existing major and use full commit SHAs.
  `make update-self` updates the TypeScript SDK pnpm pin.

### Seven-day release age

Automatic updates require at least 168 hours since publication. Preview and
apply use the same age policy. Existing pins stay in place when no eligible
upgrade is available. Review urgent fixes separately before explicitly
approving a manual early update.

| Update | Source of release age |
| --- | --- |
| TypeScript SDK and Node and React examples | pnpm workspace `minimumReleaseAge: 10080` (minutes) |
| pnpm and GitHub Actions | SDK workspace cutoff applied to npm publication times and GitHub release `published_at` |
| Python SDK and CLI | uv `exclude-newer = "1 week"` |
| Direct NuGet references | NuGet registration `published` for listed versions |
| Explicit Gradle dependencies | Maven Central timestamp for the exact artifact version |
| Direct Go modules | Public Go proxy `Last-Modified` for the version's `.mod` file, as evidence of availability independent of commit time |

The custom selectors skip and report candidates with missing or invalid
dates. The age check covers versions chosen by maintenance. It does not
recheck every transitive dependency during restore or downgrade existing pins.
Run `python3 scripts/operation/test-maintain-dependencies.py` and
`pnpm -C sdks/typescript test:tooling` to check the selection rules.

The TypeScript SDK applies stable same-major updates to its catalog and
respects its ignore list. The Node and React
examples update within their declared ranges, including transitive packages.
Both Python locks use uv's one-week cutoff and local SDK sources. Django
uses the SDK environment. The CLI uses its own lock. These changes do not
raise Python consumers' minimum versions.

NuGet package references and explicit Gradle coordinates stay on their
current stable major. Review major upgrades separately. Both C# examples
restore local project references. Keep the Godot SDK aligned with the
minimum editor version. Go updates direct modules within the module's Go
version requirement and runs `go mod tidy`. Java resolves dependencies by
building test classes. Validate the affected SDKs and examples using their
CI commands before committing.

## PyPI and NuGet

On a push to `master` that touches `sdks/python/packages/*/pyproject.toml`,
the Python workflow compares each package's `project.version` with the push
base. It publishes new packages and changed versions in dependency order.
A dependency or metadata edit with the same version skips publication and
keeps the Django integration tests enabled. Python CI runs the unit suite
on release pushes. To preview selection from a checkout at the proposed tip,
run `python3 scripts/operation/check-publish-order.py python --since <full-base-sha>`
with Python 3.11 or later.

The C# workflow publishes packages with changes to `sdks/csharp/src/*/*.csproj`
on `master`. Each language runs one release at a time and can keep up to
100 runs waiting. Review version fields before pushing.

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
