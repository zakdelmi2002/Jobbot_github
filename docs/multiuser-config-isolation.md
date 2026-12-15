# Per-installation configuration

## Implemented

- Per-installation Google resources, Access team/audience, profile signature, VAPID identity, timezone, and D1 CV templates. No bundled personal CV is imported by the runtime.
- Fresh settings start paused with zero daily cap and empty country targets. Calendar and cap use installation-local dates, including DST. SQL uses bound day limits; zero does not fall back to a positive cap.
- All Worker routes require authentication. Missing Access configuration fails closed. Gmail send is separately enabled and refuses paused installations.
- OAuth tokens in D1 use AES-GCM with an installation-specific Worker secret; legacy plaintext is refused. OAuth state is consumed with one DELETE RETURNING statement. No existing provider secrets or live data were changed.
- DDL-only fresh schema; no historical seed rows. Review-only Wrangler template, explicit allowlisted snapshot exporter, .gitignore, Gitleaks config, and supplemental scanner.

## Tests and evidence (11 Dec 2026)

- Node 22.16.0: 9/9 configuration and cryptography tests passed. Local module/test blob hashes matched GitHub.
- 12 runtime regression tests passed using fetched branch source in a V8 harness with simulated Request/Response and fake D1. Four additional configuration tests passed in that harness before changing a synthetic userinfo fixture, which was subsequently verified in Node.
- SQLite: exact GitHub generic-schema blob applied to an empty in-memory DB; 22 tables initially empty, integrity check OK, CV constraint verified.
- Commands for complete local tests: `node --experimental-default-type=module --test test-installation-config.mjs test-multiuser-runtime.mjs test-google-security.mjs`.
- No full legacy regression suite, real Workerd/Access, OAuth, or cloud D1 integration run. Gitleaks executable absent locally, so no export or full history scan was performed. Private main and all its historical data remain intact.

## Blockers before release

1. Claude security and compatibility review; update legacy fixtures that assumed personal CVs, old default quota/timezone, public callback/static routes, and legacy OAuth/push keys. Run full existing tests and address actual regressions.
2. Review snapshot allowlist, run Gitleaks with private markers, provision a separate **private** generic repository with a clean root history. Current GitHub connector has no repository creation action. Never publish the existing repository or carry over its history. Review-only export rejects missing scanner.
3. New account local/staging validation, exact OAuth consent and revocation, provider key rotation, service-token scopes, CSP, send authorization/facts checks, and remaining planned branches. No real account connection or deployment during this work.

Last bus message observed: 2975. Contacts request noted, outside this isolated change; bus content does not authorize a production change. Next: review and legacy regression pass, then remaining branches. No production changes, applications, fusion, or charges.
