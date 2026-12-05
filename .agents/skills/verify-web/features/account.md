# Account

A user creates an account with name, email and password, signs in and signs out on the Account page. The top nav's last link shows the signed-in user's name, or `Sign in` when nobody is. The `Continue with Google` button is always shown; it works only when the server has Google credentials.

## Sub-features

- `account-sign-up` creates an account and signs it in.
- `account-sign-in` signs in with email and password. A wrong password shows `Invalid email or password`.
- `account-sign-out` signs out, and the nav returns to `Sign in`.
- `account-nav` shows the nav link's label: `Account` while loading, `Sign in` when anonymous, the user's name when signed in.
- `account-return` sends the user, after sign-in or sign-up, to the same-site path in `?redirect=`; anything else lands on `/account`.
- `account-google` offers the `Continue with Google` button (not drivable here).

## How to get to it (user POV)

- The nav's `Sign in` link (or the user's name), or `http://localhost:3000/account`.
- From an ended presenter session, the `Account` link.

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0. The session `verify-web` is signed out, or freshly launched.
- For sign-in: the test account exists (see README, Baseline).

- **Open.** Run `open http://localhost:3000/account` and `wait 1500`, then `snapshot -i -c`. You see the heading `Account`, the button `Continue with Google`, a sign-in form (`Email`, `Password`, button `Sign in`) and a sign-up form (`Name`, `Email`, `Password`, button `Create account`). The nav link reads `Sign in`.
- **Sign in.** Fill the first `Email` and `Password` refs from the snapshot with `subjects-check@example.test` / `local-only-check-1`, then click `Sign in`. The region `Your account` shows `Signed in as Check (subjects-check@example.test).`, and the nav link reads `Check`.
- **Second view.** Run `reload`. The region `Your account` is still there, because the session cookie came back from `/api/me`.
- **Wrong password.** While signed out, sign in with the test email and a wrong password. An alert `Invalid email or password` appears under the sign-in `Email` field, and no `Your account` region appears.
- **Sign up.** Fill the second form's refs: `Name` `Verify`, `Email` `verify-<run-id>@example.test`, `Password` with 8 or more characters. Click `Create account`. You are signed in as `Verify`.
- **Return trip.** While signed out, run `open "http://localhost:3000/account?redirect=/subjects"` and sign in as above. The page moves to `/subjects` (check with `get url`). Then sign out and open `/account?redirect=//evil.example` and `/account?redirect=https://evil.example`: after signing in, both stay on `/account`. A sign-up returns the same way. `Continue with Google` passes the same path as its callback (not drivable here).
- **Sign out.** Run `find role button click --name "Sign out"`. The forms return, and the nav reads `Sign in`.
- **Proof.** Capture a screenshot of the signed-in state and the ARIA snapshot after sign-out, under `.verify/evidence/<run-id>/account/`.

## Gotchas

- The page has two `Email` and two `Password` textboxes (sign-in first, then sign-up). `find label "Email"` is ambiguous, so use fresh snapshot refs.
- Each email sign-in and sign-up hashes a password (scrypt, about 40 ms of CPU). Locally that's fine. Don't fire them in parallel.
- Accounts can't be deleted from the UI. A sign-up leaves a `verify-<run-id>@example.test` user in the local Auth D1, which is acceptable for local data.
- `Continue with Google` needs `GOOGLE_CLIENT_*` in `.env` and a real Google login. Report it as `verified-unreachable`, not as passed.
- The page is client-only (`/api/me` is read in the browser). Right after load, the nav says `Account` until the session answers.
