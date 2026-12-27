export class GalleryError extends Error {}
export function checkSize(width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  )
    throw Error();
  if (width * height > 64_000_000 || Math.max(width, height) > 20000)
    throw new GalleryError(
      "Resolusi terlalu besar. Pilih foto hingga 64 MP dan 20.000 piksel per sisi.",
    );
}
