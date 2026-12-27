import test from "node:test";
import assert from "node:assert/strict";
import { inspect, identify } from "../src/gallery.ts";
import { checkSize, GalleryError } from "../src/limits.ts";
import { originals } from "../src/media.ts";

test("deteksi brand HEIF termasuk compatible brands, tanpa menganggap AVIF sebagai HEIC", () => {
  const iso = (major, compat) =>
    Buffer.from("\0\0\0\x14ftyp" + major + "\0\0\0\0" + compat);
  assert.equal(identify(iso("mif1", "heic")), "heic");
  assert.equal(identify(iso("mif1", "miaf")), "heif");
  assert.equal(identify(iso("mif1", "avif")), "avif");
  assert.equal(identify(iso("isom", "mp42")), undefined);
});
test("tipe foto dari konten terjaga dan foto galeri tidak masuk ZIP", async () => {
  const bytes = Uint8Array.of(255, 216, 255, 1, 2, 3);
  for (const type of ["", "image/heic", "application/octet-stream"]) {
    const photo = await inspect(new File([bytes], "foto.HEIC", { type }));
    assert.equal(photo.type, "image/jpeg");
    assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), bytes);
    assert.deepEqual(originals([{ photo, gallery: true }]), {});
  }
});
test("batasi impor kosong dan berlebih sebelum decode", async () => {
  await assert.rejects(inspect(new File([], "x.jpg")), GalleryError);
  await assert.rejects(inspect({ size: 64 * 1024 * 1024 + 1 }), GalleryError);
  assert.throws(() => checkSize(9000, 9000), GalleryError);
  assert.doesNotThrow(() => checkSize(8064, 6048));
});
