import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { maskPath, stripSlots } from "../src/geometry.ts";

const ALBUMS_DIR = new URL("../src/albums/", import.meta.url);
function imageMagick() {
  for (const command of ["magick", "convert"])
    try {
      execFileSync(command, ["-version"], { stdio: "ignore" });
      return command;
    } catch {}
}
const magick = imageMagick();

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function decodePng(buf) {
  assert.deepEqual(
    buf.subarray(0, 8),
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    "Header PNG tidak valid",
  );
  let width = 0,
    height = 0,
    bitDepth = 0,
    colorType = 0;
  let plte = null,
    trns = null;
  const idat = [];
  for (let off = 8; off < buf.length;) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "PLTE") {
      plte = data;
    } else if (type === "tRNS") {
      trns = data;
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
  }
  const raw = inflateSync(Buffer.concat(idat));
  const channels =
    colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : 4;
  const stride = Math.ceil((width * channels * bitDepth) / 8);
  const bpp = Math.max(1, Math.ceil((channels * bitDepth) / 8));
  const recon = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[pos++];
      const a = x >= bpp ? recon[row + x - bpp] : 0;
      const b = y > 0 ? recon[row - stride + x] : 0;
      const c = y > 0 && x >= bpp ? recon[row - stride + x - bpp] : 0;
      let out = val;
      if (filter === 1) out = (val + a) & 255;
      else if (filter === 2) out = (val + b) & 255;
      else if (filter === 3) out = (val + ((a + b) >> 1)) & 255;
      else if (filter === 4) out = (val + paeth(a, b, c)) & 255;
      recon[row + x] = out;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      if (colorType === 0 && bitDepth === 1) {
        const bit = (recon[row + (x >> 3)] >> (7 - (x & 7))) & 1;
        const v = bit ? 255 : 0;
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = v;
        rgba[dst + 3] = 255;
      } else if (colorType === 0 && bitDepth === 8) {
        const v = recon[row + x];
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = v;
        rgba[dst + 3] = 255;
      } else if (colorType === 2 && bitDepth === 8) {
        const s = row + x * 3;
        rgba[dst] = recon[s];
        rgba[dst + 1] = recon[s + 1];
        rgba[dst + 2] = recon[s + 2];
        rgba[dst + 3] = 255;
      } else if (colorType === 3 && bitDepth === 8) {
        const idx = recon[row + x];
        rgba[dst] = plte[idx * 3];
        rgba[dst + 1] = plte[idx * 3 + 1];
        rgba[dst + 2] = plte[idx * 3 + 2];
        rgba[dst + 3] = trns && idx < trns.length ? trns[idx] : 255;
      } else if (colorType === 6 && bitDepth === 8) {
        const s = row + x * 4;
        rgba[dst] = recon[s];
        rgba[dst + 1] = recon[s + 1];
        rgba[dst + 2] = recon[s + 2];
        rgba[dst + 3] = recon[s + 3];
      } else {
        throw Error(
          `Format PNG belum didukung: ct=${colorType} bd=${bitDepth}`,
        );
      }
    }
  }
  return { width, height, rgba };
}

function parseSlotsList(src, field) {
  const block = src.match(new RegExp(`${field}:\\s*\\[([\\s\\S]*?)\\]`))?.[1];
  if (!block) return undefined;
  return [
    ...block.matchAll(
      /\{\s*x:\s*(\d+),\s*y:\s*(\d+),\s*w:\s*(\d+),\s*h:\s*(\d+)\s*\}/g,
    ),
  ].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    w: Number(m[3]),
    h: Number(m[4]),
  }));
}

function webpSize(buf) {
  assert.equal(buf.toString("ascii", 0, 4), "RIFF", "Header RIFF tidak valid");
  assert.equal(buf.toString("ascii", 8, 12), "WEBP", "Header WEBP tidak valid");
  const kind = buf.toString("ascii", 12, 16);
  if (kind === "VP8X")
    return {
      width: 1 + buf.readUIntLE(24, 3),
      height: 1 + buf.readUIntLE(27, 3),
    };
  if (kind === "VP8 ")
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  if (kind === "VP8L") {
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  throw Error(`Format WebP belum didukung: ${kind}`);
}

async function parseAlbumConfig(dir) {
  const src = await readFile(join(dir, "index.ts"), "utf8");
  const name = src.match(/name:\s*"([^"]+)"/)?.[1];
  const accent = src.match(/accent:\s*"(#[0-9a-fA-F]{6})"/)?.[1];
  const width = Number(src.match(/width:\s*(\d+)/)?.[1]);
  const height = Number(src.match(/height:\s*(\d+)/)?.[1]);
  const slots = parseSlotsList(src, "slots") ?? [];
  const rightSlots = parseSlotsList(src, "rightSlots");
  return { name, accent, width, height, slots, rightSlots };
}

test("katalog album berisi Alkateri, Daniel Caesar, Dongker, dan FSTVLST dengan geometri serta aset valid", async () => {
  const entries = (await readdir(ALBUMS_DIR, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  assert.ok(entries.includes("alkateri"), "Album alkateri harus ada");
  assert.ok(entries.includes("daniel-caesar"), "Album daniel-caesar harus ada");
  assert.ok(entries.includes("dongker"), "Album dongker harus ada");

  assert.ok(entries.includes("fstvlst"), "Album FSTVLST harus ada");

  const names = new Set();
  for (const slug of entries) {
    const dir = join(ALBUMS_DIR.pathname, slug);
    const cfg = await parseAlbumConfig(dir);
    assert.ok(cfg.name, `${slug}: nama album wajib ada`);
    assert.ok(!names.has(cfg.name), `Nama album duplikat: ${cfg.name}`);
    names.add(cfg.name);
    assert.match(cfg.accent ?? "", /^#[0-9a-fA-F]{6}$/);
    assert.equal(cfg.width % 2, 0, `${slug}: lebar harus genap`);
    assert.ok(cfg.slots.length >= 2, `${slug}: minimal dua slot`);

    const half = cfg.width / 2;
    const allSlots = stripSlots(cfg);
    const rightSlots = allSlots.slice(cfg.slots.length);
    for (const [label, list, minX, maxX] of [
      ["kiri", cfg.slots, 0, half],
      ["kanan", rightSlots, half, cfg.width],
    ]) {
      for (const [i, s] of list.entries()) {
        assert.ok(
          s.x >= minX && s.w > 0 && s.x + s.w <= maxX,
          `${slug} slot ${label} ${i} keluar strip ${label}`,
        );
        assert.ok(
          s.y >= 0 && s.h > 0 && s.y + s.h <= cfg.height,
          `${slug} slot ${label} ${i} keluar tinggi kanvas`,
        );
        for (let j = i + 1; j < list.length; j++) {
          const o = list[j];
          const ovX = Math.max(
            0,
            Math.min(s.x + s.w, o.x + o.w) - Math.max(s.x, o.x),
          );
          const ovY = Math.max(
            0,
            Math.min(s.y + s.h, o.y + o.h) - Math.max(s.y, o.y),
          );
          assert.equal(
            ovX * ovY,
            0,
            `${slug}: slot ${label} ${i} dan ${j} tumpang tindih`,
          );
        }
      }
    }

    const [maskPng, overlayUrl, previewUrl] = await Promise.all([
      readFile(join(dir, "mask.png")).then(decodePng),
      readFile(join(dir, "overlay.webp")),
      readFile(join(dir, "preview.webp")),
    ]);
    for (const [label, size] of [
      ["mask.png", maskPng],
      ["overlay.webp", webpSize(overlayUrl)],
      ["preview.webp", webpSize(previewUrl)],
    ]) {
      assert.equal(size.width, cfg.width, `${slug}/${label} width`);
      assert.equal(size.height, cfg.height, `${slug}/${label} height`);
    }
    assert.ok(
      overlayUrl.length < 1_300_000,
      `${slug}: overlay.webp harus lebih ringan dari PNG lama`,
    );
    assert.ok(
      previewUrl.length < 500_000,
      `${slug}: preview.webp ringan untuk beranda`,
    );

    // Semua piksel putih mask berada di dalam daftar slots strip masing-masing
    const insideMask = (x, y) => maskPng.rgba[(y * cfg.width + x) * 4] > 127;
    const inSlots = (list, x, y) =>
      list.some((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
    let leftWhite = 0,
      rightWhite = 0;
    for (let y = 0; y < cfg.height; y++) {
      for (let x = 0; x < half; x++) {
        const left = insideMask(x, y);
        const right = insideMask(x + half, y);
        if (!cfg.rightSlots) {
          assert.equal(
            left,
            right,
            `${slug}: mask tidak simetris di (${x},${y})`,
          );
        }
        if (left) {
          leftWhite++;
          assert.ok(
            inSlots(cfg.slots, x, y),
            `${slug}: piksel mask kiri di (${x},${y}) berada di luar daftar slots`,
          );
        }
        if (right) {
          rightWhite++;
          assert.ok(
            inSlots(rightSlots, x + half, y),
            `${slug}: piksel mask kanan di (${x + half},${y}) berada di luar daftar rightSlots`,
          );
        }
      }
    }
    assert.ok(leftWhite > 0 && rightWhite > 0, `${slug}: mask kosong`);

    // Untuk layout staggered (rightSlots), pastikan bentuk lokal tiap pasangan slot kiri/kanan identik
    if (cfg.rightSlots) {
      for (let i = 0; i < cfg.slots.length; i++) {
        const l = cfg.slots[i],
          r = rightSlots[i];
        assert.equal(l.w, r.w, `${slug}: lebar slot ${i} kiri vs kanan beda`);
        assert.equal(l.h, r.h, `${slug}: tinggi slot ${i} kiri vs kanan beda`);
        assert.equal(
          maskPath(l, insideMask),
          maskPath(r, insideMask),
          `${slug}: bentuk mask slot ${i} kiri vs kanan beda`,
        );
      }
    }

    // Setiap slot menghasilkan maskPath valid dan pusat slot putih di mask
    for (const s of allSlots) {
      const d = maskPath(s, insideMask);
      assert.ok(d.length > 0, `${slug}: maskPath kosong`);
      const cx = Math.floor(s.x + s.w / 2);
      const cy = Math.floor(s.y + s.h / 2);
      assert.equal(
        insideMask(cx, cy),
        true,
        `${slug}: pusat slot tidak putih di mask`,
      );
    }
    // Overlay WebP: lubang slot transparan dan tepi luar opaque.
    if (overlayUrl.toString("ascii", 12, 16) === "VP8L")
      assert.equal(
        (overlayUrl[24] & 0x10) !== 0,
        true,
        `${slug}: overlay WebP harus menyimpan kanal alpha`,
      );
    if (magick) {
      const alpha = execFileSync(
        magick,
        [
          join(dir, "overlay.webp"),
          "-alpha",
          "extract",
          "-depth",
          "8",
          "gray:-",
        ],
        { maxBuffer: cfg.width * cfg.height * 2 },
      );
      assert.equal(alpha.length, cfg.width * cfg.height, `${slug}: alpha`);
      assert.equal(alpha[0], 255, `${slug}: sudut (0,0) overlay harus opaque`);
      for (const s of allSlots) {
        const cx = Math.floor(s.x + s.w / 2);
        const cy = Math.floor(s.y + s.h / 2);
        assert.equal(
          alpha[cy * cfg.width + cx],
          0,
          `${slug}: pusat slot harus transparan di overlay.webp`,
        );
      }
    }
    const thumbStat = await stat(join(dir, "thumb.webp"));
    assert.ok(
      thumbStat.size > 0 && thumbStat.size < 100_000,
      `${slug}: thumb.webp ringan`,
    );
  }
});
