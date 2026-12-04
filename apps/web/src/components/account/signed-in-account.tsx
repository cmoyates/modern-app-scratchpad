import type { SignedInUser } from "@repo/domain/auth";

import { Button } from "../../design-system/components/button";
import { getAuthClient } from "../../lib/auth-client";
import { announceSessionChange } from "../../lib/current-user";

const signOut = async () => {
  await getAuthClient().signOut();
  announceSessionChange();
};

export const SignedInAccount = ({ user }: { readonly user: SignedInUser }) => (
  <section aria-label="Your account">
    <p>
      Signed in as <strong>{user.name}</strong> ({user.email}).
    </p>
    <Button
      variant="outline"
      onClick={() => {
        void signOut();
      }}
    >
      Sign out
    </Button>
  </section>
);
