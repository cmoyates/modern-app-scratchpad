import { useState } from "react";

import { Button } from "../../design-system/components/button";
import { getAuthClient } from "../../lib/auth-client";

// Leaves for GitHub and comes back to the account page. Fails, with a
// message, when the server has no GitHub credentials (see `.env.example`).
export const GithubSignIn = () => {
  const [failure, setFailure] = useState<string>();

  const signInWithGithub = async () => {
    setFailure(undefined);

    const { error } = await getAuthClient().signIn.social({
      callbackURL: "/account",
      provider: "github",
    });

    if (error) {
      setFailure(
        error.code === "PROVIDER_NOT_FOUND"
          ? "GitHub sign-in isn't set up on this server."
          : (error.message ?? "Couldn't reach GitHub. Try again.")
      );
    }
  };

  return (
    <section aria-label="Sign in with GitHub">
      <Button onClick={signInWithGithub}>Continue with GitHub</Button>
      {failure === undefined ? null : <p role="alert">{failure}</p>}
    </section>
  );
};
