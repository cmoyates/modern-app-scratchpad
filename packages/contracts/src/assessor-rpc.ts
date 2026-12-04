// Everything the signed-in assessor's app calls, on one endpoint. Each group
// carries `.middleware(AssessorAuth)`. One endpoint, one client service; a new
// group is merged in here.
import { AttemptsRpc } from "./attempts-rpc";
import { LibraryRpc } from "./library-rpc";
import { SubjectsRpc } from "./subjects-rpc";

// Served by the web app on its own origin.
export const assessorRpcPath = "/api/assessor";

export const AssessorRpc = SubjectsRpc.merge(LibraryRpc, AttemptsRpc);
