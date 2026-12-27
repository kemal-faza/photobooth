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
