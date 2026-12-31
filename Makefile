TS_SDK := sdks/typescript
CSHARP_SDK := sdks/csharp
PYTHON_SDK := sdks/python
PYTHON_SRC := packages/sudomimus-token/src packages/sudomimus-native/src packages/sudomimus-connect/src packages/sudomimus-device/src packages/sudomimus-session/src packages/sudomimus-django/src
GO_SDK := sdks/go
JAVA_SDK := sdks/java
NUGET_SOURCE := https://api.nuget.org/v3/index.json
NUGET_PACK_DIR := $(CSHARP_SDK)/artifacts
GRADLEW := ./gradlew
BUMP_VERSION := node scripts/operation/bump-version.js
BUMP ?= patch

.PHONY: install
install:
	pnpm -C $(TS_SDK) install

include make/typescript-release.mk

SDK_MAINTENANCE := depcheck update-all update-dependencies iud
.PHONY: $(SDK_MAINTENANCE)
$(SDK_MAINTENANCE):
	python3 scripts/operation/maintain-dependencies.py $@ $(ARGS)

.PHONY: generate
generate:
	pnpm -C $(TS_SDK) run generate

.PHONY: compile
compile:
	pnpm -C $(TS_SDK) run compile

.PHONY: lint
lint:
	pnpm -C $(TS_SDK) run lint

.PHONY: test
test:
	pnpm -C $(TS_SDK) run test

.PHONY: coverage
coverage:
	pnpm -C $(TS_SDK) run coverage

.PHONY: compile-token
compile-token:
	pnpm -C $(TS_SDK) --filter=@sudomimus/token run compile

.PHONY: lint-token
lint-token:
	pnpm -C $(TS_SDK) --filter=@sudomimus/token run lint

.PHONY: test-token
test-token:
	pnpm -C $(TS_SDK) --filter=@sudomimus/token run test

.PHONY: generate-connect
generate-connect:
	pnpm -C $(TS_SDK) --filter=@sudomimus/connect run generate

.PHONY: compile-connect
compile-connect:
	pnpm -C $(TS_SDK) --filter=@sudomimus/connect run compile

.PHONY: lint-connect
lint-connect:
	pnpm -C $(TS_SDK) --filter=@sudomimus/connect run lint

.PHONY: test-connect
test-connect:
	pnpm -C $(TS_SDK) --filter=@sudomimus/connect run test

.PHONY: generate-native
generate-native:
	pnpm -C $(TS_SDK) --filter=@sudomimus/native run generate

.PHONY: compile-native
compile-native:
	pnpm -C $(TS_SDK) --filter=@sudomimus/native run compile

.PHONY: lint-native
lint-native:
	pnpm -C $(TS_SDK) --filter=@sudomimus/native run lint

.PHONY: test-native
test-native:
	pnpm -C $(TS_SDK) --filter=@sudomimus/native run test

.PHONY: generate-device
generate-device:
	pnpm -C $(TS_SDK) --filter=@sudomimus/device run generate

.PHONY: compile-device
compile-device:
	pnpm -C $(TS_SDK) --filter=@sudomimus/device run compile

.PHONY: lint-device
lint-device:
	pnpm -C $(TS_SDK) --filter=@sudomimus/device run lint

.PHONY: test-device
test-device:
	pnpm -C $(TS_SDK) --filter=@sudomimus/device run test

.PHONY: generate-session
generate-session:
	pnpm -C $(TS_SDK) --filter=@sudomimus/session run generate

.PHONY: compile-session
compile-session:
	pnpm -C $(TS_SDK) --filter=@sudomimus/session run compile

.PHONY: lint-session
lint-session:
	pnpm -C $(TS_SDK) --filter=@sudomimus/session run lint

.PHONY: test-session
test-session:
	pnpm -C $(TS_SDK) --filter=@sudomimus/session run test

.PHONY: install-py
install-py:
	cd $(PYTHON_SDK) && uv sync

.PHONY: generate-py
generate-py:
	cd $(PYTHON_SDK) && uv run python tasks.py generate

.PHONY: lint-py
lint-py:
	cd $(PYTHON_SDK) && uv run ruff check

.PHONY: typecheck-py
typecheck-py:
	cd $(PYTHON_SDK) && uv run mypy $(PYTHON_SRC)

.PHONY: test-py
test-py:
	cd $(PYTHON_SDK) && uv run pytest

.PHONY: coverage-py
coverage-py:
	cd $(PYTHON_SDK) && uv run pytest \
		--cov=sudomimus_token \
		--cov=sudomimus_native \
		--cov=sudomimus_connect \
		--cov=sudomimus_device \
		--cov=sudomimus_session \
		--cov-report=term-missing

PYTHON_DIST_DIR := $(PYTHON_SDK)/dist

.PHONY: deploy-all-python
deploy-all-python:
	@test -n "$(UV_PUBLISH_TOKEN)" || (echo "ERROR: UV_PUBLISH_TOKEN env var not set" && exit 1)
	@set -e; order="$$(uv run --project $(PYTHON_SDK) --no-sync python scripts/operation/check-publish-order.py python)"; \
	for package in $$order; do \
		$(MAKE) publish-$$package-py; \
	done

.PHONY: clean-build-py
clean-build-py:
	rm -rf $(PYTHON_DIST_DIR)

.PHONY: build-py
build-py: clean-build-py
	cd $(PYTHON_SDK) && uv build --package sudomimus-token --out-dir dist
	cd $(PYTHON_SDK) && uv build --package sudomimus-native --out-dir dist
	cd $(PYTHON_SDK) && uv build --package sudomimus-connect --out-dir dist
	cd $(PYTHON_SDK) && uv build --package sudomimus-device --out-dir dist
	cd $(PYTHON_SDK) && uv build --package sudomimus-session --out-dir dist
	cd $(PYTHON_SDK) && uv build --package sudomimus-django --out-dir dist

.PHONY: build-django-py
build-django-py: clean-build-py
	cd $(PYTHON_SDK) && uv build --package sudomimus-django --out-dir dist

.PHONY: build-token-py
build-token-py: clean-build-py
	cd $(PYTHON_SDK) && uv build --package sudomimus-token --out-dir dist

.PHONY: build-native-py
build-native-py: clean-build-py
	cd $(PYTHON_SDK) && uv build --package sudomimus-native --out-dir dist

.PHONY: build-connect-py
build-connect-py: clean-build-py
	cd $(PYTHON_SDK) && uv build --package sudomimus-connect --out-dir dist

.PHONY: build-device-py
build-device-py: clean-build-py
	cd $(PYTHON_SDK) && uv build --package sudomimus-device --out-dir dist

.PHONY: build-session-py
build-session-py: clean-build-py
	cd $(PYTHON_SDK) && uv build --package sudomimus-session --out-dir dist

.PHONY: publish-dry-run-token-py
publish-dry-run-token-py: build-token-py
	@ls -la $(PYTHON_DIST_DIR)/sudomimus_token-*
	@echo ""
	@echo "Inspect the artifacts above. To publish: make publish-token-py"

.PHONY: publish-dry-run-native-py
publish-dry-run-native-py: build-native-py
	@ls -la $(PYTHON_DIST_DIR)/sudomimus_native-*
	@echo ""
	@echo "Inspect the artifacts above. To publish: make publish-native-py"

.PHONY: publish-dry-run-connect-py
publish-dry-run-connect-py: build-connect-py
	@ls -la $(PYTHON_DIST_DIR)/sudomimus_connect-*
	@echo ""
	@echo "Inspect the artifacts above. To publish: make publish-connect-py"

.PHONY: publish-dry-run-device-py
publish-dry-run-device-py: build-device-py
	@ls -la $(PYTHON_DIST_DIR)/sudomimus_device-*
	@echo ""
	@echo "Inspect the artifacts above. To publish: make publish-device-py"

.PHONY: publish-dry-run-session-py
publish-dry-run-session-py: build-session-py
	@ls -la $(PYTHON_DIST_DIR)/sudomimus_session-*
	@echo ""
	@echo "Inspect the artifacts above. To publish: make publish-session-py"

.PHONY: publish-dry-run-django-py
publish-dry-run-django-py: build-django-py
	@ls -la $(PYTHON_DIST_DIR)/sudomimus_django-*
	@echo ""
	@echo "Inspect the artifacts above. To publish: make publish-django-py"

.PHONY: publish-django-py
publish-django-py: build-django-py
	@test -n "$(UV_PUBLISH_TOKEN)" || (echo "ERROR: UV_PUBLISH_TOKEN env var not set" && exit 1)
	cd $(PYTHON_SDK) && uv publish dist/sudomimus_django-*

.PHONY: publish-token-py
publish-token-py: build-token-py
	@test -n "$(UV_PUBLISH_TOKEN)" || (echo "ERROR: UV_PUBLISH_TOKEN env var not set" && exit 1)
	cd $(PYTHON_SDK) && uv publish dist/sudomimus_token-*

.PHONY: publish-native-py
publish-native-py: build-native-py
	@test -n "$(UV_PUBLISH_TOKEN)" || (echo "ERROR: UV_PUBLISH_TOKEN env var not set" && exit 1)
	cd $(PYTHON_SDK) && uv publish dist/sudomimus_native-*

.PHONY: publish-connect-py
publish-connect-py: build-connect-py
	@test -n "$(UV_PUBLISH_TOKEN)" || (echo "ERROR: UV_PUBLISH_TOKEN env var not set" && exit 1)
	cd $(PYTHON_SDK) && uv publish dist/sudomimus_connect-*

.PHONY: publish-device-py
publish-device-py: build-device-py
	@test -n "$(UV_PUBLISH_TOKEN)" || (echo "ERROR: UV_PUBLISH_TOKEN env var not set" && exit 1)
	cd $(PYTHON_SDK) && uv publish dist/sudomimus_device-*

.PHONY: publish-session-py
publish-session-py: build-session-py
	@test -n "$(UV_PUBLISH_TOKEN)" || (echo "ERROR: UV_PUBLISH_TOKEN env var not set" && exit 1)
	cd $(PYTHON_SDK) && uv publish dist/sudomimus_session-*

.PHONY: bump-all-csharp
bump-all-csharp: bump-token-cs bump-connect-cs bump-native-cs bump-session-cs

.PHONY: bump-token-cs
bump-token-cs:
	$(BUMP_VERSION) $(CSHARP_SDK)/src/Sudomimus.Token/Sudomimus.Token.csproj $(BUMP)

.PHONY: bump-connect-cs
bump-connect-cs:
	$(BUMP_VERSION) $(CSHARP_SDK)/src/Sudomimus.Connect/Sudomimus.Connect.csproj $(BUMP)

.PHONY: bump-native-cs
bump-native-cs:
	$(BUMP_VERSION) $(CSHARP_SDK)/src/Sudomimus.Native/Sudomimus.Native.csproj $(BUMP)

.PHONY: bump-session-cs
bump-session-cs:
	$(BUMP_VERSION) $(CSHARP_SDK)/src/Sudomimus.Session/Sudomimus.Session.csproj $(BUMP)

.PHONY: restore-csharp
restore-csharp:
	dotnet restore $(CSHARP_SDK)/Sudomimus.slnx

.PHONY: compile-csharp
compile-csharp:
	dotnet build $(CSHARP_SDK)/Sudomimus.slnx -c Release

.PHONY: lint-csharp
lint-csharp:
	dotnet format $(CSHARP_SDK)/Sudomimus.slnx --verify-no-changes

# `make format-csharp` mutates files in place — use it to fix what
# `lint-csharp` flagged. CI should run lint-csharp, never format-csharp.
.PHONY: format-csharp
format-csharp:
	dotnet format $(CSHARP_SDK)/Sudomimus.slnx

.PHONY: test-csharp
test-csharp:
	dotnet test $(CSHARP_SDK)/Sudomimus.slnx -c Release

.PHONY: coverage-csharp
coverage-csharp:
	dotnet test $(CSHARP_SDK)/Sudomimus.slnx -c Release \
		--collect:"XPlat Code Coverage" \
		--results-directory $(CSHARP_SDK)/artifacts/coverage

.PHONY: pack-csharp
pack-csharp:
	rm -rf $(NUGET_PACK_DIR)
	dotnet pack $(CSHARP_SDK)/Sudomimus.slnx -c Release -o $(NUGET_PACK_DIR)

.PHONY: compile-token-cs
compile-token-cs:
	dotnet build $(CSHARP_SDK)/src/Sudomimus.Token/Sudomimus.Token.csproj -c Release

.PHONY: lint-token-cs
lint-token-cs:
	dotnet format $(CSHARP_SDK)/src/Sudomimus.Token/Sudomimus.Token.csproj --verify-no-changes

.PHONY: test-token-cs
test-token-cs:
	dotnet test $(CSHARP_SDK)/tests/Sudomimus.Token.Tests/Sudomimus.Token.Tests.csproj -c Release

.PHONY: pack-token-cs
pack-token-cs:
	rm -f $(NUGET_PACK_DIR)/Sudomimus.Token.*.nupkg $(NUGET_PACK_DIR)/Sudomimus.Token.*.snupkg
	dotnet pack $(CSHARP_SDK)/src/Sudomimus.Token/Sudomimus.Token.csproj -c Release -o $(NUGET_PACK_DIR)

.PHONY: compile-native-cs
compile-native-cs:
	dotnet build $(CSHARP_SDK)/src/Sudomimus.Native/Sudomimus.Native.csproj -c Release

.PHONY: lint-native-cs
lint-native-cs:
	dotnet format $(CSHARP_SDK)/src/Sudomimus.Native/Sudomimus.Native.csproj --verify-no-changes

.PHONY: test-native-cs
test-native-cs:
	dotnet test $(CSHARP_SDK)/tests/Sudomimus.Native.Tests/Sudomimus.Native.Tests.csproj -c Release

.PHONY: pack-native-cs
pack-native-cs:
	rm -f $(NUGET_PACK_DIR)/Sudomimus.Native.*.nupkg $(NUGET_PACK_DIR)/Sudomimus.Native.*.snupkg
	dotnet pack $(CSHARP_SDK)/src/Sudomimus.Native/Sudomimus.Native.csproj -c Release -o $(NUGET_PACK_DIR)

.PHONY: compile-session-cs
compile-session-cs:
	dotnet build $(CSHARP_SDK)/src/Sudomimus.Session/Sudomimus.Session.csproj -c Release

.PHONY: lint-session-cs
lint-session-cs:
	dotnet format $(CSHARP_SDK)/src/Sudomimus.Session/Sudomimus.Session.csproj --verify-no-changes

.PHONY: test-session-cs
test-session-cs:
	dotnet test $(CSHARP_SDK)/tests/Sudomimus.Session.Tests/Sudomimus.Session.Tests.csproj -c Release

.PHONY: pack-session-cs
pack-session-cs:
	rm -f $(NUGET_PACK_DIR)/Sudomimus.Session.*.nupkg $(NUGET_PACK_DIR)/Sudomimus.Session.*.snupkg
	dotnet pack $(CSHARP_SDK)/src/Sudomimus.Session/Sudomimus.Session.csproj -c Release -o $(NUGET_PACK_DIR)

.PHONY: deploy-all-csharp
deploy-all-csharp:
	@test -n "$(NUGET_API_KEY)" || (echo "ERROR: NUGET_API_KEY env var not set" && exit 1)
	@set -e; order="$$(python3 scripts/operation/check-publish-order.py csharp)"; \
	for package in $$order; do \
		$(MAKE) publish-$$(printf '%s' "$$package" | tr '[:upper:]' '[:lower:]')-cs; \
	done

.PHONY: publish-dry-run-token-cs
publish-dry-run-token-cs: pack-token-cs
	@ls -la $(NUGET_PACK_DIR)/Sudomimus.Token.*.nupkg
	@echo ""
	@echo "Inspect the .nupkg above. To publish: make publish-token-cs"

.PHONY: publish-token-cs
publish-token-cs: pack-token-cs
	@test -n "$(NUGET_API_KEY)" || (echo "ERROR: NUGET_API_KEY env var not set" && exit 1)
	dotnet nuget push "$(NUGET_PACK_DIR)/Sudomimus.Token.*.nupkg" \
		--api-key $(NUGET_API_KEY) \
		--source $(NUGET_SOURCE) \
		--skip-duplicate

.PHONY: publish-dry-run-native-cs
publish-dry-run-native-cs: pack-native-cs
	@ls -la $(NUGET_PACK_DIR)/Sudomimus.Native.*.nupkg
	@echo ""
	@echo "Inspect the .nupkg above. To publish: make publish-native-cs"

.PHONY: publish-native-cs
publish-native-cs: pack-native-cs
	@test -n "$(NUGET_API_KEY)" || (echo "ERROR: NUGET_API_KEY env var not set" && exit 1)
	dotnet nuget push "$(NUGET_PACK_DIR)/Sudomimus.Native.*.nupkg" \
		--api-key $(NUGET_API_KEY) \
		--source $(NUGET_SOURCE) \
		--skip-duplicate

.PHONY: publish-dry-run-session-cs
publish-dry-run-session-cs: pack-session-cs
	@ls -la $(NUGET_PACK_DIR)/Sudomimus.Session.*.nupkg
	@echo ""
	@echo "Inspect the .nupkg above. To publish: make publish-session-cs"

.PHONY: publish-session-cs
publish-session-cs: pack-session-cs
	@test -n "$(NUGET_API_KEY)" || (echo "ERROR: NUGET_API_KEY env var not set" && exit 1)
	dotnet nuget push "$(NUGET_PACK_DIR)/Sudomimus.Session.*.nupkg" \
		--api-key $(NUGET_API_KEY) \
		--source $(NUGET_SOURCE) \
		--skip-duplicate

.PHONY: compile-connect-cs
compile-connect-cs:
	dotnet build $(CSHARP_SDK)/src/Sudomimus.Connect/Sudomimus.Connect.csproj -c Release

.PHONY: lint-connect-cs
lint-connect-cs:
	dotnet format $(CSHARP_SDK)/src/Sudomimus.Connect/Sudomimus.Connect.csproj --verify-no-changes

.PHONY: test-connect-cs
test-connect-cs:
	dotnet test $(CSHARP_SDK)/tests/Sudomimus.Connect.Tests/Sudomimus.Connect.Tests.csproj -c Release

.PHONY: pack-connect-cs
pack-connect-cs:
	rm -f $(NUGET_PACK_DIR)/Sudomimus.Connect.*.nupkg $(NUGET_PACK_DIR)/Sudomimus.Connect.*.snupkg
	dotnet pack $(CSHARP_SDK)/src/Sudomimus.Connect/Sudomimus.Connect.csproj -c Release -o $(NUGET_PACK_DIR)

.PHONY: publish-dry-run-connect-cs
publish-dry-run-connect-cs: pack-connect-cs
	@ls -la $(NUGET_PACK_DIR)/Sudomimus.Connect.*.nupkg
	@echo ""
	@echo "Inspect the .nupkg above. To publish: make publish-connect-cs"

.PHONY: publish-connect-cs
publish-connect-cs: pack-connect-cs
	@test -n "$(NUGET_API_KEY)" || (echo "ERROR: NUGET_API_KEY env var not set" && exit 1)
	dotnet nuget push "$(NUGET_PACK_DIR)/Sudomimus.Connect.*.nupkg" \
		--api-key $(NUGET_API_KEY) \
		--source $(NUGET_SOURCE) \
		--skip-duplicate

.PHONY: compile-go
compile-go:
	cd $(GO_SDK) && go build ./...

.PHONY: lint-go
lint-go:
	cd $(GO_SDK) && go vet ./...

.PHONY: test-go
test-go:
	cd $(GO_SDK) && go test ./...

.PHONY: coverage-go
coverage-go:
	cd $(GO_SDK) && go test ./... -coverprofile=coverage.out -covermode=atomic

.PHONY: compile-token-go
compile-token-go:
	cd $(GO_SDK) && go build ./token/...

.PHONY: test-token-go
test-token-go:
	cd $(GO_SDK) && go test ./token/...

.PHONY: compile-java
compile-java:
	cd $(JAVA_SDK) && $(GRADLEW) build -x test

.PHONY: test-java
test-java:
	cd $(JAVA_SDK) && $(GRADLEW) test

.PHONY: coverage-java
coverage-java:
	cd $(JAVA_SDK) && $(GRADLEW) test jacocoTestReport || \
		(echo "NOTE: enable the jacoco plugin in token/build.gradle.kts for coverage reports" && exit 1)

.PHONY: compile-token-java
compile-token-java:
	cd $(JAVA_SDK) && $(GRADLEW) :token:build -x test

.PHONY: test-token-java
test-token-java:
	cd $(JAVA_SDK) && $(GRADLEW) :token:test

.PHONY: publish-local-token-java
publish-local-token-java:
	cd $(JAVA_SDK) && $(GRADLEW) :token:publishToMavenLocal
