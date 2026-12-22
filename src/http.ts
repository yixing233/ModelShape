export class BodyTooLargeError extends Error {}

function sizeLimitError() {
  return new BodyTooLargeError("Body exceeds the size limit.");
}

export async function boundedText(input: Request | Response, limit: number) {
  const declaredLength = Number(input.headers.get("content-length") || 0);
  if (declaredLength > limit) {
    await input.body?.cancel().catch(() => {});
    throw sizeLimitError();
  }

  const stream = input.body;
  if (!stream) return "";

  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let received = 0;

  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;

      received += result.value.byteLength;
      if (received > limit) {
        await reader.cancel().catch(() => {});
        throw sizeLimitError();
      }
      parts.push(result.value);
    }

    const joined = Buffer.allocUnsafe(received);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.byteLength;
    }
    return joined.toString("utf8");
  } finally {
    reader.releaseLock();
  }
}
