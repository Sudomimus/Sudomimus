# Sudomimus Java SDK

The [`token` module](token) verifies application JWTs signed with RS256 or ML-DSA-44 and platform ID tokens signed with RS256. Its Maven
coordinates are `com.sudomimus:sudomimus-token`. The Connect, Session, and
Native modules are planned.

## Develop

Run the Make targets from the repository root with JDK 17 and Gradle 8.14.3,
the version used by [Java CI](../../.github/workflows/ci-java.yml).

```bash
make compile-java GRADLEW=gradle
make test-java GRADLEW=gradle
```

For a local Maven install, run `make publish-local-token-java GRADLEW=gradle`.
