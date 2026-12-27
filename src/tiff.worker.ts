import utif from "utif";
import { checkSize, GalleryError } from "./limits";
self.onmessage = async ({ data: file }: MessageEvent<Blob>) => {
  try {
    const buffer = await file.arrayBuffer();
    const [page] = utif.decode(buffer);
    const tag = (key: string) => Number((page[key] as number[])?.[0]);
    checkSize(tag("t256"), tag("t257"));
    utif.decodeImage(buffer, page);
    const rgba = utif.toRGBA8(page);
    const pixels = new ImageData(
      new Uint8ClampedArray(
        rgba.buffer as ArrayBuffer,
        rgba.byteOffset,
        rgba.byteLength,
      ),
      page.width,
      page.height,
    );
    const bitmap = await createImageBitmap(pixels);
    self.postMessage(
      { bitmap, orientation: tag("t274") },
      { transfer: [bitmap] },
    );
  } catch (error) {
    self.postMessage({
      error: error instanceof GalleryError ? error.message : "",
    });
  }
};
