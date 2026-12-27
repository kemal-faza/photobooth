import { checkSize } from "./limits.ts";
import { inspect, decodeFallback, workingCopy } from "./gallery.ts";
export type Pose = {
  image: HTMLImageElement;
  photo?: Blob;
  gallery: boolean;
  clip?: Blob;
  video?: HTMLVideoElement;
};
export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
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
export function blob(c: HTMLCanvasElement, type = "image/png") {
  return new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(Error())), type, 0.98),
  );
}
export async function photo(
  file: Blob,
  gallery = file instanceof File,
): Promise<Pose> {
  const image = new Image();
  const original = gallery ? await inspect(file as File) : file;
  async function load(data: Blob) {
    if (image.src) URL.revokeObjectURL(image.src);
    image.src = URL.createObjectURL(data);
    await image.decode();
  }
  try {
    let copy: HTMLCanvasElement | undefined;
    try {
      await load(original);
    } catch {
      copy = await decodeFallback(original);
    }
    if (!copy && gallery) {
      const { naturalWidth: w, naturalHeight: h } = image;
      checkSize(w, h);
      if (Math.max(w, h) > 3200) copy = workingCopy(image, w, h);
    }
    if (copy) await load(await blob(copy));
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
  video.onloadeddata = video.onerror = null;
  URL.revokeObjectURL(video.src);
  video.removeAttribute("src");
  video.load();
  video.remove();
}
export function formats() {
  return typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported
    ? []
    : [
        "video/mp4;codecs=avc1.42E02A",
        "video/mp4",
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
        videoBitsPerSecond: Math.round(9000000 * factor * factor),
      });
      const chunks: Blob[] = [];
      const result = new Promise<Blob | undefined>((resolve) => {
        rec.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        rec.onerror = () => resolve(undefined);
        rec.onstop = () =>
          resolve(
            chunks.length
              ? new Blob(chunks, { type: mimeType.split(";")[0] })
              : undefined,
          );
      });
      rec.start();
      const finish = async () => {
        if (rec.state === "inactive") return undefined;
        try {
          rec.stop();
        } catch {
          return undefined;
        }
        return withTimeout(result, 4000);
      };
      return { finish, mimeType };
    } catch {
      continue;
    }
  }
}
// CSS mirrors the preview only. Flip source pixels once here, before any crop.
export function cameraFrame(camera: HTMLVideoElement, mirror: boolean) {
  const c = canvas(camera.videoWidth, camera.videoHeight);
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
  if (!types.length || !HTMLCanvasElement.prototype.captureStream) return;
  const source = cameraFrame(camera, true);
  let mirrored: MediaStream;
  try {
    mirrored = source.canvas.captureStream(30);
  } catch {
    return;
  }
  const stop = () => mirrored.getTracks().forEach((track) => track.stop());
  const recorder = record(mirrored, types);
  if (!recorder) {
    stop();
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
    async finish() {
      cancelAnimationFrame(animation);
      try {
        return await recorder.finish();
      } finally {
        stop();
      }
    },
  };
}

export async function attach(p: Pose, clip: Blob) {
  const video = document.createElement("video");
  video.className = "clip";
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const ready = new Promise<boolean>((resolve) => {
    video.onloadeddata = () => resolve(true);
    video.onerror = () => resolve(false);
  });
  document.body.append(video);
  video.src = URL.createObjectURL(clip);
  video.load();
  if (await withTimeout(ready, 3000)) {
    p.clip = clip;
    p.video = video;
  } else detach(video);
}
export function download(data: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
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
  const { Zip, ZipPassThrough } = await import("fflate");
  const chunks: Blob[] = [];
  // Pass-through entries emit synchronously and avoid staging every input in RAM.
  const zip = new Zip((err, data) => {
    if (err) throw err;
    chunks.push(new Blob([data]));
  });
  for (const [name, file] of Object.entries(files)) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    const step = 1024 * 1024;
    for (let offset = 0; offset < file.size; offset += step) {
      entry.push(
        new Uint8Array(await file.slice(offset, offset + step).arrayBuffer()),
      );
    }
    entry.push(new Uint8Array(), true);
  }
  zip.end();
  return new Blob(chunks, { type: "application/zip" });
}

// Wait for decoded first frames before starting the shared playback clock.
export async function rewind(videos: HTMLVideoElement[]) {
  await Promise.all(
    videos.map(
      (v) =>
        new Promise<void>((resolve, reject) => {
          v.pause();
          if (v.currentTime === 0 && !v.seeking && v.readyState >= 2) {
            resolve();
            return;
          }
          const timer = setTimeout(failed, 3000);
          function done() {
            clearTimeout(timer);
            v.removeEventListener("seeked", ready);
            v.removeEventListener("error", failed);
          }
          function ready() {
            done();
            resolve();
          }
          function failed() {
            done();
            reject(Error("Seek gagal"));
          }
          v.addEventListener("seeked", ready);
          v.addEventListener("error", failed);
          v.currentTime = 0;
        }),
    ),
  );
}
