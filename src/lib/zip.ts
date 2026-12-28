/**
 * Minimal ZIP writer (store method, no compression). Enough for DOCX, VSDX and other Office
 * Open XML containers, and avoids pulling in a dependency.
 */
export interface ZipEntry {
  name: string;
  data: string | Uint8Array;
}

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();
const u16 = (v: number) => [v & 0xff, (v >>> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

export function createZip(entries: ZipEntry[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: number[][] = [];
  let offset = 0;
  // Fixed DOS timestamp (2024-01-01 00:00) keeps output reproducible.
  const time = 0;
  const date = ((2024 - 1980) << 9) | (1 << 5) | 1;
  for (const entry of entries) {
    const name = enc.encode(entry.name);
    const data = typeof entry.data === 'string' ? enc.encode(entry.data) : entry.data;
    const crc = crc32(data);
    const header = [
      ...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(time), ...u16(date),
      ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0),
    ];
    chunks.push(new Uint8Array(header), name, data);
    central.push([
      ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(time), ...u16(date),
      ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0),
      ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...Array.from(name),
    ]);
    offset += header.length + name.length + data.length;
  }
  const centralBytes = new Uint8Array(central.flat());
  const end = new Uint8Array([
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length),
    ...u32(centralBytes.length), ...u32(offset), ...u16(0),
  ]);
  const total = offset + centralBytes.length + end.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of [...chunks, centralBytes, end]) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}
/** Limits for files people upload, so a crafted archive cannot fill the memory. */
const MAX_ENTRIES = 3000;
const MAX_UNPACKED = 80 * 1024 * 1024;

async function inflate(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const reader = new Blob([data.slice().buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new ZipError('The file unpacks to more than 80 MB.');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Unpacks an Office file. Entries keep their original order. */
export async function readZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 66000 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new ZipError('The file is damaged or is not an Office file.');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  if (count > MAX_ENTRIES) throw new ZipError('The file has too many parts.');
  const out = new Map<string, Uint8Array>();
  let left = MAX_UNPACKED;
  try {
    for (let i = 0; i < count; i++) {
      if (v.getUint32(at, true) !== 0x02014b50) throw new ZipError('The file is damaged.');
      const flags = v.getUint16(at + 8, true);
      const method = v.getUint16(at + 10, true);
      const packed = v.getUint32(at + 20, true);
      const nameLength = v.getUint16(at + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      const local = v.getUint32(at + 42, true);
      at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      if (name.endsWith('/')) continue;
      if (flags & 1) throw new ZipError('The file is protected with a password.');
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const raw = bytes.subarray(start, start + packed);
      if (method !== 0 && method !== 8) throw new ZipError('The file uses a compression this app cannot read.');
      const data = method === 0 ? raw.slice() : await inflate(raw, left);
      left -= data.length;
      if (left < 0) throw new ZipError('The file unpacks to more than 80 MB.');
      out.set(name, data);
    }
  } catch (e) {
    throw e instanceof ZipError ? e : new ZipError('The file is damaged.');
  }
  return out;
}
