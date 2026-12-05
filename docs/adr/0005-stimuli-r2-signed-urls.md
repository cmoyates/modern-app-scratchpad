---
status: accepted
---

# Stimuli live in a private R2 bucket, served only through short-lived signed URLs

Stimulus images are stored in R2 under `stimuli/<sha256>` and never exposed by key or bucket URL. After an access check (a signed-in assessor browsing the global library, the owner of an attempt, or a participant of a session whose pinned definition contains the asset), the server issues a 5-minute HMAC-signed URL to `/api/stimuli/$assetId`, which checks only the signature and expiry (#27). The Website and the Session Worker share the signing secret. The assessment library is global, seeded and read-only. Definitions and stimulus rows are immutable, so a change is a new version in a new migration, and an attempt pins the exact version it used.

## Considered options

- **R2 presigned URLs**: a leaked URL also works until it expires, but they need S3 credentials and leave our origin. The signed Worker route costs one Worker request per image (100k a day free) and a single HMAC check, well under the CPU limit.
- **A per-request credential check instead of a signature**: more work on every image request.
- **A per-assessor library**: deferred until this becomes a product.

## Consequences

Signed URLs and signatures must never be logged. The bucket has no `forceDestroy`, so destroying a stage stops until it is emptied by hand.
