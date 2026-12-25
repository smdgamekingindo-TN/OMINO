import { Readable } from "node:stream";

export function multipartBody(prefix, encryptedChunks, suffix) {
  return Readable.from((async function* () {
    yield prefix;
    yield* encryptedChunks;
    yield suffix;
  })(), { objectMode: false });
}
