// Browser client for the `NotesRpc` contract. The runtime builds on the first
// call, so `window` is never read at module scope.
import { NotesRpc, notesRpcPath } from "@repo/contracts/notes-rpc";
import type {
  CreateNoteInput,
  DeleteNoteInput,
  UpdateNoteInput,
} from "@repo/domain/notes";
import type { ChangesSinceInput } from "@repo/domain/sync";
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import type { RpcClientError, RpcGroup } from "effect/rpc";

class NotesClient extends Context.Service<
  NotesClient,
  RpcClient.RpcClient<
    RpcGroup.Rpcs<typeof NotesRpc>,
    RpcClientError.RpcClientError
  >
>()("@repo/web/NotesClient") {}

// The HTTP client needs an absolute URL.
const ProtocolLive = Layer.unwrap(
  Effect.sync(() =>
    RpcClient.layerProtocolHttp({
      url: new URL(notesRpcPath, window.location.href).href,
    })
  )
).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer]));

const NotesClientLive = Layer.effect(
  NotesClient,
  RpcClient.make(NotesRpc)
).pipe(Layer.provide(ProtocolLive));

const notesClientRuntime = ManagedRuntime.make(NotesClientLive);

const callNotes = async <A, E>(
  call: (client: NotesClient["Service"]) => Effect.Effect<A, E>,
  signal?: AbortSignal
) =>
  await notesClientRuntime.runPromise(
    Effect.gen(function* callNotesClient() {
      return yield* call(yield* NotesClient);
    }),
    { signal }
  );

export const getNotesSnapshot = async (signal?: AbortSignal) =>
  await callNotes((client) => client.snapshot(), signal);

export const getChangesSince = async (
  input: ChangesSinceInput,
  signal?: AbortSignal
) => await callNotes((client) => client.changesSince(input), signal);

export const createNote = async (input: CreateNoteInput) =>
  await callNotes((client) => client.create(input));

export const updateNote = async (input: UpdateNoteInput) =>
  await callNotes((client) => client.update(input));

export const deleteNote = async (input: DeleteNoteInput) =>
  await callNotes((client) => client.remove(input));
