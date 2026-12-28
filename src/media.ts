import { Zip, ZipPassThrough } from "fflate";
import { checkSize, WORKING_COPY_MAX_SIDE } from "./limits.ts";
import { inspect, imageSize, decodeFallback, workingCopy } from "./gallery.ts";
export type Pose = {
  image: HTMLImageElement;
  photo?: Blob;
  gallery: boolean;
  clip?: Blob;
  video?: HTMLVideoElement;
};
export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
export const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
export function releaseCanvas(c: HTMLCanvasElement) {
  c.width = 0;
  c.height = 0;
}
async function withTimeout<T>(promise: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  try {
    return await Promise.race([promise, expired]);
  } finally {
    clearTimeout(timer);
  }
}
export function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
export function blob(
  c: HTMLCanvasElement,
  type = "image/png",
  timeoutMs = 15000,
) {
  return new Promise<Blob>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Encode gambar timeout")),
      timeoutMs,
    );
    try {
      c.toBlob(
        (b) => {
          clearTimeout(timer);
          if (b) resolve(b);
          else reject(Error("Encode gambar gagal"));
        },
        type,
        0.98,
      );
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}
export async function encodeFallback(
  c: HTMLCanvasElement,
  types: string[],
  timeoutMs = 15000,
) {
  let last: unknown;
  for (const type of types) {
    try {
      return await blob(c, type, timeoutMs);
    } catch (error) {
      last = error;
    }
  }
  throw last ?? Error("Encode gambar gagal");
}
// Ask the decoder to downscale oriented gallery photos instead of allocating a full bitmap.
export async function shrink(source: Blob, width: number, height: number) {
  if (typeof createImageBitmap !== "function") return;
  const factor = WORKING_COPY_MAX_SIDE / Math.max(width, height);
  const options: ImageBitmapOptions = {
    resizeQuality: "high",
    imageOrientation: "from-image",
  };
  // One resize side preserves aspect even if the decoder handles orientation differently.
  if (width >= height)
    options.resizeWidth = Math.max(1, Math.round(width * factor));
  else options.resizeHeight = Math.max(1, Math.round(height * factor));
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source, options);
  } catch {
    return;
  }
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const fit =
      longest > WORKING_COPY_MAX_SIDE ? WORKING_COPY_MAX_SIDE / longest : 1;
    const w = Math.max(1, Math.round(bitmap.width * fit));
    const h = Math.max(1, Math.round(bitmap.height * fit));
    const copy = canvas(w, h);
    copy.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
    return copy;
  } finally {
    bitmap.close();
  }
}
export async function photo(
  file: Blob,
  gallery = file instanceof File,
): Promise<Pose> {
  const image = new Image();
  const original = gallery ? await inspect(file as File) : file;
  const measured = gallery ? await imageSize(original) : undefined;
  async function load(data: Blob) {
    if (image.src) URL.revokeObjectURL(image.src);
    image.src = URL.createObjectURL(data);
    await image.decode();
  }
  try {
    let copy: HTMLCanvasElement | undefined;
    if (measured) {
      checkSize(measured.width, measured.height);
      if (Math.max(measured.width, measured.height) > WORKING_COPY_MAX_SIDE)
        copy = await shrink(original, measured.width, measured.height);
    }
    if (!copy) {
      try {
        await load(original);
      } catch {
        copy = await decodeFallback(original);
      }
      if (!copy && gallery) {
        const { naturalWidth: w, naturalHeight: h } = image;
        checkSize(w, h);
        if (Math.max(w, h) > WORKING_COPY_MAX_SIDE)
          copy = workingCopy(image, w, h);
      }
    }
    if (copy) {
      try {
        await load(await blob(copy, "image/jpeg", 15000));
      } finally {
        releaseCanvas(copy);
      }
    }
    return { image, photo: gallery ? undefined : original, gallery };
  } catch (e) {
    if (image.src) URL.revokeObjectURL(image.src);
    throw e;
  }
}
export function release(p?: Pose) {
  if (!p) return;
  if (p.image.src) URL.revokeObjectURL(p.image.src);
  if (p.video) detach(p.video);
}
function detach(video: HTMLVideoElement) {
  video.pause();
  video.onloadeddata = video.oncanplay = video.onerror = null;
  URL.revokeObjectURL(video.src);
  video.removeAttribute("src");
  video.load();
  video.remove();
}
export function formats() {
  return typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported
    ? []
    : [
        "video/mp4",
        "video/mp4;codecs=avc1.42E01E",
        "video/mp4;codecs=avc1.42E02A",
        "video/webm;codecs=vp8",
        "video/webm",
      ].filter(
        (t) =>
          MediaRecorder.isTypeSupported(t) &&
          document.createElement("video").canPlayType(t),
      );
}
export function record(stream: MediaStream, types = formats(), factor = 1) {
  for (const mimeType of types) {
    try {
      const rec = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: Math.round(6_000_000 * factor * factor),
      });
      const chunks: Blob[] = [];
      let failed = false;
      const result = new Promise<Blob | undefined>((resolve) => {
        rec.ondataavailable = (e) => {
          if (e.data && e.data.size) chunks.push(e.data);
        };
        rec.onerror = () => {
          failed = true;
          resolve(undefined);
        };
        rec.onstop = () =>
          resolve(
            !failed && chunks.length
              ? new Blob(chunks, { type: mimeType.split(";")[0] })
              : undefined,
          );
      });
      try {
        rec.start(500);
      } catch {
        rec.start();
      }
      const finish = async (timeoutMs = 3500) => {
        if (failed) return undefined;
        if (rec.state === "inactive")
          return withTimeout(result, Math.min(500, timeoutMs));
        try {
          rec.stop();
        } catch {
          return undefined;
        }
        return withTimeout(result, timeoutMs);
      };
      return { finish, mimeType, mirrored: true };
    } catch {
      continue;
    }
  }
}
// CSS mirrors the preview only. Flip source pixels once here, before any crop.
export function cameraFrame(camera: HTMLVideoElement, mirror: boolean) {
  const c = canvas(even(camera.videoWidth), even(camera.videoHeight));
  const ctx = c.getContext("2d")!;
  if (mirror) ctx.setTransform(-1, 0, 0, 1, c.width, 0);
  const draw = () => ctx.drawImage(camera, 0, 0, c.width, c.height);
  draw();
  return { canvas: c, draw };
}

export function cameraRecorder(
  camera: HTMLVideoElement,
  stream: MediaStream,
  mirror: boolean,
  types: string[],
) {
  if (!mirror) return record(stream, types);
  if (!types.length) return;
  if (!HTMLCanvasElement.prototype.captureStream) {
    // ponytail: no canvas.captureStream; keep the clip by recording unmirrored stream.
    const recorder = record(stream, types);
    return recorder ? { ...recorder, mirrored: false } : undefined;
  }
  const source = cameraFrame(camera, true);
  let mirrored: MediaStream;
  try {
    mirrored = source.canvas.captureStream(30);
  } catch {
    releaseCanvas(source.canvas);
    return;
  }
  const stop = () => mirrored.getTracks().forEach((track) => track.stop());
  const recorder = record(mirrored, types);
  if (!recorder) {
    stop();
    releaseCanvas(source.canvas);
    return;
  }
  let animation = 0,
    due = 0;
  function tick(now: number) {
    if (now >= due && camera.readyState >= 2) {
      source.draw();
      due += ((Math.floor(((now - due) * 30) / 1000) + 1) * 1000) / 30;
    }
    animation = requestAnimationFrame(tick);
  }
  animation = requestAnimationFrame(tick);
  return {
    mimeType: recorder.mimeType,
    mirrored: true,
    async finish() {
      cancelAnimationFrame(animation);
      try {
        return await recorder.finish();
      } finally {
        stop();
        releaseCanvas(source.canvas);
      }
    },
  };
}

export async function attach(p: Pose, clip: Blob, timeoutMs = 3000) {
  // Keep the recorded clip in the ZIP even if its hidden preview fails to load.
  p.clip = clip;
  const video = document.createElement("video");
  video.className = "clip";
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const ready = new Promise<boolean>((resolve) => {
    const ok = () => resolve(true);
    const fail = () => resolve(false);
    video.onloadeddata = ok;
    video.oncanplay = ok;
    video.onerror = fail;
  });
  document.body.append(video);
  video.src = URL.createObjectURL(clip);
  video.load();
  if (video.readyState >= 2 || (await withTimeout(ready, timeoutMs))) {
    video.onloadeddata = video.oncanplay = video.onerror = null;
    p.video = video;
  } else detach(video);
}
const pendingUrls = new Set<string>();
export function revokeAllDownloads() {
  pendingUrls.forEach((url) => URL.revokeObjectURL(url));
  pendingUrls.clear();
}
export function download(
  data: Blob,
  name: string,
  options: { url?: string; removeDelayMs?: number } = {},
) {
  const type =
    data.type ||
    (name.endsWith(".zip") ? "application/zip" : "application/octet-stream");
  const typed = data.type === type ? data : new Blob([data], { type });
  const managed = Boolean(options.url);
  const href = options.url ?? URL.createObjectURL(typed);
  if (!managed) pendingUrls.add(href);

  const a = document.createElement("a");
  if ("download" in a) {
    a.href = href;
    a.download = name;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.append(a);
    try {
      a.click();
      setTimeout(() => a.remove(), options.removeDelayMs ?? 1000);
      return "anchor" as const;
    } catch {
      a.remove();
    }
  }

  if (
    typeof File !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    const file = new File([typed], name, { type });
    const payload = { files: [file], title: name };
    if (!navigator.canShare || navigator.canShare(payload)) {
      void navigator.share(payload).catch((error) => {
        if (error && (error as Error).name === "AbortError") return;
        globalThis.open?.(href, "_blank", "noopener");
      });
      return "share" as const;
    }
  }

  globalThis.open?.(href, "_blank", "noopener");
  return "open" as const;
}
export function extension(file: Blob) {
  const known: Record<string, string> = {
    "image/jpeg": "jpeg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
    "image/avif": "avif",
    "image/gif": "gif",
    "image/bmp": "bmp",
    "image/tiff": "tiff",
    "image/jxl": "jxl",
    "image/x-icon": "ico",
    "image/svg+xml": "svg",
    "video/mp4": "mp4",
    "video/webm": "webm",
  };
  const mime = file.type.split(";")[0].trim().toLowerCase();
  if (Object.hasOwn(known, mime)) return known[mime];
  const suffix =
    file instanceof File
      ? file.name.split(".").pop()?.toLowerCase()
      : undefined;
  return suffix && Object.values(known).includes(suffix) ? suffix : "img";
}
export function originals(poses: Pick<Pose, "photo" | "clip" | "gallery">[]) {
  const files: Record<string, Blob> = {};
  poses.forEach(({ photo, clip, gallery }, i) => {
    if (gallery) return;
    if (photo) files["pose-" + (i + 1) + "." + extension(photo)] = photo;
    if (clip) files["live-" + (i + 1) + "." + extension(clip)] = clip;
  });
  return files;
}
export async function archive(files: Record<string, Blob>) {
  const chunks: Uint8Array[] = [];
  let zipError: unknown;
  // Pass-through entries emit synchronously and avoid staging every input in RAM.
  const zip = new Zip((err, data) => {
    if (err) {
      zipError = err;
      return;
    }
    chunks.push(data);
  });
  for (const [name, file] of Object.entries(files)) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    const step = 1024 * 1024;
    for (let offset = 0; offset < file.size; offset += step) {
      entry.push(
        new Uint8Array(await file.slice(offset, offset + step).arrayBuffer()),
      );
      if (zipError) throw zipError;
    }
    entry.push(new Uint8Array(), true);
    if (zipError) throw zipError;
  }
  zip.end();
  if (zipError) throw zipError;
  return new Blob(chunks as BlobPart[], { type: "application/zip" });
}

// Wait for decoded first frames before starting the shared playback clock.
export async function rewind(videos: HTMLVideoElement[], timeoutMs = 3000) {
  await Promise.all(
    videos.map(
      (v) =>
        new Promise<void>((resolve, reject) => {
          v.pause();
          if (
            !v.ended &&
            v.currentTime < 0.01 &&
            !v.seeking &&
            v.readyState >= 2
          ) {
            resolve();
            return;
          }
          const timer = setTimeout(failed, timeoutMs);
          function done() {
            clearTimeout(timer);
            v.removeEventListener("seeked", ready);
            v.removeEventListener("loadeddata", onData);
            v.removeEventListener("canplay", onData);
            v.removeEventListener("error", failed);
          }
          function ready() {
            done();
            resolve();
          }
          function onData() {
            if (!v.ended && v.currentTime < 0.01 && !v.seeking) ready();
          }
          function failed() {
            done();
            reject(Error("Seek gagal"));
          }
          v.addEventListener("seeked", ready);
          v.addEventListener("error", failed);
          if (!v.ended && v.currentTime < 0.01 && !v.seeking) {
            v.addEventListener("loadeddata", onData);
            v.addEventListener("canplay", onData);
            if (v.readyState === 0) v.load();
          } else {
            v.currentTime = 0;
          }
        }),
    ),
  );
}

export async function playVideos(videos: HTMLVideoElement[], timeoutMs = 2500) {
  let timedOut = false;
  const playing = Promise.all(
    videos.map((v) => Promise.resolve(v.play())),
  ).then(
    () => true as const,
    (error) => {
      if (timedOut) return false as const;
      throw error;
    },
  );
  const started = await withTimeout(playing, timeoutMs);
  if (!started) {
    timedOut = true;
    videos.forEach((v) => v.pause());
    throw Error("Pemutaran video timeout");
  }
}
