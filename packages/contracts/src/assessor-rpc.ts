// Everything the signed-in assessor's app calls, on one endpoint. Each group
// carries `.middleware(AssessorAuth)`. With a second group, this becomes
// `export const AssessorRpc = SubjectsRpc.merge(OtherRpc)`. One endpoint, one
// client service.

// Served by the web app on its own origin.
export const assessorRpcPath = "/api/assessor";

export { SubjectsRpc as AssessorRpc } from "./subjects-rpc";
