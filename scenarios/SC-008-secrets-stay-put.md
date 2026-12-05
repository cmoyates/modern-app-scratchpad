# SC-008 Secrets never leave where they belong

## Intent

Invitations, session credentials, signed image links and sign-in codes are never recorded or sent anywhere beyond the exchange they exist for.

## Sources

`AGENTS.md` (hard rule: logging and secrets); the invitation reaching PostHog in page-URL properties and the `/flags` request (fixed in #96); #39 (the invitation travels in the URL fragment).

## Actors and interfaces

Everyone in SC-001 and SC-002, through the web app. The run also triggers a browser error on the join page.

## Initial state and preconditions

A run of SC-001 and SC-002 with telemetry on, on a dev stage.

## Steps

1. Run SC-002 through step 4, and trigger a browser error on the join page before and after joining.
2. Run SC-001 through step 8.
3. The assessor signs in with Google, and searches their subjects.
4. Collect everything the run sent or recorded:
   - every request the browsers made to third parties (analytics, error tracking), with bodies;
   - every wide event and log line of every Worker;
   - every page URL the browsers sent anywhere.

## Persisted effects

None in product data.

## Invariants

Nothing collected contains:

- an invitation;
- a session credential, or the WebSocket subprotocol header that carries one;
- a signed image link or its signature;
- an OAuth code, or an auth request's query string;
- subject names or search text.

Worker invocation logs stay off.

## Evidence

- Proof that telemetry was actually flowing: at least one browser error event and one analytics configuration request (posthog-js `/flags`) seen leaving the browser, and Worker wide events for the session. Analytics drops headless-browser traffic and doesn't load without its project token; with nothing sent, the verdict is `inconclusive`, never `pass`.
- The collected requests and events, searched for the run's actual secret values. The secrets are never printed: only whether each was found, and where.
- The run's configuration (stage, commit).
