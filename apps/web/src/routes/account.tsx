import { createFileRoute } from "@tanstack/react-router";
import { Schema } from "effect";

import { GoogleSignIn } from "../components/account/google-sign-in";
import { SignInForm } from "../components/account/sign-in-form";
import { SignUpForm } from "../components/account/sign-up-form";
import { SignedInAccount } from "../components/account/signed-in-account";
import { useCurrentUser } from "../lib/current-user";
import type { CurrentUserState } from "../lib/current-user";
import { AccountSearchSchema, safeRedirectPath } from "../lib/redirect-target";

const AccountBody = ({
  current,
  redirect,
}: {
  readonly current: CurrentUserState;
  readonly redirect: string;
}) => {
  if (current.status === "loading") {
    return <p>Loading…</p>;
  }

  if (current.status === "unavailable") {
    return <p role="alert">Accounts are unavailable right now. Try again.</p>;
  }

  if (current.user !== null) {
    return <SignedInAccount user={current.user} />;
  }

  return (
    <>
      <GoogleSignIn redirect={redirect} />
      <SignInForm redirect={redirect} />
      <SignUpForm redirect={redirect} />
    </>
  );
};

const AccountPage = () => {
  const current = useCurrentUser();
  const search = Route.useSearch();

  return (
    <main>
      <h1>Account</h1>
      <AccountBody
        current={current}
        redirect={safeRedirectPath(search.redirect)}
      />
    </main>
  );
};

// SSR mode: off. The session is read in the browser from `/api/me`; the
// forms talk to Better Auth directly.
export const Route = createFileRoute("/account")({
  component: AccountPage,
  validateSearch: Schema.toStandardSchemaV1(AccountSearchSchema),
  head: () => ({ meta: [{ title: "Account · Modern App Scratchpad" }] }),
  ssr: false,
});
