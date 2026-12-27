import { clamp, initial, scale, maskPath, type Album } from "./geometry";
import { canvas, releaseCanvas, type Pose } from "./media";
export async function frame(a: Album) {
  const mask = new Image(),
    overlay = new Image();
  mask.src = a.mask;
  overlay.src = a.overlay;
  await Promise.all([mask.decode(), overlay.decode()]);
  const maskCanvas = canvas(a.width, a.height);
  const ctx = maskCanvas.getContext("2d")!;
  ctx.drawImage(mask, 0, 0);
  const pixels = ctx.getImageData(0, 0, a.width, a.height).data;
  releaseCanvas(maskCanvas);
  const slots = [
    ...a.slots,
    ...a.slots.map((s) => ({ ...s, x: s.x + a.width / 2 })),
  ];
  // The media is shared, but each position owns its own framing.
  const views = slots.map(initial);
  function resetPose(order: number[], pose: number) {
    order.forEach((id, i) => {
      if (id === pose) views[i] = initial();
    });
  }
  const inside = (x: number, y: number) =>
    pixels[4 * (Math.floor(y) * a.width + Math.floor(x))] > 127;
  function guide(ratio: number) {
    const w = Math.round(420 * Math.min(1, ratio)),
      h = Math.round(w / ratio);
    const c = canvas(w, h),
      g = c.getContext("2d")!;
    const shade = g.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (
          !slots.every((s) => {
            const height = scale(ratio, s, 1);
            const u = (x / w - 0.5) * height * ratio,
              v = (y / h - 0.5) * height;
            return (
              Math.abs(u) < s.w / 2 &&
              Math.abs(v) < s.h / 2 &&
              inside(s.x + s.w / 2 + u, s.y + s.h / 2 + v)
            );
          })
        )
          shade.data[4 * (y * w + x) + 3] = 128;
      }
    g.putImageData(shade, 0, 0);
    return c;
  }
  function draw(
    c: HTMLCanvasElement,
    poses: Pose[],
    order: number[],
    live: boolean,
  ) {
    const g = c.getContext("2d")!;
    g.setTransform(c.width / a.width, 0, 0, c.height / a.height, 0, 0);
    slots.forEach((s, i) => {
      const { image, video } = poses[order[i]];
      const view = views[i];
      const source = live && video && video.readyState >= 2 ? video : image;
      const ratio =
        source instanceof HTMLVideoElement
          ? source.videoWidth / source.videoHeight
          : image.naturalWidth / image.naturalHeight;
      const h = scale(ratio, s, view.z),
        w = h * ratio;
      g.save();
      g.beginPath();
      g.rect(s.x, s.y, s.w, s.h);
      g.clip();
      g.drawImage(
        source,
        s.x + s.w / 2 - view.x * w,
        s.y + s.h / 2 - view.y * h,
        w,
        h,
      );
      g.restore();
    });
    g.drawImage(overlay, 0, 0);
  }
  // Clip input to white mask pixels. A row can contain multiple separate runs.
  const ns = "http://www.w3.org/2000/svg";
  const shapes = document.createElementNS(ns, "svg");
  shapes.setAttribute("aria-hidden", "true");
  shapes.style.cssText = "position:absolute;width:0;height:0";
  slots.forEach((s, i) => {
    const clip = document.createElementNS(ns, "clipPath");
    clip.id = "slot-" + i;
    clip.setAttribute("clipPathUnits", "objectBoundingBox");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("transform", "scale(" + 1 / s.w + " " + 1 / s.h + ")");
    path.setAttribute("d", maskPath(s, inside));
    clip.append(path);
    shapes.append(clip);
  });
  function controls(
    host: HTMLElement,
    poses: Pose[],
    order: number[],
    redraw: () => void,
    onSelect?: (pose: number) => void,
  ) {
    const buttons = slots.map((s, i) => {
      const button = document.createElement("button");
      button.className = "slot";
      button.dataset.pose = String(order[i]);
      Object.assign(button.style, {
        left: (s.x / a.width) * 100 + "%",
        top: (s.y / a.height) * 100 + "%",
        width: (s.w / a.width) * 100 + "%",
        height: (s.h / a.height) * 100 + "%",
      });
      button.style.clipPath = "url(#slot-" + i + ")";
      button.setAttribute(
        "aria-label",
        (i < a.slots.length ? "Strip kiri, pose " : "Strip kanan, pose ") +
          (order[i] + 1) +
          ", geser dengan panah, zoom dengan plus atau minus",
      );
      const p = poses[order[i]];
      const pointers = new Map<number, PointerEvent>();
      function move(dx: number, dy: number, zoom: number) {
        const view = views[i];
        const ratio = p.image.naturalWidth / p.image.naturalHeight;
        const h = (scale(ratio, s, view.z) * host.clientWidth) / a.width;
        views[i] = clamp(
          {
            x: view.x - dx / (h * ratio),
            y: view.y - dy / h,
            z: view.z * zoom,
          },
          ratio,
          [s],
        );
        if (p.video?.videoHeight && p.video.videoWidth)
          clamp(views[i], p.video.videoWidth / p.video.videoHeight, [s]);
        redraw();
      }
      function measure() {
        const [a, b = a] = pointers.values();
        return {
          x: (a.clientX + b.clientX) / 2,
          y: (a.clientY + b.clientY) / 2,
          d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        };
      }
      button.onfocus = () => onSelect?.(order[i]);
      button.onpointerdown = (e) => {
        onSelect?.(order[i]);
        if (pointers.size >= 2) return;
        try {
          button.setPointerCapture(e.pointerId);
        } catch {
          return;
        }
        pointers.set(e.pointerId, e);
      };
      button.onpointermove = (e) => {
        if (!pointers.has(e.pointerId)) return;
        const old = measure();
        pointers.set(e.pointerId, e);
        const next = measure();
        move(next.x - old.x, next.y - old.y, old.d ? next.d / old.d : 1);
      };
      button.onpointerup =
        button.onpointercancel =
        button.onlostpointercapture =
          (e) => {
            pointers.delete(e.pointerId);
          };
      button.onwheel = (e) => {
        e.preventDefault();
        move(0, 0, Math.exp(-e.deltaY * 0.002));
      };
      button.onkeydown = (e) => {
        const keys: Record<string, [number, number, number]> = {
          ArrowUp: [0, -8, 1],
          ArrowDown: [0, 8, 1],
          ArrowLeft: [-8, 0, 1],
          ArrowRight: [8, 0, 1],
          "+": [0, 0, 1.1],
          "=": [0, 0, 1.1],
          "-": [0, 0, 1 / 1.1],
        };
        if (Object.hasOwn(keys, e.key)) {
          e.preventDefault();
          move(...keys[e.key]);
        }
      };
      return button;
    });
    host.querySelectorAll("button").forEach((b) => b.remove());
    if (shapes.parentElement !== host) host.append(shapes);
    host.append(...buttons);
  }
  return { guide, draw, controls, resetPose };
}
