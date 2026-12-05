import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// Reading a stimulus from the bucket failed. Reported with its cause; the
// client only gets a 503.
export class StimulusStoreError extends taggedErrorClass<
  StimulusStoreError,
  { readonly brand: unique symbol }
>()("StimulusStoreError", { cause: Schema.Defect() }) {
  // fallow-ignore-next-line unused-class-member -- the issue title in error tracking; details are in `cause`
  override readonly message = "Stimulus store failed";
}
