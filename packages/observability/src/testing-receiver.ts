// A stand-in HTTP receiver for the export tests: records each request and
// answers every one with `replyJson`. Plain `node:http`, because the tests run
// in Vitest's Node pool and the exporters need a real socket for their own
// `fetch`.
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";

interface ReceivedRequest {
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  // The body as sent, gunzipped when `content-encoding` says gzip.
  readonly body: Uint8Array;
}

export const startTestReceiver = async (replyJson: string) => {
  const received: ReceivedRequest[] = [];

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on("end", () => {
      const raw = Buffer.concat(chunks);
      const isGzip = request.headers["content-encoding"] === "gzip";

      received.push({
        body: new Uint8Array(isGzip ? gunzipSync(raw) : raw),
        headers: request.headers,
        path: new URL(request.url ?? "/", "http://receiver").pathname,
      });

      response.writeHead(200, { "content-type": "application/json" });
      response.end(replyJson);
    });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  // SAFETY: a server listening on a TCP port reports an `AddressInfo`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `address()` is a string only for pipes and null only before listening
  const { port } = server.address() as AddressInfo;

  return {
    received,
    stop: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
    url: new URL(`http://127.0.0.1:${port}`),
  };
};
