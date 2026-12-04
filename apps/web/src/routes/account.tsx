import { createFileRoute } from "@tanstack/react-router";

import { GithubSignIn } from "../components/account/github-sign-in";
import { SignInForm } from "../components/account/sign-in-form";
import { SignUpForm } from "../components/account/sign-up-form";
import { SignedInAccount } from "../components/account/signed-in-account";
import { useCurrentUser } from "../lib/current-user";
import type { CurrentUserState } from "../lib/current-user";

const AccountBody = ({ current }: { readonly current: CurrentUserState }) => {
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
      <GithubSignIn />
      <SignInForm />
      <SignUpForm />
    </>
  );
};

const AccountPage = () => {
  const current = useCurrentUser();

  return (
    <main>
      <h1>Account</h1>
      <AccountBody current={current} />
    </main>
  );
};

// SSR mode: off. The session is read in the browser from `/api/me`; the
// forms talk to Better Auth directly.
export const Route = createFileRoute("/account")({
  component: AccountPage,
  head: () => ({ meta: [{ title: "Account · Modern App Scratchpad" }] }),
  ssr: false,
});
