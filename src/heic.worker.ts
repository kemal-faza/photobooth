import { heicTo } from "heic-to/csp";
import { GalleryError, checkSize } from "./limits";
self.onmessage = async ({ data: blob }: MessageEvent<Blob>) => {
  try {
    const bitmap = await heicTo({ blob, type: "bitmap" });
    try {
      checkSize(bitmap.width, bitmap.height);
    } catch (error) {
      bitmap.close();
      throw error;
    }
    self.postMessage({ bitmap }, { transfer: [bitmap] });
  } catch (error) {
    self.postMessage({
      error: error instanceof GalleryError ? error.message : "",
    });
  }
};
