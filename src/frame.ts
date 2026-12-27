import { clamp, scale, type Album } from "./geometry";
import { canvas, type Pose } from "./media";
export async function frame(a: Album) {
  const mask = new Image(),
    overlay = new Image();
  mask.src = a.mask;
  overlay.src = a.overlay;
  await Promise.all([mask.decode(), overlay.decode()]);
  const ctx = canvas(a.width, a.height).getContext("2d")!;
  ctx.drawImage(mask, 0, 0);
  const pixels = ctx.getImageData(0, 0, a.width, a.height).data;
  const slots = [
    ...a.slots,
    ...a.slots.map((s) => ({ ...s, x: s.x + a.width / 2 })),
  ];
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
      const { image, view, video } = poses[order[i]];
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
  // Only opaque areas of the mask intercept touch scrolling.
  function controls(
    host: HTMLElement,
    poses: Pose[],
    order: number[],
    redraw: () => void,
  ) {
    const buttons = slots.map((s, i) => {
      const button = document.createElement("button");
      button.className = "slot";
      Object.assign(button.style, {
        left: (s.x / a.width) * 100 + "%",
        top: (s.y / a.height) * 100 + "%",
        width: (s.w / a.width) * 100 + "%",
        height: (s.h / a.height) * 100 + "%",
      });
      const points: string[] = [];
      for (let y = 0; y < s.h; y++) {
        let l = 0,
          r = s.w - 1;
        while (l < s.w && !inside(s.x + l, s.y + y)) l++;
        while (r > l && !inside(s.x + r, s.y + y)) r--;
        points.splice(
          points.length / 2,
          0,
          (l / s.w) * 100 + "% " + (y / s.h) * 100 + "%",
          ((r + 1) / s.w) * 100 + "% " + (y / s.h) * 100 + "%",
        );
      }
      button.style.clipPath = "polygon(" + points.join(",") + ")";
      button.setAttribute(
        "aria-label",
        "Pose " +
          (order[i] + 1) +
          ", geser dengan panah, zoom dengan plus atau minus",
      );
      const p = poses[order[i]];
      const pointers = new Map<number, PointerEvent>();
      function move(dx: number, dy: number, zoom: number) {
        const ratio = p.image.naturalWidth / p.image.naturalHeight;
        const h = (scale(ratio, s, p.view.z) * host.clientWidth) / a.width;
        p.view = clamp(
          {
            x: p.view.x - dx / (h * ratio),
            y: p.view.y - dy / h,
            z: p.view.z * zoom,
          },
          ratio,
          slots,
        );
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
      button.onpointerdown = (e) => {
        button.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, e);
      };
      button.onpointermove = (e) => {
        if (!pointers.has(e.pointerId)) return;
        const old = measure();
        pointers.set(e.pointerId, e);
        const next = measure();
        move(next.x - old.x, next.y - old.y, old.d ? next.d / old.d : 1);
      };
      button.onlostpointercapture = (e) => {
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
    host.append(...buttons);
  }
  return { guide, draw, controls };
}
