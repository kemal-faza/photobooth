// Optional integration check. Use a local Playwright installation and Chrome.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { unzipSync } = require("fflate");
const { readFile } = require("node:fs/promises");
const url = process.argv[2] ?? "http://127.0.0.1:5173/";
async function check() {
  const browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const problems = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("request", (r) => {
      if (
        r.method() !== "GET" ||
        (!r.url().startsWith("blob:") &&
          new URL(r.url()).origin !== new URL(url).origin)
      )
        problems.push(r.method() + " " + r.resourceType());
    });
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const choose = async (index, n) => {
      const event = page.waitForEvent("filechooser");
      await page.locator(".thumbs button").nth(index).click();
      await (
        await event
      ).setFiles(
        Array(n).fill({
          name: "sample.png",
          mimeType: "image/png",
          buffer: bytes,
        }),
      );
    };
    // The source has red on the left. Only front-camera output should swap it.
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const source = document.createElement("canvas");
        source.width = 640;
        source.height = 480;
        const g = source.getContext("2d");
        const stream = source.captureStream(25);
        const timer = setInterval(() => {
          if (!stream.active) {
            clearInterval(timer);
            return;
          }
          g.fillStyle = "red";
          g.fillRect(0, 0, 320, 480);
          g.fillStyle = "blue";
          g.fillRect(320, 0, 320, 480);
          g.fillStyle = "white";
          g.font = "42px sans-serif";
          g.fillText("ABC 123", 220, 215);
        }, 40);
        return stream;
      };
    });
    await page.goto(url);
    const bytes = Buffer.from(
      await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 800;
        c.height = 400;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "orange";
        ctx.fillRect(0, 0, 400, 400);
        ctx.fillStyle = "blue";
        ctx.fillRect(400, 0, 400, 400);
        return c.toDataURL().split(",")[1];
      }),
      "base64",
    );
    await click("Mulai");
    await page.waitForSelector(".stage canvas");
    assert.equal(
      await page.locator(".stage").evaluate((e) => e.clientHeight),
      844,
    );
    const preview = page.locator(".stage video");
    const mirrored = () =>
      preview.evaluate(
        (v) => new DOMMatrix(getComputedStyle(v).transform).a === -1,
      );
    assert(await mirrored());
    await click("Ganti kamera depan atau belakang");
    await page.waitForSelector(".stage canvas");
    assert(!(await mirrored()));
    await click("Ganti kamera depan atau belakang");
    await page.waitForSelector(".stage canvas");
    assert(await mirrored());
    await page.emulateMedia({ reducedMotion: "reduce" });
    await click("Siap");
    await page.waitForSelector(".digit");
    assert.equal(
      await page
        .locator(".digit")
        .evaluate((e) => getComputedStyle(e).animationName),
      "none",
    );
    await page.waitForSelector(".counter.change");
    assert.equal(await page.locator(".actions .reset").textContent(), "");
    await click("Ulang pose 1");
    await page.waitForTimeout(3150);
    assert.equal(await page.locator(".digit").count(), 0);
    const pose = page.locator(".thumbs img").first();
    const original = await pose.getAttribute("src");
    assert(await page.getByText("Batal").isEnabled());
    await page
      .locator(".stage video")
      .evaluate((v) =>
        v.srcObject.getVideoTracks()[0].dispatchEvent(new Event("ended")),
      );
    await page.getByText("Coba kamera").waitFor();
    assert.equal(await pose.getAttribute("src"), original);
    await click("Batal");
    await choose(1, 2);
    await page.waitForSelector(".sheet");
    assert.equal(await page.locator("button").count(), 1);
    await click("Edit strip");
    for (const media of [
      page.locator(".thumbs img").first(),
      page.locator("video.clip"),
    ]) {
      assert(
        await media.evaluate((el) => {
          const c = document.createElement("canvas");
          const g = c.getContext("2d");
          g.drawImage(el, 0, 0, 100, 100);
          const left = g.getImageData(10, 20, 1, 1).data;
          const right = g.getImageData(90, 20, 1, 1).data;
          return left[2] > 200 && right[0] > 200;
        }),
      );
    }
    assert.equal(await page.locator(".slot").count(), 6);
    assert.equal(await page.locator(".metadata").count(), 0);
    const copies = page.locator('.slot[aria-label*="pose 2,"]');
    assert.equal(await copies.count(), 2);
    const crops = () =>
      copies.evaluateAll((buttons) =>
        buttons.map((b) => {
          const canvas = document.querySelector(".sheet canvas");
          const area = b.getBoundingClientRect(),
            sheet = canvas.getBoundingClientRect();
          const sample = document.createElement("canvas");
          sample.width = sample.height = 160;
          sample
            .getContext("2d")
            .drawImage(
              canvas,
              ((area.x + area.width / 2 - sheet.x) * canvas.width) /
                sheet.width -
                80,
              ((area.y + area.height / 2 - sheet.y) * canvas.height) /
                sheet.height -
                80,
              160,
              160,
              0,
              0,
              160,
              160,
            );
          return sample.toDataURL();
        }),
      );
    const before = await crops();
    await copies.first().focus();
    await page.keyboard.press("=");
    await page.keyboard.press("ArrowRight");
    const after = await crops();
    assert.notEqual(after[0], before[0]);
    assert.equal(after[1], before[1]);
    const edited = await page
      .locator(".sheet canvas")
      .evaluate((c) => c.toDataURL().split(",")[1]);
    await click("Selesai");
    assert.equal(await page.locator("button").count(), 2);
    assert.equal(await page.locator(".reset").textContent(), "");
    const ready = page.waitForEvent("download");
    await click("Unduh");
    const mixedFiles = unzipSync(await readFile(await (await ready).path()));
    const mixedNames = Object.keys(mixedFiles).sort();
    assert.equal(
      Buffer.from(mixedFiles["strip.png"]).equals(
        Buffer.from(edited, "base64"),
      ),
      true,
    );
    assert.equal(mixedNames.length, 4);
    assert(mixedNames.includes("pose-1.jpeg"));
    assert(mixedNames.includes("strip.png"));
    assert(!mixedNames.some((name) => /^pose-[23]\./.test(name)));
    assert(mixedNames.some((name) => /^strip\.(mp4|webm)$/.test(name)));
    assert(mixedNames.some((name) => /^live-1\.(mp4|webm)$/.test(name)));
    page.once("dialog", (d) => d.dismiss());
    await click("Sesi baru");
    await page.waitForSelector(".final");
    page.once("dialog", (d) => d.accept());
    await click("Sesi baru");
    await page.waitForSelector(".stage canvas");
    assert.equal(await page.locator(".thumbs img, video.clip").count(), 0);

    // Skenario 2: semua pose dari galeri -> ZIP hanya berisi strip.png
    await choose(0, 3);
    await page.waitForSelector(".sheet");
    await click("Edit strip");
    assert.equal(await page.locator(".thumbs img").count(), 3);
    assert.equal(await page.locator(".metadata").count(), 0);
    const galleryEdited = await page
      .locator(".sheet canvas")
      .evaluate((c) => c.toDataURL().split(",")[1]);
    await click("Selesai");
    const galleryReady = page.waitForEvent("download");
    await click("Unduh");
    const galleryFiles = unzipSync(
      await readFile(await (await galleryReady).path()),
    );
    const galleryNames = Object.keys(galleryFiles).sort();
    assert.deepEqual(galleryNames, ["strip.png"]);
    assert.equal(
      Buffer.from(galleryFiles["strip.png"]).equals(
        Buffer.from(galleryEdited, "base64"),
      ),
      true,
    );

    // Skenario 3: semua pose dari kamera -> ZIP berisi strip + semua pose & klip kamera
    page.once("dialog", (d) => d.accept());
    await click("Sesi baru");
    await page.waitForSelector(".stage canvas");
    assert.equal(await page.locator(".thumbs img, video.clip").count(), 0);
    await click("Siap");
    await page.waitForSelector(".sheet", { timeout: 45000 });
    await click("Edit strip");
    const cameraEdited = await page
      .locator(".sheet canvas")
      .evaluate((c) => c.toDataURL().split(",")[1]);
    await click("Selesai");
    const cameraReady = page.waitForEvent("download");
    await click("Unduh");
    const cameraFiles = unzipSync(
      await readFile(await (await cameraReady).path()),
    );
    const cameraNames = Object.keys(cameraFiles).sort();
    assert.equal(
      Buffer.from(cameraFiles["strip.png"]).equals(
        Buffer.from(cameraEdited, "base64"),
      ),
      true,
    );
    assert.equal(cameraNames.length, 8);
    for (const i of [1, 2, 3]) {
      assert(cameraNames.includes("pose-" + i + ".jpeg"));
      assert(
        cameraNames.some((name) =>
          new RegExp("^live-" + i + "\\.(mp4|webm)$").test(name),
        ),
      );
    }
    assert(cameraNames.some((name) => /^strip\.(mp4|webm)$/.test(name)));

    assert.deepEqual(problems, []);
    console.log("ZIP campuran:", mixedNames.join(", "));
    console.log("ZIP semua galeri:", galleryNames.join(", "));
    console.log("ZIP semua kamera:", cameraNames.join(", "));
    console.log(
      "Ulang, kamera terputus, galeri, zoom, ZIP (campuran/galeri/kamera), sesi baru dan jaringan lulus",
    );
  } finally {
    await browser.close();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
