import { GalleryError, checkSize, WORKING_COPY_MAX_SIDE } from "./limits.ts";
const formats = {
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  tiff: "image/tiff",
  jxl: "image/jxl",
  ico: "image/x-icon",
};
export function identify(bytes: Uint8Array): keyof typeof formats | undefined {
  const starts = (...signature: number[]) =>
    signature.every((v, i) => bytes[i] === v);
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (starts(255, 216, 255)) return "jpeg";
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return "png";
  if (tag(0) === "GIF8") return "gif";
  if (starts(66, 77)) return "bmp";
  if (starts(0, 0, 1, 0)) return "ico";
  if (tag(0) === "RIFF" && tag(8) === "WEBP") return "webp";
  if (starts(73, 73, 42, 0) || starts(77, 77, 0, 42)) return "tiff";
  if (starts(255, 10) || tag(4) === "JXL ") return "jxl";
  if (tag(4) !== "ftyp") return;
  const brands = [tag(8)];
  const length = Math.min(
    new DataView(bytes.buffer, bytes.byteOffset).getUint32(0),
    bytes.length,
    4096,
  );
  for (let i = 16; i + 4 <= length; i += 4) brands.push(tag(i));
  if (brands.some((b) => b === "avif" || b === "avis")) return "avif";
  if (brands.some((b) => /^hei[cxms]$|^hev[cxms]$/.test(b))) return "heic";
  if (brands.some((b) => b === "mif1" || b === "msf1")) return "heif";
}
export async function inspect(file: File) {
  if (!file.size) throw new GalleryError("File kosong. Pilih foto lain.");
  if (file.size > 64 * 1024 * 1024)
    throw new GalleryError("File terlalu besar. Maksimal 64 MB.");
  const bytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const kind = identify(bytes);
  let measured: Size | undefined;
  if (kind === "heic" || kind === "heif" || kind === "avif") {
    // Walk ISOBMFF boxes (not just the first MB) so every ispe is checked before decode.
    const info = await findIso(file);
    if (!info.sizes.length)
      throw new GalleryError(
        "Foto rusak atau formatnya belum didukung. Coba pakai JPG atau PNG.",
      );
    for (const [width, height] of info.sizes) checkSize(width, height);
    measured = oriented(
      largest(info.sizes.map(([width, height]) => ({ width, height }))),
      info.irot,
    );
  } else if (kind) {
    measured = await imageSize(file);
    if (measured) checkSize(measured.width, measured.height);
  }
  const copy = kind ? file.slice(0, file.size, formats[kind]) : file;
  if (measured) sizeCache.set(copy, measured);
  return copy;
}
const sizeCache = new WeakMap<Blob, Size>();
function oriented(size: Size | undefined, rotation: number): Size | undefined {
  if (!size) return;
  return rotation % 2 === 1 ? { width: size.height, height: size.width } : size;
}
function largest(sizes: Size[]): Size | undefined {
  let best: Size | undefined;
  for (const size of sizes)
    if (
      !best ||
      size.width * size.height > best.width * best.height ||
      (size.width * size.height === best.width * best.height &&
        Math.max(size.width, size.height) > Math.max(best.width, best.height))
    )
      best = size;
  return best;
}
type Size = { width: number; height: number };
function jpegSize(bytes: Uint8Array): Size | undefined {
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 2) return;
    const sof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (sof) {
      if (i + 8 >= bytes.length) return;
      return {
        height: (bytes[i + 5] << 8) | bytes[i + 6],
        width: (bytes[i + 7] << 8) | bytes[i + 8],
      };
    }
    i += 2 + length;
  }
}
function exifOrientation(bytes: Uint8Array): number {
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 2) break;
    const payload = i + 4;
    const end = Math.min(i + 2 + length, bytes.length);
    if (
      marker === 0xe1 &&
      payload + 6 <= end &&
      bytes[payload] === 0x45 &&
      bytes[payload + 1] === 0x78 &&
      bytes[payload + 2] === 0x69 &&
      bytes[payload + 3] === 0x66 &&
      bytes[payload + 4] === 0 &&
      bytes[payload + 5] === 0
    ) {
      const value = tiffOrientation(bytes, payload + 6, end);
      if (value > 0) return value;
    }
    i += 2 + length;
  }
  return 1;
}
function tiffOrientation(
  bytes: Uint8Array,
  start: number,
  end: number,
): number {
  if (start + 8 > end) return 0;
  const little =
    bytes[start] === 0x49 && bytes[start + 1] === 0x49
      ? true
      : bytes[start] === 0x4d && bytes[start + 1] === 0x4d
        ? false
        : undefined;
  if (little === undefined) return 0;
  const view = new DataView(
    bytes.buffer,
    bytes.byteOffset + start,
    end - start,
  );
  if (view.getUint16(2, little) !== 42) return 0;
  const ifd = view.getUint32(4, little);
  if (ifd + 2 > view.byteLength) return 0;
  const count = view.getUint16(ifd, little);
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12;
    if (entry + 12 > view.byteLength) break;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    const type = view.getUint16(entry + 2, little);
    if (view.getUint32(entry + 4, little) !== 1) return 0;
    const value =
      type === 3
        ? view.getUint16(entry + 8, little)
        : type === 4
          ? view.getUint32(entry + 8, little)
          : 0;
    return value >= 1 && value <= 8 ? value : 0;
  }
  return 0;
}
function webpSize(bytes: Uint8Array, view: DataView): Size | undefined {
  if (bytes.length < 16) return;
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (tag(12) === "VP8X") {
    if (bytes.length < 30) return;
    return {
      width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
      height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
    };
  }
  if (tag(12) === "VP8 ") {
    if (bytes.length < 30) return;
    return {
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    };
  }
  if (tag(12) === "VP8L") {
    if (bytes.length < 25) return;
    const bits = view.getUint32(21, true);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
}
export function dimensions(
  bytes: Uint8Array,
  kind = identify(bytes),
): Size | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (kind) {
    case "jpeg":
      return jpegSize(bytes);
    case "png":
      if (bytes.length < 24) return;
      return { width: view.getUint32(16), height: view.getUint32(20) };
    case "gif":
      if (bytes.length < 10) return;
      return {
        width: view.getUint16(6, true),
        height: view.getUint16(8, true),
      };
    case "bmp":
      if (bytes.length < 26) return;
      if (view.getUint32(14, true) === 12)
        return {
          width: view.getUint16(18, true),
          height: view.getUint16(20, true),
        };
      return {
        width: Math.abs(view.getInt32(18, true)),
        height: Math.abs(view.getInt32(22, true)),
      };
    case "webp":
      return webpSize(bytes, view);
  }
}
export async function imageSize(source: Blob) {
  const cached = sizeCache.get(source);
  if (cached) return cached;
  const head = new Uint8Array(await source.slice(0, 4096).arrayBuffer());
  const kind = identify(head);
  if (!kind) return;
  if (kind === "heic" || kind === "heif" || kind === "avif") {
    const info = await findIso(source);
    return oriented(
      largest(info.sizes.map(([width, height]) => ({ width, height }))),
      info.irot,
    );
  }
  if (kind === "jpeg") {
    // SOF and EXIF can follow large ICC segments, so inspect up to a bounded prefix.
    const limit = Math.min(source.size, 1024 * 1024);
    const bytes =
      limit > head.length
        ? new Uint8Array(await source.slice(0, limit).arrayBuffer())
        : head;
    const size = dimensions(bytes, "jpeg");
    if (!size) return;
    const orientation = exifOrientation(bytes);
    return orientation >= 5 ? { width: size.height, height: size.width } : size;
  }
  return dimensions(head, kind);
}
function boxSize(view: DataView) {
  const size = view.getUint32(0);
  const type = String.fromCharCode(
    view.getUint8(4),
    view.getUint8(5),
    view.getUint8(6),
    view.getUint8(7),
  );
  if (size === 1) {
    if (view.byteLength < 16) return;
    return {
      type,
      size: view.getUint32(8) * 2 ** 32 + view.getUint32(12),
      header: 16,
    };
  }
  return { type, size, header: 8 };
}
type IsoInfo = { sizes: [number, number][]; irot: number };
async function findIso(file: Blob): Promise<IsoInfo> {
  const sizes: [number, number][] = [];
  const rotations: number[] = [];
  async function walk(start: number, end: number, depth: number) {
    if (depth > 8) return;
    let offset = start;
    while (offset + 8 <= end) {
      const head = new Uint8Array(
        await file.slice(offset, Math.min(offset + 16, end)).arrayBuffer(),
      );
      const box = boxSize(new DataView(head.buffer, head.byteOffset));
      if (!box) return;
      let size = box.size;
      if (size === 0) size = end - offset;
      if (size < box.header) return;
      if (offset + size > end) size = end - offset;
      const payload = offset + box.header;
      const boxEnd = offset + size;
      if (box.type === "ispe" && boxEnd - payload >= 12) {
        const data = new Uint8Array(
          await file.slice(payload, payload + 12).arrayBuffer(),
        );
        const view = new DataView(data.buffer);
        sizes.push([view.getUint32(4), view.getUint32(8)]);
      } else if (box.type === "irot" && boxEnd - payload >= 1) {
        const data = new Uint8Array(
          await file.slice(payload, payload + 1).arrayBuffer(),
        );
        rotations.push(data[0] & 3);
      } else if (box.type === "meta") {
        await walk(payload + 4, boxEnd, depth + 1);
      } else if (box.type === "iprp" || box.type === "ipco") {
        await walk(payload, boxEnd, depth + 1);
      }
      offset += size;
    }
  }
  await walk(0, file.size, 0);
  return { sizes, irot: rotations.find((value) => value !== 0) ?? 0 };
}
export async function decodeFallback(source: Blob) {
  let worker: Worker;
  if (source.type === "image/tiff")
    worker = new Worker(new URL("./tiff.worker.ts", import.meta.url), {
      type: "module",
    });
  else if (["image/heic", "image/heif", "image/avif"].includes(source.type))
    worker = new Worker(new URL("./heic.worker.ts", import.meta.url), {
      type: "module",
    });
  else throw Error();
  // Limit the lifetime of decoder memory and stop malformed input from hanging the UI.
  let timer = 0;
  try {
    const { bitmap, orientation } = await new Promise<{
      bitmap: ImageBitmap;
      orientation?: number;
    }>((resolve, reject) => {
      timer = window.setTimeout(
        () =>
          reject(
            new GalleryError(
              "Foto terlalu lama dibuka. Coba pakai foto yang lebih kecil.",
            ),
          ),
        30000,
      );
      worker.onerror = () => reject(Error());
      worker.onmessage = ({ data }) =>
        data.bitmap
          ? resolve(data)
          : reject(data.error ? new GalleryError(data.error) : Error());
      worker.postMessage(source);
    });
    try {
      return workingCopy(bitmap, bitmap.width, bitmap.height, orientation);
    } finally {
      bitmap.close();
    }
  } finally {
    window.clearTimeout(timer);
    worker.terminate();
  }
}
export function workingCopy(
  source: CanvasImageSource,
  width: number,
  height: number,
  orientation = 1,
) {
  checkSize(width, height);
  const factor = Math.min(1, WORKING_COPY_MAX_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * factor)),
    h = Math.max(1, Math.round(height * factor));
  const c = document.createElement("canvas");
  const swap = orientation >= 5 && orientation <= 8;
  c.width = swap ? h : w;
  c.height = swap ? w : h;
  const ctx = c.getContext("2d")!;
  const transforms: Record<
    number,
    [number, number, number, number, number, number]
  > = {
    2: [-1, 0, 0, 1, w, 0],
    3: [-1, 0, 0, -1, w, h],
    4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, h, 0],
    7: [0, -1, -1, 0, h, w],
    8: [0, -1, 1, 0, 0, w],
  };
  if (transforms[orientation]) ctx.setTransform(...transforms[orientation]);
  ctx.drawImage(source, 0, 0, w, h);
  return c;
}
