import { useState } from "react";

import { Button } from "../../design-system/components/button";
import { getAuthClient } from "../../lib/auth-client";

// Leaves for Google and comes back to `redirect` (a checked same-site path). Fails, with a
// message, when the server has no Google credentials (see `.env.example`).
export const GoogleSignIn = ({ redirect }: { readonly redirect: string }) => {
  const [failure, setFailure] = useState<string>();

  const signInWithGoogle = async () => {
    setFailure(undefined);

    const { error } = await getAuthClient().signIn.social({
      callbackURL: redirect,
      provider: "google",
    });

    if (error) {
      setFailure(
        error.code === "PROVIDER_NOT_FOUND"
          ? "Google sign-in isn't set up on this server."
          : (error.message ?? "Couldn't reach Google. Try again.")
      );
    }
  };

  return (
    <section aria-label="Sign in with Google">
      <Button
        variant="outline"
        onClick={() => {
          void signInWithGoogle();
        }}
      >
        Continue with Google
      </Button>
      {failure === undefined ? null : <p role="alert">{failure}</p>}
    </section>
  );
};
