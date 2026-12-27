import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import {
  formats,
  record,
  originals,
  archive,
  rewind,
  playVideos,
  download,
  revokeAllDownloads,
  even,
} from "../src/media.ts";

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

test("rewind menangani currentTime 0 tanpa event seeked dan timeout tegas", async () => {
  class LazyClip extends EventTarget {
    currentTime = 0;
    readyState = 1;
    seeking = false;
    ended = false;
    pause() {}
    load() {}
  }
  const a = new LazyClip();
  const ready = rewind([a], 500);
  queueMicrotask(() => {
    a.readyState = 2;
    a.dispatchEvent(new Event("loadeddata"));
  });
  await ready;

  const stuck = new LazyClip();
  await assert.rejects(() => rewind([stuck], 40), /Seek gagal/);
});

test("playVideos timeout memutus video yang macet seperti WebKit tersembunyi", async () => {
  let paused = false;
  const hung = {
    play: () => new Promise(() => {}),
    pause: () => {
      paused = true;
    },
  };
  await assert.rejects(() => playVideos([hung], 40), /timeout/i);
  assert.equal(paused, true);

  let okPlayed = false;
  await playVideos(
    [
      {
        play: async () => {
          okPlayed = true;
        },
        pause() {},
      },
    ],
    200,
  );
  assert.equal(okPlayed, true);
});

test("download memicu anchor sinkron tanpa revoke instan dan fallback aman", async (t) => {
  const appended = [];
  const removed = [];
  const revoked = [];
  let clicked = false;
  const originalDocument = globalThis.document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "a");
      return {
        download: "",
        href: "",
        rel: "",
        style: {},
        click() {
          clicked = true;
          assert.equal(appended.length, 1);
          assert.equal(removed.length, 0);
        },
        remove() {
          removed.push(this);
        },
      };
    },
    body: {
      append(node) {
        appended.push(node);
      },
    },
  };
  URL.createObjectURL = () => "blob:managed-test";
  URL.revokeObjectURL = (url) => revoked.push(url);
  t.after(() => {
    globalThis.document = originalDocument;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    revokeAllDownloads();
  });

  const zip = new Blob(["zip"], { type: "application/zip" });
  const mode = download(zip, "photobooth.zip", {
    url: "blob:precreated",
    removeDelayMs: 25,
  });
  assert.equal(mode, "anchor");
  assert.equal(clicked, true);
  assert.equal(appended[0].href, "blob:precreated");
  assert.equal(appended[0].download, "photobooth.zip");
  assert.equal(removed.length, 0);
  assert.equal(revoked.length, 0);

  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(removed.length, 1);
  assert.equal(revoked.length, 0);

  assert.equal(even(601), 602);
  assert.equal(even(1200), 1200);
});
