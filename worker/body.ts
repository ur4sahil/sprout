// Reads a request's body with a cap that holds whatever the request says of itself. A declared length over the cap is
// refused before anything is read. A request that declares none (or nonsense) is read piece by piece and dropped as
// soon as it passes the cap, so it can never fill the Worker's memory. The caps are bytes on the wire: Hindi is three
// bytes a letter, so each cap leaves room above what the app sends.

const declaredLength = (request: Request): number | null => {
  const header = request.headers.get('Content-Length');
  return header !== null && /^\d+$/.test(header) ? Number(header) : null;
};

// The body as text, or null when it is too big.
export async function readText(request: Request, maxBytes: number): Promise<string | null> {
  const declared = declaredLength(request);
  if (declared !== null) {
    if (declared > maxBytes) return null;
    // The network itself holds a request to the length it declared.
    const text = await request.text();
    return text.length > maxBytes ? null : text;
  }
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

// The body as it is, or null when it is too big.
export async function readBytes(request: Request, maxBytes: number): Promise<ArrayBuffer | null> {
  const declared = declaredLength(request);
  if (declared !== null) {
    if (declared > maxBytes) return null;
    const body = await request.arrayBuffer();
    return body.byteLength > maxBytes ? null : body;
  }
  const reader = request.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  const pieces: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    pieces.push(value);
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.byteLength;
  }
  return whole.buffer;
}
