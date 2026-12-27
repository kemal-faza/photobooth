import { heicTo } from "heic-to/csp";
self.onmessage = async ({ data: blob }: MessageEvent<Blob>) => {
  try {
    const bitmap = await heicTo({ blob, type: "bitmap" });
    self.postMessage({ bitmap }, { transfer: [bitmap] });
  } catch {
    self.postMessage({ error: "" });
  }
};
