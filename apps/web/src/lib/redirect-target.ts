// Where to go after signing in (#165). The target travels in `/account`'s
// `redirect` search param, so it is user input: only a same-site path passes.
import { Effect, Schema } from "effect";

export const fallbackRedirect = "/account";

export const AccountSearchSchema = Schema.Struct({
  redirect: Schema.optional(
    Schema.String.pipe(Schema.catchDecoding(() => Effect.succeedNone))
  ),
});

const lastControlCode = 0x1f;
const deleteCode = 0x7f;

// URL parsing strips tabs and newlines, so `/<tab>/host` would become `//host`.
const hasControlCharacter = (value: string) => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.codePointAt(index) ?? 0;

    if (code <= lastControlCode || code === deleteCode) {
      return true;
    }
  }

  return false;
};

// A single leading `/`, then not `/` or `\` (browsers read `/\host` as
// `//host`), and no backslash or control character anywhere.
export const safeRedirectPath = (value: string | undefined) => {
  if (
    value === undefined ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    hasControlCharacter(value)
  ) {
    return fallbackRedirect;
  }

  return value;
};

// The `/account` search for a signed-out notice on the page at `from`.
export const signInSearch = (from: string) => ({
  redirect: safeRedirectPath(from),
});
