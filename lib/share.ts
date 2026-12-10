/**
 * Read-only share links. The conversation is compressed into the part of the
 * URL after `#`, which browsers never send to a server: nothing is uploaded,
 * and anyone with the link can read it. Images are left out.
 */

export type SharedMessage = { role: "user" | "assistant"; content: string; model?: string };
export type SharedChat = { v: 1; title: string; messages: SharedMessage[] };

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function encodeShare(chat: SharedChat): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(chat));
  return toBase64Url(await pipe(bytes, new CompressionStream("deflate-raw")));
}

export async function decodeShare(fragment: string): Promise<SharedChat | null> {
  try {
    const bytes = await pipe(fromBase64Url(fragment.replace(/^#/, "")), new DecompressionStream("deflate-raw"));
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (data?.v !== 1 || !Array.isArray(data.messages)) return null;
    return {
      v: 1,
      title: typeof data.title === "string" ? data.title.slice(0, 200) : "Shared chat",
      messages: data.messages
        .filter((m: SharedMessage) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string")
        .map((m: SharedMessage) => ({ role: m.role, content: m.content, model: typeof m.model === "string" ? m.model : undefined })),
    };
  } catch {
    return null;
  }
}
