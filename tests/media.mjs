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
  attach,
  encodeFallback,
  cameraRecorder,
  photo,
  release,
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

test("finish perekam menghormati anggaran timeout dari pemanggil", async (t) => {
  class Hung {
    static isTypeSupported() {
      return true;
    }
    state = "recording";
    start() {}
    stop() {
      // onstop tidak pernah datang; finish harus tetap selesai dalam anggaran.
    }
  }
  globalThis.MediaRecorder = Hung;
  t.after(() => delete globalThis.MediaRecorder);
  const begin = performance.now();
  assert.equal(await record({}, ["video/mp4"]).finish(40), undefined);
  assert.ok(
    performance.now() - begin < 1000,
    "finish(40) tidak boleh menunggu timeout default 3500",
  );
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

test("klip tetap disimpan saat pratinjau video gagal atau timeout", async (t) => {
  const created = [];
  let injected = 0;
  const originalDocument = globalThis.document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const revoked = [];
  URL.createObjectURL = (blob) => {
    injected++;
    return "blob:preview-" + injected;
  };
  URL.revokeObjectURL = (url) => revoked.push(url);
  class FakeVideo {
    readyState = 0;
    constructor() {
      this.attrs = {};
      created.push(this);
    }
    setAttribute(name, value) {
      this.attrs[name] = value;
    }
    removeAttribute(name) {
      delete this.attrs[name];
    }
    pause() {
      this.paused = true;
    }
    remove() {
      this.removed = true;
    }
    load() {
      if (this.mode === "error") this.onerror?.();
      if (this.mode === "ok") this.readyState = 2;
    }
  }
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "video");
      return new FakeVideo();
    },
    body: {
      append() {},
    },
  };
  t.after(() => {
    globalThis.document = originalDocument;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });
  const clip = new Blob(["clip"], { type: "video/webm" });

  // Error event: clip is kept for ZIP, hidden preview is detached.
  const poseError = { gallery: false };
  const originalCreate = globalThis.document.createElement;
  globalThis.document.createElement = (tag) => {
    const v = originalCreate(tag);
    v.mode = "error";
    return v;
  };
  await attach(poseError, clip, 50);
  assert.equal(poseError.clip, clip);
  assert.equal(poseError.video, undefined);
  assert.equal(created.at(-1).removed, true);
  assert.ok(revoked.includes("blob:preview-1"));

  // Timeout without loadeddata: clip still kept.
  const poseTimeout = { gallery: false };
  globalThis.document.createElement = (tag) => {
    const v = originalCreate(tag);
    v.mode = "hang";
    return v;
  };
  await attach(poseTimeout, clip, 20);
  assert.equal(poseTimeout.clip, clip);
  assert.equal(poseTimeout.video, undefined);

  // Successful preview: video is attached and not removed.
  const poseOk = { gallery: false, image: { src: "" } };
  globalThis.document.createElement = (tag) => {
    const v = originalCreate(tag);
    v.mode = "ok";
    return v;
  };
  await attach(poseOk, clip, 50);
  assert.equal(poseOk.clip, clip);
  assert.ok(poseOk.video);
  assert.equal(poseOk.video.removed, undefined);
  release(poseOk);

  // originals reads p.clip even when no preview video exists.
  assert.deepEqual(Object.keys(originals([{ clip, gallery: false }])), [
    "live-1.webm",
  ]);
});

test("encodeFallback mencoba JPEG saat encode PNG gagal", async () => {
  const types = [];
  const canvas = {
    toBlob(callback, type) {
      types.push(type);
      if (type === "image/png") callback(null);
      else callback(new Blob(["jpeg"], { type }));
    },
  };
  const out = await encodeFallback(canvas, ["image/png", "image/jpeg"], 100);
  assert.equal(out.type, "image/jpeg");
  assert.deepEqual(types, ["image/png", "image/jpeg"]);
});

test("foto galeri besar diperkecil lewat createImageBitmap dan disimpan JPEG", async (t) => {
  const original = {
    document: globalThis.document,
    Image: globalThis.Image,
    createImageBitmap: globalThis.createImageBitmap,
    createObjectURL: URL.createObjectURL,
    revokeObjectURL: URL.revokeObjectURL,
  };
  const jpeg = Buffer.alloc(20);
  Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8]).copy(jpeg);
  jpeg.writeUInt16BE(4000, 7);
  jpeg.writeUInt16BE(6000, 9);
  let bitmapOptions;
  let closed = false;
  const encoded = [];
  const urls = [];
  let outputSize;
  class FakeImage {
    src = "";
    naturalWidth = 6000;
    naturalHeight = 4000;
    async decode() {}
  }
  globalThis.Image = FakeImage;
  URL.createObjectURL = (blob) => {
    urls.push(blob);
    return "blob:test-" + urls.length;
  };
  URL.revokeObjectURL = () => {};
  globalThis.createImageBitmap = async (_blob, options) => {
    bitmapOptions = options;
    return {
      width:
        options.resizeWidth ?? Math.round((options.resizeHeight * 6000) / 4000),
      height:
        options.resizeHeight ?? Math.round((options.resizeWidth * 4000) / 6000),
      close() {
        closed = true;
      },
    };
  };
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "canvas");
      return {
        width: 0,
        height: 0,
        getContext() {
          return { drawImage() {}, setTransform() {} };
        },
        toBlob(callback, type) {
          outputSize = { width: this.width, height: this.height };
          encoded.push(type);
          callback(new Blob(["encoded"], { type }));
        },
      };
    },
  };
  t.after(() => {
    globalThis.document = original.document;
    globalThis.Image = original.Image;
    globalThis.createImageBitmap = original.createImageBitmap;
    URL.createObjectURL = original.createObjectURL;
    URL.revokeObjectURL = original.revokeObjectURL;
  });

  const pose = await photo(
    new File([jpeg], "besar.jpg", { type: "image/jpeg" }),
  );
  assert.ok(bitmapOptions);
  assert.equal(bitmapOptions.resizeWidth, 3200);
  assert.equal(bitmapOptions.resizeHeight, undefined);
  assert.deepEqual(outputSize, { width: 3200, height: 2133 });
  assert.equal(closed, true);
  assert.deepEqual(encoded, ["image/jpeg"]);
  assert.equal(urls.length, 1);
  assert.equal(urls[0].type, "image/jpeg");
  assert.equal(pose.gallery, true);
  assert.equal(pose.photo, undefined);
  release(pose);
});

test("foto JPEG EXIF 6/8 di atas 3200 px dihitung dengan dimensi terorientasi", async (t) => {
  const original = {
    document: globalThis.document,
    Image: globalThis.Image,
    createImageBitmap: globalThis.createImageBitmap,
    createObjectURL: URL.createObjectURL,
    revokeObjectURL: URL.revokeObjectURL,
  };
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
  class FakeImage {
    src = "";
    naturalWidth = 4000;
    naturalHeight = 6000;
    async decode() {}
  }
  globalThis.Image = FakeImage;
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = () => {};
  let outputSize;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "canvas");
      return {
        width: 0,
        height: 0,
        getContext() {
          return { drawImage() {}, setTransform() {} };
        },
        toBlob(callback, type) {
          outputSize = { width: this.width, height: this.height };
          callback(new Blob(["encoded"], { type }));
        },
      };
    },
  };
  t.after(() => {
    globalThis.document = original.document;
    globalThis.Image = original.Image;
    globalThis.createImageBitmap = original.createImageBitmap;
    URL.createObjectURL = original.createObjectURL;
    URL.revokeObjectURL = original.revokeObjectURL;
  });

  for (const orientation of [6, 8]) {
    let bitmapOptions;
    let closed = false;
    globalThis.createImageBitmap = async (_blob, options) => {
      bitmapOptions = options;
      return {
        width: 2133,
        height: 3200,
        close() {
          closed = true;
        },
      };
    };
    const pose = await photo(
      new File([jpegWithExif(6000, 4000, orientation)], "potret.jpg", {
        type: "image/jpeg",
      }),
    );
    assert.ok(bitmapOptions);
    assert.equal(bitmapOptions.resizeWidth, undefined);
    assert.equal(bitmapOptions.resizeHeight, 3200);
    assert.deepEqual(outputSize, { width: 2133, height: 3200 });
    assert.equal(closed, true);
    release(pose);
  }
});

test("kamera depan tanpa captureStream tetap merekam klip tanpa cermin", async (t) => {
  const originalMediaRecorder = globalThis.MediaRecorder;
  const originalCanvas = globalThis.HTMLCanvasElement;
  class FakeRecorder {
    static isTypeSupported() {
      return true;
    }
    state = "recording";
    constructor(stream, options) {
      this.stream = stream;
      this.mimeType = options.mimeType;
    }
    start() {
      this.ondataavailable?.({ data: new Blob(["clip"]) });
    }
    stop() {
      this.state = "inactive";
      this.onstop?.();
    }
  }
  globalThis.MediaRecorder = FakeRecorder;
  globalThis.HTMLCanvasElement = { prototype: {} };
  t.after(() => {
    globalThis.MediaRecorder = originalMediaRecorder;
    globalThis.HTMLCanvasElement = originalCanvas;
  });
  const stream = { getTracks: () => [] };
  const recorder = cameraRecorder({}, stream, true, ["video/webm"]);
  assert.ok(recorder);
  assert.equal(recorder.mirrored, false);
  const clip = await recorder.finish();
  assert.ok(clip && clip.size > 0);
});
