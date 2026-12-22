# Repository Instructions

## Project layout

- `sdks/` contains the TypeScript (pnpm), Python (uv), C# (.NET), Go, and Java client SDKs.
- `examples/` contains SDK usage examples; `docs/` contains guides and publishing documentation.
- `specs/` is the OpenAPI contract submodule. `.github/workflows/` contains CI and package publishing workflows; the root `Makefile` provides local commands.

## Example interfaces

Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.
Give each action one clear place.
Show guidance only when it adds information the interface cannot convey.

## Sources of truth

- Follow `CONTRIBUTING.md` and `.agents/common-skills-policy.md`. For audit work, also follow `.agents/audit-policy.md`.

## Scope and validation

- Preserve unrelated work in the checkout. SDK commit plans include `specs/` under the [Git policy](.agents/common-skills-policy.md#git-repositories-and-commits).
  Other changes to `specs/` and work in the separate core monorepo require explicit task scope.
- Use the relevant `Makefile` targets and `.github/workflows/ci-*.yml` for validation. There is no single full-repository validation command.
- When changing an SDK interface, check its direct consumers and relevant examples.
  For TypeScript interfaces, use the [CodeGraph caller lookup](sdks/typescript/README.md#find-callers-across-packages) to locate consumers in the workspace. Check repository examples separately.

For TypeScript SDK changes, follow [SDK publishing](docs/sdk-publishing.md).
Use the workspace Node 26 pin. Record changes to published behavior in a
TypeScript changeset and preview direct and dependency-driven releases before
handoff. Tooling-only changes can be verified with an empty release plan.

## Git commits and pushes

- Do not commit changes unless the user explicitly authorizes a commit.
- Do not push changes unless the user explicitly authorizes a push. Permission to commit does not imply permission to push.
- Requests to implement, fix, or validate work do not authorize either action. Leave changes uncommitted by default.
- Do not publish packages or trigger deployments unless the user explicitly authorizes that action.
