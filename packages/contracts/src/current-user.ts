import type { SignedInUser } from "@repo/domain/auth";
import { Context } from "effect";

// The signed-in assessor making the current call, provided by `AssessorAuth`.
export class CurrentUser extends Context.Service<CurrentUser, SignedInUser>()(
  "@repo/contracts/CurrentUser"
) {}
