// The /scratch draft: browser-local UI state, kept in localStorage. Only the
// scratch route's component imports this, so Atom stays out of the shared
// entry. Browser-only: read lazily, never at module scope.
import { Atom } from "effect/reactivity";

const draftStorageKey = "scratch-draft";

export const scratchDraftAtom = Atom.writable(
  () => localStorage.getItem(draftStorageKey) ?? "",
  (context, draft: string) => {
    localStorage.setItem(draftStorageKey, draft);
    context.setSelf(draft);
  }
);
