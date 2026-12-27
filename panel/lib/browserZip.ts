export type ZipEntryLoader = () => Promise<Uint8Array>;

export interface ZipReader {
  names: string[];
  find(path: string): string | undefined;
  read(path: string): Promise<Uint8Array | null>;
}

function u16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function u32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot decompress zip archives in-browser.");
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function openZip(buffer: ArrayBuffer): Promise<ZipReader> {
  if (buffer.byteLength < 22) throw new Error("File is not a valid zip archive.");
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  let eocd = -1;
  const stop = Math.max(0, bytes.length - 65557);
  for (let offset = bytes.length - 22; offset >= stop; offset--) {
    if (u32(view, offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error("Zip directory not found.");

  const count = u16(view, eocd + 10);
  const centralOffset = u32(view, eocd + 16);
  const entries = new Map<string, ZipEntryLoader>();
  const decoder = new TextDecoder("utf-8");

  let cursor = centralOffset;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > bytes.length || u32(view, cursor) !== 0x02014b50) break;
    const method = u16(view, cursor + 10);
    const compressedSize = u32(view, cursor + 20);
    const nameLength = u16(view, cursor + 28);
    const extraLength = u16(view, cursor + 30);
    const commentLength = u16(view, cursor + 32);
    const localOffset = u32(view, cursor + 42);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;

    entries.set(name, async () => {
      if (localOffset + 30 > bytes.length || u32(view, localOffset) !== 0x04034b50) {
        throw new Error(`Invalid zip entry: ${name}`);
      }
      const localNameLength = u16(view, localOffset + 26);
      const localExtraLength = u16(view, localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = bytes.slice(dataStart, dataStart + compressedSize);
      if (method === 0) return compressed;
      if (method === 8) return inflateRaw(compressed);
      throw new Error(`Unsupported zip compression method ${method} for ${name}.`);
    });
  }

  const lower = new Map<string, string>();
  for (const name of entries.keys()) {
    const key = name.toLowerCase();
    if (!lower.has(key)) lower.set(key, name);
  }

  const find = (path: string): string | undefined => {
    if (entries.has(path)) return path;
    return lower.get(path.toLowerCase());
  };

  return {
    names: [...entries.keys()],
    find,
    async read(path: string) {
      const actual = find(path);
      if (!actual) return null;
      const loader = entries.get(actual);
      return loader ? loader() : null;
    },
  };
}
