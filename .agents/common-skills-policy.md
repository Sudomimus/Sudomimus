# Common Skills Repository Policy

## Repository profile

- Repository purpose: Hosts Sudomimus client SDKs across languages and framework integrations, as described in `docs/README.md` and `CONTRIBUTING.md`.
- Artifact language: English, per `CONTRIBUTING.md`.
- User communication language: Follow the user; this user requested Chinese.
- Applicable instructions: Discover root and nearer `AGENTS.md` files; also follow `CONTRIBUTING.md`.
- Validation command: Not configured as one full-repository command; per-language commands are documented in `Makefile` and `.github/workflows/`.

## Dependency maintenance

Run `make organize update-all iud` once at the repository root for all SDKs,
examples and workflow actions. See [repository maintenance](../docs/sdk-publishing.md#repository-maintenance)
for prerequisite tools, version constraints and validation. Preview with
`make update-all ARGS=--dry-run`.

## TypeScript SDK versioning

The release workspace is `sdks/typescript`. From the repository root,
`make version-dry-run ARGS=--verbose` previews changesets and dependency-driven
versions without writing. Package release histories use UTC quarters under
each package's `.changeset/history/`. See the [release contract](../docs/sdk-publishing.md).

## Documentation and terminology

- Documentation index: `docs/README.md` is the repository overview and links to language-specific guides; see `docs/` and each SDK README for additional guidance.
- Current-contract sources: `specs/README.md` and the OpenAPI files under `specs/` define public API contracts. SDK package READMEs and tests describe each SDK surface.
- Canonical terminology: Not configured; follow the public contract and established package documentation.
- Working documents: `working/` holds temporary, non-authoritative working documents; remove them when no longer needed.
- Audit context: Follow the [audit policy](audit-policy.md) for report storage and verification.
- Inline documentation updates: Update the owning README or guide when directly required by a requested API or behavior change.
- Prohibited documentation patterns: Not configured.

## Decision records

- Decision-record directory: Not configured.
- Decision-record guide: Not configured.
- Numbering and filename convention: Not configured.
- Decision threshold: Use the common-skill threshold for durable, cross-cutting decisions whose rationale would otherwise be hard to recover.
- Relationship to current contracts: Decision records, if later configured, explain rationale and do not override the public API contracts in `specs/`.
- Replacement-link style: Follow the touched document's existing link style.

## Git repositories and commits

- Root repository: Sudomimus SDK repository at `.`.
- Included nested repositories: SDK commit plans include `specs/`, the `sudomimus/sudomimus-spec` submodule.
- Excluded repositories and paths: The separate core monorepo is outside the scope of SDK-only work.
- Nested-repository commit order: Commit changes in `specs/` before recording the new submodule revision in the SDK repository.
- Status and history inspection: Inspect the SDK root within the user's authorized scope. For commit plans, also inspect the `specs/` worktree and its gitlink in the SDK root.
- Commit plan modes: Compact, Balanced, and Detailed; Balanced is the default.
- Commit identity: Use the effective Git author and committer identity without changing Git configuration; stop if required identity values are missing.
- Commit message convention: English, why-focused messages of one or two sentences per `CONTRIBUTING.md`; recent history commonly uses prefixes such as `docs:`, `chore:`, and `feat:`.
- Staging restrictions: Stage only planned paths or explicitly named hunks in their owning repository.
- Verification before commit: Run `git diff --cached --check` and targeted checks for the changed language or package, using supported `Makefile` targets or the corresponding CI workflow.
- Post-commit actions: Do not push, amend, rebase, reset, or discard changes unless the user separately requests it.

## Plan discussion and review

- Repository exploration: Prefer the relevant contract, implementation, tests, READMEs, `Makefile`, and CI workflow before asking; ask only for material unresolved choices.
- Required review authority: Applicable `AGENTS.md` files, `CONTRIBUTING.md`, `docs/README.md`, SDK documentation, `specs/README.md` as read-only contract context, `Makefile`, CI workflows, and configured decision records (none currently).
- Independent plan review: Disabled unless the user asks for delegation.
- Documentation during grilling: Update documentation only when directly requested or required by an agreed change, and only in an included repository.

## Handoff

- Output location: `/private/tmp`.
- Filename convention: `sudomimus-handoff-YYYY-MM-DD-HHMMSS.md`.
- Required sections: Summary, decisions, repository state, verification, and remaining work.
- Sensitive information: Exclude secrets, credentials, private keys, and token values.
- Existing-artifact references: Prefer repository-relative paths and direct links to existing artifacts.
