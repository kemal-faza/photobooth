import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { formats, record, originals, archive } from "../src/media.ts";

test("nama file aman dan ZIP mempertahankan isi asli lintas potongan", async () => {
  const bytes = new Uint8Array(1048599).fill(31);
  const files = originals([
    {
      photo: new File([bytes], "private.PNG"),
      clip: new Blob(["clip"], { type: "video/webm;codecs=vp8" }),
    },
    { photo: new Blob(["svg"], { type: "image/svg+xml" }) },
    { photo: new File(["test"], "foo.html") },
    { photo: new Blob(["heic"], { type: "image/heic" }) },
  ]);
  assert.deepEqual(Object.keys(files), [
    "pose-1.png",
    "live-1.webm",
    "pose-2.svg",
    "pose-3.img",
    "pose-4.heic",
  ]);
  const data = unzipSync(
    new Uint8Array(await (await archive(files)).arrayBuffer()),
  );
  for (const [name, file] of Object.entries(files))
    assert.deepEqual(data[name], new Uint8Array(await file.arrayBuffer()));
});
test("ZIP mengecualikan foto galeri pada semua galeri, campuran, dan semua kamera", async () => {
  const strip = new Blob(["png-strip"], { type: "image/png" });
  const liveStrip = new Blob(["strip-clip"], { type: "video/webm" });
  const cam1 = new Blob(["cam1"], { type: "image/jpeg" });
  const cam2 = new Blob(["cam2"], { type: "image/jpeg" });
  const cam3 = new Blob(["cam3"], { type: "image/jpeg" });
  const clip1 = new Blob(["clip1"], { type: "video/webm;codecs=vp8" });
  const clip2 = new Blob(["clip2"], { type: "video/webm;codecs=vp8" });
  const gal = new File(["gal"], "galeri.jpg", { type: "image/jpeg" });

  // Semua pose dari galeri -> ZIP hanya berisi strip.png
  const allGalleryFiles = {
    ...originals([
      { photo: gal, gallery: true },
      { photo: undefined, gallery: true },
      { photo: gal, clip: clip1, gallery: true },
    ]),
    "strip.png": strip,
  };
  assert.deepEqual(Object.keys(allGalleryFiles), ["strip.png"]);
  const allGalleryZip = unzipSync(
    new Uint8Array(await (await archive(allGalleryFiles)).arrayBuffer()),
  );
  assert.deepEqual(Object.keys(allGalleryZip), ["strip.png"]);
  assert.deepEqual(
    allGalleryZip["strip.png"],
    new Uint8Array(await strip.arrayBuffer()),
  );

  // Campuran galeri + kamera -> hanya foto & klip kamera sesuai nomor pose + strip
  const mixedFiles = {
    ...originals([
      { photo: gal, gallery: true },
      { photo: cam2, clip: clip2, gallery: false },
      { photo: undefined, gallery: true },
      { photo: cam3, gallery: false },
    ]),
    "strip.png": strip,
    "strip.webm": liveStrip,
  };
  assert.deepEqual(Object.keys(mixedFiles), [
    "pose-2.jpeg",
    "live-2.webm",
    "pose-4.jpeg",
    "strip.png",
    "strip.webm",
  ]);
  const mixedZip = unzipSync(
    new Uint8Array(await (await archive(mixedFiles)).arrayBuffer()),
  );
  assert.deepEqual(Object.keys(mixedZip).sort(), [
    "live-2.webm",
    "pose-2.jpeg",
    "pose-4.jpeg",
    "strip.png",
    "strip.webm",
  ]);

  // Semua pose dari kamera -> semua pose & klip + strip
  const allCameraFiles = {
    ...originals([
      { photo: cam1, clip: clip1, gallery: false },
      { photo: cam2, clip: clip2, gallery: false },
      { photo: cam3, gallery: false },
    ]),
    "strip.png": strip,
    "strip.webm": liveStrip,
  };
  const allCameraZip = unzipSync(
    new Uint8Array(await (await archive(allCameraFiles)).arrayBuffer()),
  );
  assert.deepEqual(Object.keys(allCameraZip).sort(), [
    "live-1.webm",
    "live-2.webm",
    "pose-1.jpeg",
    "pose-2.jpeg",
    "pose-3.jpeg",
    "strip.png",
    "strip.webm",
  ]);
});
test("tanpa perekam, stop gagal dan error asinkron memakai fallback foto", async (t) => {
  assert.deepEqual(formats(), []);
  class Fake {
    state = "recording";
    start() {}
    stop() {
      throw Error();
    }
  }
  globalThis.MediaRecorder = Fake;
  t.after(() => delete globalThis.MediaRecorder);
  assert.equal(await record({}, ["video/mp4"]).finish(), undefined);
  Fake.prototype.stop = function () {
    queueMicrotask(() => this.onerror());
  };
  assert.equal(await record({}, ["video/mp4"]).finish(), undefined);
});

test("semua klip selesai seek sebelum siap diputar", async () => {
  const { rewind } = await import("../src/media.ts");
  class Clip extends EventTarget {
    currentTime = 1;
    pause() {
      this.paused = true;
    }
  }
  const a = new Clip(),
    b = new Clip();
  let ready = false;
  const done = rewind([a, b]).then(() => (ready = true));
  assert(a.paused && b.paused);
  assert.equal(a.currentTime, 0);
  a.dispatchEvent(new Event("seeked"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ready, false);
  b.dispatchEvent(new Event("seeked"));
  await done;
  assert.equal(ready, true);
});
