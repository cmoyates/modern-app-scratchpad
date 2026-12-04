// The signed-in assessor's client for `AssessorRpc` (`/api/assessor`), as atom
// queries and mutations. Route-local: import it only from route components,
// so the RPC client stays out of the shared entry. The session cookie rides
// along (same origin).
import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { AtomRpc } from "effect/reactivity";
import { RpcClient, RpcSerialization } from "effect/rpc";

export class AssessorClient extends AtomRpc.Service<AssessorClient>()(
  "@repo/web/AssessorClient",
  {
    group: AssessorRpc,
    // Built on first use, so `window` is never read at module scope. The
    // HTTP client needs an absolute URL.
    protocol: () =>
      RpcClient.layerProtocolHttp({
        url: new URL(assessorRpcPath, window.location.href).href,
      }).pipe(
        Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer])
      ),
  }
) {}
