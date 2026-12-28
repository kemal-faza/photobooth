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
      window.__cameraPalette = ["red", "blue"];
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
          const [left, right] = window.__cameraPalette;
          g.fillStyle = left;
          g.fillRect(0, 0, 320, 480);
          g.fillStyle = right;
          g.fillRect(320, 0, 320, 480);
          g.fillStyle = "white";
          g.font = "42px sans-serif";
          g.fillText("ABC 123", 220, 215);
        }, 40);
        return stream;
      };
    });
    await page.goto(url);
    for (const path of [
      "/favicon.ico",
      "/favicon-32x32.png",
      "/favicon-192x192.png",
      "/apple-touch-icon.png",
    ]) {
      const res = await page.request.get(new URL(path, url).toString());
      assert.equal(res.status(), 200, path + " harus HTTP 200");
    }
    const iconHrefs = await page
      .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    assert(iconHrefs.includes("/favicon.ico"));
    assert(iconHrefs.includes("/favicon-32x32.png"));
    assert(iconHrefs.includes("/favicon-192x192.png"));
    assert(iconHrefs.includes("/apple-touch-icon.png"));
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
    await page.waitForSelector(".editor .sheet");
    assert.equal(
      await page.getByRole("button", { name: "Edit strip", exact: true }).count(),
      0,
    );
    assert.equal(
      await page.locator(".frame-switch, .frame-pill, main.editor [role=radio]").count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Selesai", exact: true }).isEnabled(),
      true,
    );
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

    // Alur Take ulang di Edit Strip: pilih pose -> masuk kamera -> batal -> take ulang -> kembali ke Edit Strip
    await page
      .getByRole("button", { name: "Pilih Pose 1", exact: true })
      .click();
    assert.equal(await page.locator(".slot.active").count(), 2);
    const pose1BeforeRetake = await page
      .locator(".thumbs img")
      .first()
      .getAttribute("src");
    await click("Take ulang Pose 1");
    await page.waitForSelector(".stage canvas");
    assert.equal(await page.locator("h1").textContent(), "Take ulang Pose 1");
    await click("Batal");
    await page.waitForSelector(".editor .sheet");
    assert.equal(
      await page.locator(".thumbs img").first().getAttribute("src"),
      pose1BeforeRetake,
    );
    assert.deepEqual(await crops(), after);

    // Take ulang Pose 1 dengan warna baru (hijau/kuning) -> langsung kembali ke Edit Strip, crop Pose 2 tetap utuh
    await page.evaluate(() => {
      window.__cameraPalette = ["lime", "yellow"];
    });
    await click("Take ulang Pose 1");
    await page.waitForSelector(".stage canvas");
    await click("Siap");
    await page.waitForSelector(".editor .sheet", { timeout: 20000 });
    const pose1AfterRetake = await page
      .locator(".thumbs img")
      .first()
      .getAttribute("src");
    assert.notEqual(pose1AfterRetake, pose1BeforeRetake);
    assert.deepEqual(await crops(), after);
    assert(
      await page
        .locator(".thumbs img")
        .first()
        .evaluate((el) => {
          const c = document.createElement("canvas");
          const g = c.getContext("2d");
          g.drawImage(el, 0, 0, 100, 100);
          const left = g.getImageData(10, 20, 1, 1).data;
          const right = g.getImageData(90, 20, 1, 1).data;
          // Front camera mirrored: yellow on left (R+G high, B low), lime on right (G high, R low)
          return (
            left[0] > 200 &&
            left[1] > 200 &&
            left[2] < 50 &&
            right[1] > 200 &&
            right[0] < 50
          );
        }),
    );
    await page.evaluate(() => {
      window.__cameraPalette = ["red", "blue"];
    });

    const edited = await page
      .locator(".sheet canvas")
      .evaluate((c) => c.toDataURL().split(",")[1]);
    await click("Selesai");
    assert.equal(await page.locator("button").count(), 2);
    assert.equal(
      (await page.locator(".reset").textContent()).trim(),
      "Sesi baru",
    );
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
    await page.waitForSelector(".home .frames");
    assert.equal(await page.locator(".frame-card").count(), 4);
    assert.equal(
      await page.getByRole("radio", { name: "Alkateri" }).getAttribute("aria-checked"),
      "true",
    );
    await page.getByRole("radio", { name: "FSTVLST" }).click();
    assert.equal(
      await page.locator(".home .preview").getAttribute("alt"),
      "Preview dua strip FSTVLST",
    );
    await click("Mulai");
    await page.waitForSelector(".stage canvas");
    assert.equal(await page.locator(".thumbs img, video.clip").count(), 0);
    assert.equal(await page.locator(".frames, .frame-switch, .frame-pill").count(), 0);

    // Skenario 2: semua pose dari galeri di FSTVLST -> editor langsung, retake jaga frame & urutan, ZIP hanya strip.png
    await choose(0, 3);
    await page.waitForSelector(".editor .sheet");
    assert.equal(await page.locator(".thumbs img").count(), 3);
    assert.equal(await page.locator(".metadata").count(), 0);
    assert.equal(
      await page.getByRole("button", { name: "Edit strip", exact: true }).count(),
      0,
    );
    assert.equal(
      await page.locator('.frame-switch, .frame-pill, main.editor [role="radiogroup"], main.editor [role=radio]').count(),
      0,
    );
    const poseOrder = () =>
      page
        .locator(".slot")
        .evaluateAll((slots) => slots.map((s) => Number(s.dataset.pose)));
    const ordered = await poseOrder();
    assert.deepEqual(ordered.slice(0, 3), [0, 1, 2]);
    assert.deepEqual(ordered.slice(3).sort(), [0, 1, 2]);
    assert.notDeepEqual(ordered.slice(3), [0, 1, 2]);
    assert.ok(ordered.slice(3).every((id, j) => id !== j));
    await page.locator(".slot").nth(3).press("=");
    assert.deepEqual(await poseOrder(), ordered);
    const fstvlstPose1BeforeRetake = await page
      .locator(".thumbs img")
      .first()
      .getAttribute("src");
    await click("Pilih Pose 1");
    await click("Take ulang Pose 1");
    await page.waitForSelector(".stage canvas");
    assert.equal(await page.locator("h1").textContent(), "Take ulang Pose 1");
    assert.equal(await page.locator(".frames, .frame-switch, .frame-pill").count(), 0);
    await choose(0, 1);
    await page.waitForSelector(".editor .sheet");
    assert.equal(await page.locator(".thumbs img").count(), 3);
    assert.notEqual(
      await page.locator(".thumbs img").first().getAttribute("src"),
      fstvlstPose1BeforeRetake,
    );
    assert.deepEqual(await poseOrder(), ordered);
    assert.equal(
      await page.locator(".editor .sheet canvas").getAttribute("aria-label"),
      "Dua strip FSTVLST",
    );
    assert.equal(
      await page.locator('.frame-switch, .frame-pill, main.editor [role="radiogroup"], main.editor [role=radio]').count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Selesai", exact: true }).isEnabled(),
      true,
    );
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

    // Skenario 3: semua pose dari kamera -> langsung editor, Selesai tanpa perubahan, ZIP lengkap
    page.once("dialog", (d) => d.accept());
    await click("Sesi baru");
    await page.waitForSelector(".home .frames");
    await page.getByRole("radio", { name: "Alkateri" }).click();
    await click("Mulai");
    await page.waitForSelector(".stage canvas");
    assert.equal(await page.locator(".thumbs img, video.clip").count(), 0);
    await click("Siap");
    await page.waitForSelector(".editor .sheet", { timeout: 45000 });
    assert.equal(
      await page.locator(".editor .sheet canvas").getAttribute("aria-label"),
      "Dua strip Alkateri",
    );
    assert.equal(
      await page.getByRole("button", { name: "Edit strip", exact: true }).count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Selesai", exact: true }).isEnabled(),
      true,
    );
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

    // Skenario 4: simulasi iOS/WebKit video.play() macet & revoke URL tidak instan -> fallback ZIP tetap valid & tidak macet
    const iosPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const iosProblems = [];
    iosPage.on("pageerror", (e) => iosProblems.push(String(e)));
    await iosPage.addInitScript(() => {
      const revoked = [];
      const origRevoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = (u) => {
        revoked.push(u);
        return origRevoke(u);
      };
      window.__revokedUrls = revoked;
      const origPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (this.classList.contains("clip")) return new Promise(() => {});
        return origPlay.call(this);
      };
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
          g.fillStyle = "purple";
          g.fillRect(0, 0, 640, 480);
        }, 40);
        return stream;
      };
    });
    await iosPage.goto(url);
    await iosPage.getByRole("button", { name: "Mulai", exact: true }).click();
    await iosPage.waitForSelector(".stage canvas");
    await iosPage.getByRole("button", { name: "Siap", exact: true }).click();
    await iosPage.waitForSelector(".counter.change", { timeout: 12000 });
    await iosPage
      .getByRole("button", { name: "Ulang pose 1", exact: true })
      .click();
    await iosPage.getByRole("button", { name: "Batal", exact: true }).click();
    const iosEvent = iosPage.waitForEvent("filechooser");
    await iosPage.locator(".thumbs button").nth(1).click();
    await (
      await iosEvent
    ).setFiles(
      Array(2).fill({
        name: "sample.png",
        mimeType: "image/png",
        buffer: bytes,
      }),
    );
    await iosPage.waitForSelector(".editor .sheet");
    assert.equal(
      await iosPage
        .getByRole("button", { name: "Edit strip", exact: true })
        .count(),
      0,
    );
    await iosPage.getByRole("button", { name: "Selesai", exact: true }).click();
    const unduhBtn = iosPage.getByRole("button", {
      name: "Unduh",
      exact: true,
    });
    // Anggaran video strip memang 10 detik; arsip sesudahnya butuh kelonggaran.
    await unduhBtn.waitFor({ state: "visible", timeout: 20000 });
    await iosPage.waitForFunction(
      () => {
        const b = document.querySelector("button.primary");
        return b && !b.disabled && b.textContent?.includes("Unduh");
      },
      null,
      { timeout: 10000 },
    );
    const revokedBefore = await iosPage.evaluate(
      () => window.__revokedUrls.length,
    );
    const iosDownload = iosPage.waitForEvent("download");
    await unduhBtn.click();
    const iosFiles = unzipSync(
      await readFile(await (await iosDownload).path()),
    );
    const iosNames = Object.keys(iosFiles).sort();
    assert(iosNames.includes("strip.png"));
    assert(iosNames.includes("pose-1.jpeg"));
    assert(iosNames.some((name) => /^live-1\.(mp4|webm)$/.test(name)));
    assert(!iosNames.some((name) => /^strip\.(mp4|webm)$/.test(name)));
    const revokedAfter = await iosPage.evaluate(
      () => window.__revokedUrls.length,
    );
    assert.equal(revokedAfter, revokedBefore);
    assert.deepEqual(iosProblems, []);
    await iosPage.close();

    // Skenario 5: katalog multi-frame, lazy loading, pilih frame di beranda, editor tanpa pengalih frame, render & ZIP
    const dcPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const dcProblems = [];
    const requestedUrls = [];
    dcPage.on("pageerror", (e) => dcProblems.push(String(e)));
    dcPage.on("request", (r) => {
      requestedUrls.push(r.url());
      if (
        r.method() !== "GET" ||
        (!r.url().startsWith("blob:") &&
          new URL(r.url()).origin !== new URL(url).origin)
      )
        dcProblems.push(r.method() + " " + r.resourceType());
    });
    await dcPage.addInitScript(() => {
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
          g.fillStyle = "#e8a87c";
          g.fillRect(0, 0, 640, 480);
        }, 40);
        return stream;
      };
    });
    await dcPage.goto(url);
    await dcPage.waitForSelector(".frames");
    const alkRadio = dcPage.getByRole("radio", { name: "Alkateri" });
    const dcRadio = dcPage.getByRole("radio", { name: "Daniel Caesar" });
    const dongkerRadio = dcPage.getByRole("radio", { name: "Dongker" });
    assert.equal(await dcPage.locator(".frame-card").count(), 4);
    assert.equal(await alkRadio.getAttribute("aria-checked"), "true");
    assert.equal(await dcRadio.getAttribute("aria-checked"), "false");
    assert.equal(await dongkerRadio.getAttribute("aria-checked"), "false");
    // Radiogroup: satu tab stop, panah memindahkan pilihan dan fokus.
    const tabIndexes = () =>
      dcPage
        .locator(".frame-card")
        .evaluateAll((els) => els.map((e) => e.tabIndex));
    assert.deepEqual(await tabIndexes(), [0, -1, -1, -1]);
    await alkRadio.focus();
    await dcPage.keyboard.press("ArrowRight");
    assert.equal(await dcRadio.getAttribute("aria-checked"), "true");
    assert.equal(
      await dcPage.evaluate(
        () => document.activeElement === document.querySelectorAll(".frame-card")[1],
      ),
      true,
    );
    assert.deepEqual(await tabIndexes(), [-1, 0, -1, -1]);
    await alkRadio.click();
    // Pastikan 4 kartu frame pas 1 baris rapi di mobile tanpa overflow horizontal
    const mobileCards = await dcPage.locator(".frame-card").evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right };
      }),
    );
    assert(
      mobileCards.every(
        (c) =>
          Math.abs(c.y - mobileCards[0].y) < 2 &&
          c.w >= 80 &&
          c.h >= 58 &&
          c.right <= 390,
      ),
      "4 kartu frame di mobile harus 1 baris proporsional tanpa overflow",
    );
    // Lazy-load check: tidak ada mask.png maupun overlay.png yang diunduh di beranda awal.
    // Abaikan stub `?import` Vite di dev; yang dijaga adalah muatan gambarnya.
    assert.equal(
      requestedUrls.some(
        (u) => !u.includes("?import") && /(?:overlay|mask).*\.(?:png|webp)/i.test(u),
      ),
      false,
      "overlay/mask tidak boleh dimuat sebelum Mulai",
    );
    await dcPage.getByRole("radio", { name: "FSTVLST" }).click();
    assert.equal(
      await dcPage.locator(".home .preview").getAttribute("alt"),
      "Preview dua strip FSTVLST",
    );
    await dcRadio.click();
    assert.equal(await dcRadio.getAttribute("aria-checked"), "true");
    assert.equal(
      await dcPage.locator(".home .preview").getAttribute("alt"),
      "Preview dua strip Daniel Caesar",
    );
    await dongkerRadio.click();
    assert.equal(await dongkerRadio.getAttribute("aria-checked"), "true");
    assert.equal(
      await dcPage.locator(".home .preview").getAttribute("alt"),
      "Preview dua strip Dongker",
    );
    assert.equal(
      await dcPage
        .locator(".home button.primary")
        .evaluate((el) => getComputedStyle(el).color),
      "rgb(255, 255, 255)",
      "Tombol Mulai untuk Dongker harus berkontras teks putih",
    );
    await dcPage.getByRole("button", { name: "Mulai", exact: true }).click();
    await dcPage.waitForSelector(".stage canvas");
    const dcChooser = dcPage.waitForEvent("filechooser");
    await dcPage.locator(".thumbs button").nth(0).click();
    await (
      await dcChooser
    ).setFiles(
      Array(3).fill({
        name: "sample.png",
        mimeType: "image/png",
        buffer: bytes,
      }),
    );
    await dcPage.waitForSelector(".editor .sheet");
    assert.equal(
      await dcPage
        .getByRole("button", { name: "Edit strip", exact: true })
        .count(),
      0,
    );
    assert.equal(await dcPage.locator(".editor .slot").count(), 6);
    assert.equal(await dcPage.locator(".editor .sheet svg").count(), 1);
    assert.equal(
      await dcPage
        .locator('.frame-switch, .frame-pill, main.editor [role="radiogroup"], main.editor [role=radio]')
        .count(),
      0,
    );
    assert.equal(
      await dcPage.locator(".editor .sheet canvas").getAttribute("aria-label"),
      "Dua strip Dongker",
    );
    assert.equal(
      await dcPage.getByRole("button", { name: "Selesai", exact: true }).isEnabled(),
      true,
    );

    const sampleTopPixel = () =>
      dcPage.locator(".sheet canvas").evaluate((c) => {
        const g = c.getContext("2d");
        const top = Array.from(g.getImageData(300, 20, 1, 1).data);
        const bot = Array.from(g.getImageData(300, 1785, 1, 1).data);
        const rightTop = Array.from(g.getImageData(900, 20, 1, 1).data);
        const rightBot = Array.from(g.getImageData(900, 1785, 1, 1).data);
        const logoInk = Array.from(g.getImageData(104, 110, 1, 1).data);
        const marginGrey = Array.from(g.getImageData(300, 240, 1, 1).data);
        return {
          top,
          bot,
          rightTop,
          rightBot,
          logoInk,
          marginGrey,
          w: c.width,
          h: c.height,
        };
      });

    // Verifikasi Dongker: dua strip simetris, kertas abu-abu 35mm, logo hitam di atas
    const dongkerPx = await sampleTopPixel();
    assert.equal(dongkerPx.w, 1200);
    assert.equal(dongkerPx.h, 1800);
    assert(
      Math.abs(dongkerPx.marginGrey[0] - dongkerPx.marginGrey[1]) < 20 &&
        Math.abs(dongkerPx.marginGrey[1] - dongkerPx.marginGrey[2]) < 20 &&
        dongkerPx.marginGrey[0] > 90 &&
        dongkerPx.marginGrey[0] < 220,
      "Latar Dongker harus abu-abu 35mm netral",
    );
    assert(
      dongkerPx.logoInk[0] < 60 &&
        dongkerPx.logoInk[1] < 60 &&
        dongkerPx.logoInk[2] < 60,
      "Logo Dongker di atas harus hitam pekat",
    );
    const dongkerSlotTops = await dcPage
      .locator(".slot")
      .evaluateAll((els) => els.map((e) => parseFloat(e.style.top)));
    assert(
      Math.abs(dongkerSlotTops[0] - dongkerSlotTops[3]) < 0.01,
      "Slot kiri dan kanan Dongker harus simetris",
    );

    // Frame Dongker tetap terkunci saat navigasi take ulang lalu batal
    await dcPage
      .getByRole("button", { name: "Pilih Pose 2", exact: true })
      .click();
    await dcPage
      .getByRole("button", { name: "Take ulang Pose 2", exact: true })
      .click();
    await dcPage.waitForSelector(".stage canvas");
    assert.equal(await dcPage.locator("h1").textContent(), "Take ulang Pose 2");
    assert.equal(
      await dcPage
        .locator(".frames, .frame-switch, .frame-pill, [role=radio]")
        .count(),
      0,
    );
    await dcPage.getByRole("button", { name: "Batal", exact: true }).click();
    await dcPage.waitForSelector(".editor .sheet");
    assert.equal(await dcPage.locator(".editor .slot").count(), 6);
    assert.equal(await dcPage.locator(".editor .sheet svg").count(), 1);
    assert.equal(
      await dcPage
        .locator('.frame-switch, .frame-pill, main.editor [role="radiogroup"], main.editor [role=radio]')
        .count(),
      0,
    );
    assert.equal(
      await dcPage.locator(".editor .sheet canvas").getAttribute("aria-label"),
      "Dua strip Dongker",
    );
    assert.deepEqual(await sampleTopPixel(), dongkerPx);

    const dongkerEdited = await dcPage
      .locator(".sheet canvas")
      .evaluate((c) => c.toDataURL().split(",")[1]);

    await dcPage.getByRole("button", { name: "Selesai", exact: true }).click();
    // Layar akhir tetap minimal: hanya Unduh + Sesi baru (2 tombol)
    assert.equal(await dcPage.locator("button").count(), 2);
    const dcDownload = dcPage.waitForEvent("download");
    await dcPage.getByRole("button", { name: "Unduh", exact: true }).click();
    const dcFiles = unzipSync(await readFile(await (await dcDownload).path()));
    assert.deepEqual(Object.keys(dcFiles).sort(), ["strip.png"]);
    assert.equal(
      Buffer.from(dcFiles["strip.png"]).equals(
        Buffer.from(dongkerEdited, "base64"),
      ),
      true,
    );
    assert.deepEqual(dcProblems, []);
    await dcPage.close();

    // Skenario 6: izin kamera ditolak -> pesan menyebut langkah berikut dan
    // ikon ganti kamera tetap aktif untuk mencoba sisi lain; galeri sebagian
    // rusak -> foto valid lain tetap masuk, sisanya bisa dipilih ulang.
    const deniedPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const deniedProblems = [];
    deniedPage.on("pageerror", (e) => deniedProblems.push(String(e)));
    await deniedPage.addInitScript(() => {
      let calls = 0;
      window.__facing = [];
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        calls++;
        window.__facing.push(constraints?.video?.facingMode?.ideal);
        if (calls === 1) {
          const denied = new Error("denied");
          denied.name = "NotAllowedError";
          throw denied;
        }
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
          g.fillStyle = "#88cc88";
          g.fillRect(0, 0, 640, 480);
        }, 40);
        return stream;
      };
    });
    await deniedPage.goto(url);
    await deniedPage.getByRole("button", { name: "Mulai", exact: true }).click();
    await deniedPage.waitForFunction(() =>
      document.querySelector(".message")?.textContent.includes("Izin kamera ditolak"),
    );
    assert.equal(
      await deniedPage
        .getByRole("button", { name: "Ganti kamera depan atau belakang" })
        .isEnabled(),
      true,
    );
    await deniedPage
      .getByRole("button", { name: "Ganti kamera depan atau belakang" })
      .click();
    await deniedPage.waitForSelector(".stage canvas");
    assert.deepEqual(await deniedPage.evaluate(() => window.__facing), [
      "user",
      "environment",
    ]);
    const deniedChooser = deniedPage.waitForEvent("filechooser");
    await deniedPage.locator(".thumbs button").nth(0).click();
    await (
      await deniedChooser
    ).setFiles([
      { name: "a.png", mimeType: "image/png", buffer: bytes },
      {
        name: "rusak.png",
        mimeType: "image/png",
        buffer: Buffer.from("bukan gambar"),
      },
      { name: "b.png", mimeType: "image/png", buffer: bytes },
    ]);
    await deniedPage.waitForFunction(
      () => document.querySelectorAll(".thumbs img").length === 2,
    );
    await deniedPage.waitForFunction(() =>
      document.querySelector("#notice")?.textContent.includes("Foto lain tetap masuk"),
    );
    assert.equal(await deniedPage.locator(".editor .sheet").count(), 0);
    // Foto kedua yang rusak membuat Pose 2 yang kosong; Pose 3 sudah masuk.
    const deniedChooser2 = deniedPage.waitForEvent("filechooser");
    await deniedPage.locator(".thumbs button").nth(1).click();
    await (
      await deniedChooser2
    ).setFiles([{ name: "c.png", mimeType: "image/png", buffer: bytes }]);
    await deniedPage.waitForSelector(".editor .sheet");
    assert.deepEqual(deniedProblems, []);
    await deniedPage.close();

    assert.deepEqual(problems, []);
    console.log("ZIP campuran:", mixedNames.join(", "));
    console.log("ZIP semua galeri:", galleryNames.join(", "));
    console.log("ZIP semua kamera:", cameraNames.join(", "));
    console.log("ZIP fallback iOS/WebKit:", iosNames.join(", "));
    console.log("ZIP Dongker:", Object.keys(dcFiles).join(", "));
    console.log(
      "Ulang, Take ulang, editor langsung tanpa Edit strip, frame terkunci (Alkateri, Daniel Caesar, Dongker & FSTVLST), lazy-load, kamera terputus, kamera ditolak lalu ganti sisi, galeri (termasuk sebagian rusak), zoom, ZIP (campuran/galeri/kamera/fallback), sesi baru dengan pemilih frame dan jaringan lulus",
    );
  } finally {
    await browser.close();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
