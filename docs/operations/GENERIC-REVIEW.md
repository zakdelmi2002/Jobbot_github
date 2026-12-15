# JobBot generic review candidate — not a release

One installation per person: independent Cloudflare account, Worker, D1 and Google grant.
This snapshot is for offline review only. Do not deploy, publish, or connect a real account until security, consent, regression, and integration reviews are complete.

## Local verification

Requires Node 22+ and Python 3. Tests use fixtures only; they do not contact providers.
Run:
- `node --test test-installation-config.mjs test-multiuser-runtime.mjs test-google-security.mjs`
- `python3 scripts/check-secrets` after initializing a new private repository
- `gitleaks dir --redact=100 .`
- `gitleaks git --redact=100 .` after creating a new clean history

For a new empty database, `schema-generic.sql` contains structure only, including an empty `cv_templates` table. It is not a migration for a live database. New installations start paused with a zero daily application cap. Supply validated profile material privately; never seed from somebody else's CV.

## Configuration

Use one account and one D1 per person. Set `JOBBOT_TIME_ZONE` to an IANA zone. A missing zone defaults to UTC; an invalid zone fails.
Set the installation's Access team origin and audience as `ACCESS_TEAM` and `ACCESS_AUD`.
Use dedicated revocable Worker secrets for agent access and OAuth. Configure an independently generated VAPID key pair and contact `VAPID_SUBJECT` if push is needed.
Google resource IDs and the display name are optional installation values, never inherited.
The OAuth encryption secret `GOOGLE_TOKEN_ENCRYPTION_KEY` must be independently generated (32 random bytes, base64url). Store the Google client credentials and any pre-provisioned refresh token only in Worker secrets. D1 OAuth refresh tokens are encrypted; legacy plaintext is refused. Gmail read and send are disabled unless separately enabled after explicit consent.

## Not validated yet

Full Worker/D1/Access tests on a fresh staging account; provider OAuth grant/revocation and key rotation; the browser consent flow; all legacy application behaviors; facts validation and deterministic ATS calibration; review of service-token permissions and public release safeguards. No deployment, no real applications, no charges.
