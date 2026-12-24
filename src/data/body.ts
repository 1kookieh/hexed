/** Reads an answer of the network without trusting its size. */
export async function readBody(response: Response, maxBytes: number): Promise<Buffer> {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("The answer is too large");
  }
  const parts: Uint8Array[] = [];
  let bytes = 0;
  // Leaving the loop closes the connection.
  for await (const part of response.body ?? []) {
    bytes += part.length;
    if (bytes > maxBytes) throw new Error("The answer is too large");
    parts.push(part);
  }
  return Buffer.concat(parts, bytes);
}
