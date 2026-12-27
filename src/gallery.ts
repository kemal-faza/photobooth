import { GalleryError, checkSize } from "./limits.ts";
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
  if (kind === "heic" || kind === "heif" || kind === "avif") {
    // Check spatial extents before allocating decoded pixels, including tiled images.
    const head = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
    const view = new DataView(head.buffer);
    for (let i = 4; i + 16 <= head.length; i++) {
      if (
        head[i] === 105 &&
        view.getUint32(i) === 0x69737065 &&
        view.getUint32(i - 4) === 20
      )
        checkSize(view.getUint32(i + 8), view.getUint32(i + 12));
    }
  }
  return kind ? file.slice(0, file.size, formats[kind]) : file;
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
  const factor = Math.min(1, 3200 / Math.max(width, height));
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
