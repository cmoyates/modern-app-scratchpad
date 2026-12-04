// Infrastructure definition: the secret that signs short-lived stimulus URLs
// (`@repo/contracts/stimulus-urls`), for both issuers, the Website and the
// Session Worker. One logical id, yielded by both, is one secret. Generated
// once and kept in state; replacing it only expires URLs already issued.
//
// Its own module, apart from `stimuli.resource.ts` (which reads the seed
// images from disk): a Worker whose entry is its resource (`session.ts`)
// bundles what it imports, so this must stay runtime-safe.
import * as Alchemy from "alchemy";

export const StimulusUrlSecret = Alchemy.Random("StimulusUrlSecret");
