---
status: accepted
---

# Session credentials are HMACs signed only by the Session Worker, checked before an object wakes

Live-session access uses the session's own credentials, not Better Auth sessions. They are HMAC tokens signed only by the Session Worker (`SessionCredentialSecret`), carrying the session id, role, generation and a 4-hour expiry, with a purpose prefix so a credential can never pass as an invitation or the reverse. The Worker checks the signature, session id and expiry before calling `getByName`, so a forged token or invented id never wakes, and never migrates, a Durable Object. The object then checks the generation, re-checking expiry and generation on every message, and bumping a role's generation revokes it. The role always comes from the credential, never from a message payload.

## Considered options

- **Better Auth sessions for both roles**: the viewer has no account (ADR-0003), and checking cookies per socket message would cost an Auth Worker round-trip each time.

## Consequences

The credential rides as the second WebSocket subprotocol, so that header must never be logged. Invocation logs stay off on every Worker for this reason, among others.
