import { initial, type View } from "./geometry";
export type Pose = {
  image: HTMLImageElement;
  photo: Blob;
  view: View;
  clip?: Blob;
  video?: HTMLVideoElement;
};
export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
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
export async function photo(file: Blob): Promise<Pose> {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    return { image, photo: file, view: initial() };
  } catch (e) {
    URL.revokeObjectURL(image.src);
    throw e;
  }
}
export function release(p?: Pose) {
  if (!p) return;
  URL.revokeObjectURL(p.image.src);
  if (p.video) {
    p.video.pause();
    URL.revokeObjectURL(p.video.src);
    p.video.removeAttribute("src");
    p.video.load();
  }
}
export function formats() {
  return typeof MediaRecorder === "undefined"
    ? []
    : [
        "video/mp4;codecs=avc1.42E028",
        "video/mp4",
        "video/webm;codecs=vp8",
        "video/webm",
      ].filter(
        (t) =>
          MediaRecorder.isTypeSupported(t) &&
          document.createElement("video").canPlayType(t),
      );
}
export function record(stream: MediaStream) {
  for (const mimeType of formats()) {
    try {
      const rec = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 9000000,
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
      return () => {
        if (rec.state === "inactive") return Promise.resolve(undefined);
        rec.stop();
        return Promise.race([result, wait(4000).then(() => undefined)]);
      };
    } catch {
      continue;
    }
  }
}
export async function attach(p: Pose, clip: Blob) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const ready = new Promise<boolean>((resolve) => {
    video.onloadeddata = () => resolve(true);
    video.onerror = () => resolve(false);
  });
  video.src = URL.createObjectURL(clip);
  if (await Promise.race([ready, wait(3000)])) {
    p.clip = clip;
    p.video = video;
  } else URL.revokeObjectURL(video.src);
}
export function download(data: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function originals(poses: Pose[]) {
  const files: Record<string, Blob> = {};
  poses.forEach(({ photo, clip }, i) => {
    const ext = photo.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "img";
    files["pose-" + (i + 1) + "." + ext] = photo;
    if (clip) files["live-" + (i + 1) + "." + clip.type.split("/")[1]] = clip;
  });
  return files;
}
export async function archive(files: Record<string, Blob>) {
  const { zipSync } = await import("fflate");
  const data: Record<string, Uint8Array> = {};
  for (const [name, file] of Object.entries(files))
    data[name] = new Uint8Array(await file.arrayBuffer());
  return new Blob([zipSync(data, { level: 0 })], { type: "application/zip" });
}
