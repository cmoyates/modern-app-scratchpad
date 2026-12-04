import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// Reading a stimulus from the bucket failed. Reported with its cause; the
// client only gets a 503.
export class StimulusStoreError extends taggedErrorClass<
  StimulusStoreError,
  { readonly brand: unique symbol }
>()("StimulusStoreError", { cause: Schema.Defect() }) {
  // The issue title in error tracking; the details are in `cause`.
  // fallow-ignore-next-line unused-class-member
  override readonly message = "Stimulus store failed";
}
