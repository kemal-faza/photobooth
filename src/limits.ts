// One owner for every working-copy resize in gallery.ts and media.ts.
export const WORKING_COPY_MAX_SIDE = 3200;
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
      "Resolusi foto terlalu besar. Maksimal 64 MP dan 20.000 px per sisi.",
    );
}
