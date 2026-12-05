import { Context } from "effect";
import type { Effect } from "effect";

// Tells connected sync clients the change log reached `upTo`. Best effort:
// the write is already committed, so `notify` never fails and never delays
// the writer's response. The live layer is in `sync-notifier.live.server.ts`.
export class SyncNotifier extends Context.Service<
  SyncNotifier,
  { readonly notify: (upTo: number) => Effect.Effect<void> }
>()("@repo/web/SyncNotifier") {}
