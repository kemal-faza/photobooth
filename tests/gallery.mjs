import test from "node:test";
import assert from "node:assert/strict";
import { inspect, identify, dimensions, imageSize } from "../src/gallery.ts";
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
test("dimensi dibaca dari header JPEG, PNG, dan WebP sebelum decode", async () => {
  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x0f, 0xa0, 0x17, 0x70, 3, 1, 0x22, 0, 2,
    0x11, 1, 3, 0x11, 1,
  ]);
  assert.deepEqual(dimensions(jpeg), { width: 6000, height: 4000 });

  const png = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
  png.writeUInt32BE(13, 8);
  png.write("IHDR", 12);
  png.writeUInt32BE(1200, 16);
  png.writeUInt32BE(1800, 20);
  assert.deepEqual(dimensions(png), { width: 1200, height: 1800 });

  const webp = Buffer.alloc(30);
  webp.write("RIFF", 0);
  webp.write("WEBP", 8);
  webp.write("VP8X", 12);
  webp.writeUIntLE(1200 - 1, 24, 3);
  webp.writeUIntLE(1800 - 1, 27, 3);
  assert.deepEqual(dimensions(webp), { width: 1200, height: 1800 });
});
function jpegWithExif(width, height, orientation) {
  const tiff = Buffer.alloc(26);
  tiff.write("II", 0, "ascii");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  tiff.writeUInt32LE(0, 22);
  const app1 = Buffer.concat([
    Buffer.from([0xff, 0xe1, 0, 34]),
    Buffer.from("Exif\0\0", "binary"),
    tiff,
  ]);
  const sof = Buffer.alloc(20);
  Buffer.from([0xff, 0xc0, 0, 17, 8]).copy(sof);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof]);
}
test("imageSize menerapkan EXIF orientation 6/8 untuk JPEG potret", async () => {
  for (const orientation of [6, 8]) {
    const bytes = jpegWithExif(6000, 4000, orientation);
    assert.deepEqual(dimensions(bytes), { width: 6000, height: 4000 });
    const file = new File([bytes], "foto.jpg", { type: "image/jpeg" });
    assert.deepEqual(await imageSize(file), { width: 4000, height: 6000 });
  }
  assert.deepEqual(
    await imageSize(
      new File([jpegWithExif(6000, 4000, 1)], "foto.jpg", {
        type: "image/jpeg",
      }),
    ),
    { width: 6000, height: 4000 },
  );
});
test("JPEG melebihi batas ditolak dari header tanpa decode", async () => {
  const jpeg = (width, height) => {
    const b = Buffer.alloc(20);
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8]).copy(b);
    b.writeUInt16BE(height, 7);
    b.writeUInt16BE(width, 9);
    return b;
  };
  await assert.rejects(
    inspect(new File([jpeg(9000, 9000)], "besar.jpg", { type: "image/jpeg" })),
    GalleryError,
  );
  const ok = await inspect(
    new File([jpeg(6000, 4000)], "ok.jpg", { type: "image/jpeg" }),
  );
  assert.equal(ok.type, "image/jpeg");
});
test("ISOBMFF HEIC/AVIF memindai ispe di luar 1 MB dan menolak yang rusak", async () => {
  const box = (type, payload) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + payload.length, 0);
    head.write(type, 4, "ascii");
    return Buffer.concat([head, payload]);
  };
  const ispe = (width, height) => {
    const payload = Buffer.alloc(12);
    payload.writeUInt32BE(width, 4);
    payload.writeUInt32BE(height, 8);
    return box("ispe", payload);
  };
  const irot = (angle) => box("irot", Buffer.from([angle]));
  const meta = (width, height, rotation) =>
    box(
      "meta",
      Buffer.concat([
        Buffer.alloc(4),
        box(
          "iprp",
          box(
            "ipco",
            Buffer.concat([
              ispe(width, height),
              ...(rotation === undefined ? [] : [irot(rotation)]),
            ]),
          ),
        ),
      ]),
    );
  const ftyp = box(
    "ftyp",
    Buffer.concat([Buffer.from("mif1"), Buffer.alloc(4), Buffer.from("heic")]),
  );
  const free = box("free", Buffer.alloc(1024 * 1024 + 512));

  const valid = await inspect(
    new File([Buffer.concat([ftyp, free, meta(4032, 3024)])], "a.heic"),
  );
  assert.equal(valid.type, "image/heic");
  assert.deepEqual(await imageSize(valid), { width: 4032, height: 3024 });
  for (const rotation of [1, 3]) {
    const rotated = await inspect(
      new File(
        [Buffer.concat([ftyp, meta(6000, 4000, rotation)])],
        `rot-${rotation}.heic`,
      ),
    );
    assert.deepEqual(await imageSize(rotated), {
      width: 4000,
      height: 6000,
    });
  }
  assert.deepEqual(
    await imageSize(
      new File([Buffer.concat([ftyp, meta(6000, 4000, 0)])], "rot-0.heic"),
    ),
    { width: 6000, height: 4000 },
  );
  await assert.rejects(
    inspect(
      new File([Buffer.concat([ftyp, free, meta(10000, 10000)])], "big.heic"),
    ),
    GalleryError,
  );
  await assert.rejects(
    inspect(
      new File(
        [Buffer.concat([ftyp, box("free", Buffer.alloc(16))])],
        "bad.heic",
      ),
    ),
    GalleryError,
  );
});
