import { flashControl } from "./flash";
import { GalleryError } from "./limits";
import "./style.css";
import { sessionOrder, type Album } from "./geometry";
import { frame } from "./frame";
import {
  photo,
  cameraRecorder,
  cameraFrame,
  release,
  releaseCanvas,
  even,
  attach,
  wait,
  formats,
  blob,
  record,
  canvas,
  originals,
  extension,
  rewind,
  playVideos,
  archive,
  download,
  revokeAllDownloads,
  type Pose,
} from "./media";

const albums = Object.entries(
  import.meta.glob<Album>("./albums/*/index.ts", {
    eager: true,
    import: "default",
  }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, entry]) => entry);
const root = document.querySelector("main")!;
const notice = document.querySelector<HTMLElement>("#notice")!;
const paths = {
  bolt: "M14 2 4 14h7l-1 8 10-13h-7z",
  camera: "M3 7h4l2-3h6l2 3h4v13H3Z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  flip: "M3 11a9 9 0 0 1 16-5l2 3m0-6v6h-6M21 13A9 9 0 0 1 5 18l-2-3m0 6v-6h6",
  plus: "M4 12h16M12 4v16",
  arrow: "M3 12h18m-7-7 7 7-7 7",
  reset: "M3 11a9 9 0 1 1 2 7M3 4v7h7",
  edit: "M4 16L16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4",
  save: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
};
function icon(key: keyof typeof paths) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    paths[key] +
    '"/></svg>'
  );
}
function button(label: string, action: () => void, style = "", title?: string) {
  const b = document.createElement("button");
  b.innerHTML = label;
  b.className = style;
  b.onclick = action;
  if (title) {
    b.setAttribute("aria-label", title);
  }
  return b;
}
function el(tag: string, cls = "", text = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
let timeout = 0;
function tell(text: string) {
  notice.textContent = text;
  clearTimeout(timeout);
  timeout = window.setTimeout(() => (notice.textContent = ""), 3400);
}
let album = albums[0],
  layout: Awaited<ReturnType<typeof frame>>;
let orderFor: ReturnType<typeof sessionOrder>;
let poses: (Pose | undefined)[] = [],
  order: number[] = [];
let cleanup = () => {};
function applyAccent(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const dark = 0.299 * r + 0.587 * g + 0.114 * b < 140;
  const s = document.documentElement.style;
  s.setProperty("--accent", hex);
  s.setProperty("--accent-ink", dark ? "#ffffff" : "#102e31");
  s.setProperty("--accent-on-dark", dark ? "#ff7a7f" : hex);
}
function page(name: string) {
  cleanup();
  cleanup = () => {};
  root.className = name;
  root.replaceChildren();
  window.scrollTo(0, 0);
}
function home() {
  page("home");
  const title = el("h1", "", "Photobooth");
  title.prepend(
    Object.assign(el("span", "mark"), { innerHTML: icon("camera") }),
  );
  const art = new Image();
  art.className = "preview";
  art.alt = "Preview dua strip";
  const label = el("h2"),
    copy = el("p");
  const cards: HTMLButtonElement[] = [];
  function choose(a: Album) {
    album = a;
    applyAccent(a.accent);
    art.src = a.preview;
    art.alt = "Preview dua strip " + a.name;
    label.textContent = a.name;
    copy.textContent =
      "Ambil " + a.slots.length + " pose dari kamera atau galeri";
    cards.forEach((card, i) => {
      const active = albums[i] === a;
      card.classList.toggle("selected", active);
      card.setAttribute("aria-checked", String(active));
    });
  }
  root.append(title, art);
  if (albums.length > 1) {
    const picker = el("div", "frames");
    picker.setAttribute("role", "radiogroup");
    picker.setAttribute("aria-label", "Pilih frame");
    albums.forEach((a, i) => {
      const card = button("", () => choose(a), "frame-card");
      card.type = "button";
      card.setAttribute("role", "radio");
      const thumb = new Image();
      thumb.src = a.thumb ?? a.preview;
      thumb.alt = "";
      thumb.loading = a === album ? "eager" : "lazy";
      thumb.decoding = "async";
      card.append(thumb, el("span", "frame-name", a.name));
      card.onkeydown = (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const next =
          (i + (e.key === "ArrowRight" ? 1 : albums.length - 1)) %
          albums.length;
        choose(albums[next]);
        cards[next].focus();
      };
      cards.push(card);
      picker.append(card);
    });
    root.append(picker);
  } else {
    root.append(label);
  }
  choose(album);
  const start = button(
    "Mulai " + icon("arrow"),
    async () => {
      start.disabled = true;
      cards.forEach((c) => (c.disabled = true));
      try {
        layout = await frame(album);
        reset();
      } catch {
        tell("Frame gagal dimuat. Coba lagi.");
        start.disabled = false;
        cards.forEach((c) => (c.disabled = false));
      }
    },
    "primary",
  );
  root.append(copy, start);
}
function clear() {
  poses.forEach(release);
  poses = Array(album.slots.length).fill(undefined);
  orderFor = sessionOrder(poses.length);
  order = orderFor(album);
}
function reset() {
  clear();
  prepare();
}
function prepare(replace?: number) {
  page("prepare");
  let closed = false,
    busy = false,
    front = true,
    mirror = true,
    request = 0,
    stream: MediaStream | undefined;
  let retry = replace;
  const nextTimers: number[] = [];
  const rejected = new Set<string>();
  const candidates = () =>
    mirror && !HTMLCanvasElement.prototype.captureStream
      ? []
      : formats().filter((type) => !rejected.has(type));
  const cam = document.createElement("video");
  cam.muted = true;
  cam.playsInline = true;
  cam.autoplay = true;
  const stage = el("div", "stage"),
    message = el("div", "message", "Membuka kamera…"),
    counter = el("div", "counter");
  counter.setAttribute("aria-live", "polite");
  const controls = el("section"),
    thumbs = el("div", "thumbs"),
    heading = el("h1"),
    help = el("p"),
    actions = el("div", "actions");
  const flip = button(
    icon("flip"),
    () => {
      cancelNext();
      front = !front;
      openCamera();
    },
    "flip",
    "Ganti kamera depan atau belakang",
  );
  const lamp = button(icon("bolt"), () => {}, "lamp");
  const flash = flashControl(lamp, stage, tell);
  const shutter = button("", () => run(), "primary");
  const back = button(
    replace === undefined ? "Kembali" : "Batal",
    () => {
      cancelNext();
      if (retry !== undefined && replace === undefined) {
        retry = undefined;
        refresh();
        return;
      }
      refresh();
      if (replace !== undefined) result("editor", replace);
      else if (
        !poses.some(Boolean) ||
        confirm("Hapus semua pose dan kembali?")
      ) {
        clear();
        home();
      }
    },
    "link",
  );
  stage.append(cam, message, counter, lamp, flip);
  controls.append(heading, thumbs, help, actions, back);
  root.append(stage, controls);
  function cancelNext() {
    nextTimers.forEach((id) => window.clearTimeout(id));
    nextTimers.length = 0;
    counter.replaceChildren();
    counter.classList.remove("change");
  }
  function countdown(n: number, change = false) {
    counter.classList.toggle("change", change);
    counter.replaceChildren(el("span", "digit", String(n)));
    if (change) counter.prepend(el("span", "", "Ganti pose"));
  }
  function stop() {
    flash.connect();
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
    cam.srcObject = null;
  }
  cleanup = () => {
    closed = true;
    flash.dispose();
    cancelNext();
    stop();
  };
  function refresh() {
    back.textContent = retry === undefined ? "Kembali" : "Batal";
    heading.textContent =
      retry === undefined ? "Siapkan pose" : "Take ulang Pose " + (retry + 1);
    thumbs.replaceChildren(
      ...poses.map((p, i) => {
        const b = button(
          p ? "" : icon("plus"),
          () => pick(i),
          i === retry ? "selected" : "",
          "Pilih foto dari galeri untuk Pose " + (i + 1),
        );
        if (p) {
          const img = new Image();
          img.src = p.image.src;
          img.alt = "";
          b.append(img);
        }
        b.append(el("span", "", String(i + 1)));
        b.disabled = busy || (replace !== undefined && i !== replace);
        return b;
      }),
    );
    help.textContent = busy
      ? "Tetap di area terang"
      : replace !== undefined
        ? "Ketuk Pose " + (replace + 1) + " untuk ganti dari galeri"
        : "Ketuk kotak untuk pilih dari galeri";
    shutter.innerHTML = stream
      ? icon("camera") + " Siap"
      : icon("flip") + " Coba kamera";
    shutter.onclick = () => (stream ? run() : openCamera());
    actions.replaceChildren(shutter);
    shutter.disabled = busy;
    flash.setBusy(busy);
    flip.disabled = busy || !stream;
    back.disabled = busy;
  }
  async function openCamera() {
    const id = ++request;
    stop();
    stage.querySelector("canvas")?.remove();
    refresh();
    message.textContent = "Membuka kamera…";
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: front ? "user" : "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      if (closed || id !== request) {
        next.getTracks().forEach((t) => t.stop());
        return;
      }
      const facing = next.getVideoTracks()[0].getSettings().facingMode;
      mirror = facing ? facing === "user" : front;
      flash.connect(next.getVideoTracks()[0], mirror);
      cam.classList.toggle("mirror", mirror);
      stream = next;
      cam.srcObject = next;
      await cam.play();
      if (closed || id !== request) return;
      function guide() {
        if (!cam.videoWidth) return;
        stage.querySelector("canvas")?.remove();
        const ratio = cam.videoWidth / cam.videoHeight;
        stage.append(layout.guide(ratio));
      }
      cam.onresize = guide;
      guide();
      message.textContent = "";
      next.getVideoTracks()[0].onended = () => {
        if (stream === next) {
          cancelNext();
          stop();
          stage.querySelector("canvas")?.remove();
          message.textContent = "Kamera terputus";
          if (!busy) refresh();
        }
      };
      refresh();
    } catch {
      if (closed || id !== request) return;
      stop();
      message.textContent = "Kamera tidak bisa dibuka. Pilih foto dari galeri.";
      refresh();
    }
  }
  function set(i: number, p: Pose) {
    release(poses[i]);
    poses[i] = p;
    layout.resetPose(order, i);
  }
  function pick(i: number) {
    cancelNext();
    refresh();
    controls.querySelector("input")?.remove();
    const input = document.createElement("input");
    input.hidden = true;
    controls.append(input);
    input.oncancel = () => input.remove();
    input.type = "file";
    input.accept = "image/*,.heic,.heif,.hif,.tiff,.tif,.avif,.webp,.jxl";
    input.multiple = replace === undefined;
    input.onchange = async () => {
      const selected = Array.from(input.files ?? []);
      input.remove();
      if (closed || busy || !selected.length) return;
      busy = true;
      refresh();
      help.textContent = "Membuka foto…";
      const indices = [
        i,
        ...poses.flatMap((p, j) => (!p && j !== i ? [j] : [])),
      ];
      for (const [k, file] of selected.slice(0, indices.length).entries()) {
        try {
          const p = await photo(file);
          if (closed) {
            release(p);
            return;
          }
          set(indices[k], p);
          if (indices[k] === retry) retry = undefined;
        } catch (error) {
          busy = false;
          if (!closed) {
            refresh();
            tell(
              error instanceof GalleryError
                ? error.message
                : "Foto rusak atau formatnya belum didukung. Coba pakai JPG atau PNG.",
            );
          }
          return;
        }
      }
      busy = false;
      if (poses.every(Boolean) && !closed)
        result(replace === undefined ? "result" : "editor", replace ?? 0);
      else refresh();
    };
    input.click();
  }
  async function capture() {
    let recorder: ReturnType<typeof record>;
    try {
      const start = performance.now();
      for (let n = 5; n >= 1; n--) {
        countdown(n);
        const deadline = start + (6 - n) * 1000;
        if (n === 2) {
          void flash.on();
          await wait(deadline - 500 - performance.now());
          if (stream)
            recorder = cameraRecorder(cam, stream, mirror, candidates());
        }
        await wait(deadline - performance.now());
        if (!stream || closed || cam.readyState < 2) throw Error();
      }
      const c = cameraFrame(cam, mirror).canvas;
      counter.textContent = "";
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        stage.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 250 });
      const image = blob(c, "image/jpeg")
        .then(photo)
        .catch(() => undefined)
        .finally(() => releaseCanvas(c));
      if (recorder) heading.textContent = "Tahan pose";
      if (recorder) await wait(1500);
      flash.off();
      const attempt = recorder;
      const clip = attempt?.finish();
      recorder = undefined;
      const p = await image;
      if (!p) throw Error();
      const data = await clip;
      if (data) await attach(p, data);
      if (!p.video && attempt) rejected.add(attempt.mimeType);
      if (!p.video) tell("Pose tersimpan tanpa klip video");
      return p;
    } finally {
      flash.off();
      void recorder?.finish();
      counter.textContent = "";
    }
  }
  async function run() {
    if (busy || !stream) return;
    busy = true;
    refresh();
    try {
      const i = retry ?? poses.indexOf(undefined);
      heading.textContent = "Pose " + (i + 1) + " / " + poses.length;
      const p = await capture();
      if (closed) {
        release(p);
        return;
      }
      set(i, p);
      retry = undefined;
      if (poses.every(Boolean)) {
        result(replace === undefined ? "result" : "editor", replace ?? 0);
        return;
      }
      busy = false;
      refresh();
      if (!stream) return;
      heading.textContent = "Pose " + (i + 1) + " tersimpan";
      help.textContent = "";
      actions.replaceChildren(
        button(
          icon("reset"),
          () => {
            cancelNext();
            retry = i;
            refresh();
            help.textContent = "Foto lama tetap tersimpan";
          },
          "reset",
          "Ulang pose " + (i + 1),
        ),
      );
      countdown(3, true);
      nextTimers.push(
        window.setTimeout(() => countdown(2, true), 1000),
        window.setTimeout(() => countdown(1, true), 2000),
        window.setTimeout(() => {
          cancelNext();
          if (!closed) void run();
        }, 3000),
      );
    } catch {
      if (!closed) {
        busy = false;
        refresh();
        tell("Gagal ambil foto. Coba lagi atau pilih dari galeri.");
      }
    }
  }
  openCamera();
}
function result(mode: "result" | "editor" | "final", activePose = 0) {
  page(mode);
  const all = poses as Pose[];
  const host = el("div", "sheet"),
    screen = canvas(album.width, album.height);
  host.style.setProperty("--ratio", String(album.width / album.height));
  screen.setAttribute("aria-label", "Dua strip " + album.name);
  host.append(screen);
  const panel = el("section");
  const space = el("div", "space");
  space.append(host);
  root.append(space, panel);
  const redraw = () => layout.draw(screen, all, order, false);
  redraw();
  if (mode === "result") {
    panel.append(
      button(icon("edit") + " Edit strip", () => result("editor"), "primary"),
    );
    return;
  }
  if (mode === "editor") {
    let selected = Math.min(Math.max(activePose, 0), all.length - 1);
    let closed = false;
    let switchRequest = 0;
    let switching = false;
    const thumbButtons: HTMLButtonElement[] = [];
    const switchButtons: HTMLButtonElement[] = [];
    const retake = button("", () => prepare(selected), "retake");
    const done = button(
      "Selesai " + icon("arrow"),
      () => result("final"),
      "primary",
    );
    cleanup = () => {
      closed = true;
    };
    function setBusy(state: boolean) {
      switching = state;
      retake.disabled = state;
      done.disabled = state;
      thumbButtons.forEach((b) => (b.disabled = state));
      switchButtons.forEach((b) => (b.disabled = state));
    }
    function select(pose: number) {
      selected = pose;
      thumbButtons.forEach((b, idx) => {
        const active = idx === selected;
        b.classList.toggle("selected", active);
        b.setAttribute("aria-pressed", String(active));
      });
      host.querySelectorAll<HTMLButtonElement>(".slot").forEach((slot) => {
        slot.classList.toggle("active", Number(slot.dataset.pose) === selected);
      });
      retake.innerHTML = icon("reset") + " Take ulang Pose " + (selected + 1);
    }
    const compatible = albums.filter((a) => a.slots.length === all.length);
    function syncSwitch() {
      switchButtons.forEach((b, idx) => {
        const active = compatible[idx] === album;
        b.classList.toggle("selected", active);
        b.setAttribute("aria-checked", String(active));
      });
    }
    async function switchAlbum(next: Album) {
      if (switching || next === album) return;
      const req = ++switchRequest;
      setBusy(true);
      try {
        const nextLayout = await frame(next);
        if (closed || req !== switchRequest) return;
        album = next;
        order = orderFor(album);
        layout = nextLayout;
        applyAccent(album.accent);
        host.style.setProperty("--ratio", String(album.width / album.height));
        if (screen.width !== album.width || screen.height !== album.height) {
          screen.width = album.width;
          screen.height = album.height;
        }
        screen.setAttribute("aria-label", "Dua strip " + album.name);
        layout.controls(host, all, order, redraw, select);
        select(selected);
        redraw();
        syncSwitch();
      } catch {
        if (!closed && req === switchRequest)
          tell("Frame gagal dimuat. Coba lagi.");
      } finally {
        if (!closed && req === switchRequest) setBusy(false);
      }
    }
    layout.controls(host, all, order, redraw, select);
    const retry = el("div", "thumbs");
    all.forEach((p, i) => {
      const b = button("", () => select(i), "", "Pilih Pose " + (i + 1));
      const img = new Image();
      img.src = p.image.src;
      img.alt = "";
      b.append(img, el("span", "", "Pose " + (i + 1)));
      thumbButtons.push(b);
      retry.append(b);
    });
    const actions = el("div", "actions editor-actions");
    actions.append(retake, done);
    const items: HTMLElement[] = [
      el(
        "p",
        "",
        "Geser atau cubit untuk atur foto. Take ulang mengganti pose ini di kedua strip.",
      ),
      retry,
    ];
    if (compatible.length > 1) {
      const switcher = el("div", "frame-switch");
      switcher.setAttribute("role", "radiogroup");
      switcher.setAttribute("aria-label", "Ganti frame");
      compatible.forEach((a) => {
        const pill = button("", () => void switchAlbum(a), "frame-pill");
        pill.type = "button";
        pill.setAttribute("role", "radio");
        const dot = el("span", "swatch");
        dot.style.background = a.accent;
        pill.append(dot, el("span", "", a.name));
        switchButtons.push(pill);
        switcher.append(pill);
      });
      syncSwitch();
      items.push(switcher);
    }
    items.push(actions);
    panel.append(...items);
    select(selected);
    return;
  }
  const videos = all.flatMap((p) => (p.video ? [p.video] : []));
  let animation = 0,
    epoch = 0,
    closed = false,
    zipUrl: string | undefined;
  const zip = button(icon("save") + " Unduh", () => prepareZip(), "primary");
  const again = button(
    icon("reset"),
    () => {
      if (confirm("Hapus semua foto dan klip sesi ini?")) reset();
    },
    "reset",
    "Sesi baru",
  );
  panel.append(zip, again);
  function clearZipUrl() {
    if (!zipUrl) return;
    URL.revokeObjectURL(zipUrl);
    zipUrl = undefined;
  }
  function pause() {
    epoch++;
    cancelAnimationFrame(animation);
    videos.forEach((v) => v.pause());
  }
  cleanup = () => {
    closed = true;
    pause();
    clearZipUrl();
  };
  function ended() {
    return videos.some((v) => v.ended);
  }
  function synchronize() {
    const earliest = Math.min(...videos.map((v) => v.currentTime));
    for (const v of videos)
      if (!v.seeking && v.currentTime - earliest > 0.1)
        v.currentTime = earliest;
  }
  function nextFrame(timeoutMs = 150) {
    return new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cancelAnimationFrame(raf);
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      const raf = requestAnimationFrame(finish);
    });
  }
  function play() {
    pause();
    if (!videos.length || closed) return;
    const id = epoch;
    let due = 0;
    async function cycle() {
      try {
        await rewind(videos, 2500);
        if (id !== epoch) return;
        await playVideos(videos, 2500);
        if (id === epoch) tick(performance.now());
      } catch {
        if (id !== epoch) return;
        pause();
        redraw();
      }
    }
    function tick(now: number) {
      if (id !== epoch) return;
      if (ended()) {
        void cycle();
        return;
      }
      if (now >= due) {
        synchronize();
        layout.draw(screen, all, order, true);
        due += ((Math.floor(((now - due) * 30) / 1000) + 1) * 1000) / 30;
      }
      animation = requestAnimationFrame(tick);
    }
    void cycle();
  }
  async function still() {
    const c = canvas(album.width, album.height);
    try {
      layout.draw(c, all, order, false);
      return await blob(c);
    } finally {
      releaseCanvas(c);
    }
  }
  async function movie() {
    const deadline = performance.now() + 10_000;
    const mimeTypes = formats();
    if (!mimeTypes.length) throw Error("Perekam video tidak didukung");
    for (const [factor, fps] of [
      [1, 30],
      [0.75, 24],
      [0.5, 20],
    ]) {
      if (closed || performance.now() > deadline - 1500) break;
      const c = canvas(even(album.width * factor), even(album.height * factor));
      if (!c.captureStream) {
        releaseCanvas(c);
        throw Error("captureStream tidak didukung");
      }
      let stream: MediaStream;
      try {
        stream = c.captureStream(fps);
      } catch (error) {
        releaseCanvas(c);
        throw error;
      }
      try {
        for (const type of mimeTypes) {
          if (closed || performance.now() > deadline - 1500) throw Error();
          await rewind(videos, 2500);
          if (closed) throw Error();
          layout.draw(c, all, order, true);
          const recorder = record(stream, [type], factor);
          if (!recorder) continue;
          let count = 0;
          const begin = performance.now();
          let file: Blob | undefined;
          try {
            layout.draw(c, all, order, true);
            await playVideos(videos, 2500);
            let next = 1000 / fps;
            let moved = false;
            while (!ended()) {
              await nextFrame(150);
              if (closed) throw Error();
              const elapsed = performance.now() - begin;
              if (!moved && videos.some((v) => v.currentTime > 0.05))
                moved = true;
              if (!moved && elapsed >= 1200)
                throw Error("Video tidak bergerak");
              if (elapsed >= 3500 || performance.now() >= deadline) break;
              if (elapsed < next) continue;
              synchronize();
              layout.draw(c, all, order, true);
              screen
                .getContext("2d")!
                .drawImage(c, 0, 0, screen.width, screen.height);
              count++;
              next = ((Math.floor((elapsed * fps) / 1000) + 1) * 1000) / fps;
            }
          } finally {
            pause();
            file = await recorder.finish();
          }
          if (!file || file.size <= 1024) continue;
          if (count >= fps * 2.4 || factor === 0.5) return file;
          break;
        }
      } finally {
        stream.getTracks().forEach((t) => t.stop());
        releaseCanvas(c);
      }
    }
    throw Error("Video strip gagal dibuat");
  }
  // Build the ZIP ahead of the click, so downloads retain user activation on mobile.
  async function prepareZip() {
    pause();
    clearZipUrl();
    zip.disabled = true;
    zip.textContent = "Menyiapkan ZIP…";
    await wait(0);
    if (closed) return;
    try {
      const files = originals(all);
      files["strip.png"] = await still();
      if (videos.length && !closed) {
        try {
          const clip = await movie();
          files["strip." + extension(clip)] = clip;
        } catch {
          if (!closed)
            tell(
              "Video strip tidak bisa dibuat di perangkat ini. Foto dan klip tetap disimpan.",
            );
        }
      }
      if (closed) return;
      const data = await archive(files);
      if (closed) return;
      const url = URL.createObjectURL(data);
      zipUrl = url;
      zip.onclick = () => download(data, "photobooth.zip", { url });
      zip.innerHTML = icon("save") + " Unduh";
      play();
    } catch {
      if (closed) return;
      play();
      zip.onclick = () => prepareZip();
      zip.textContent = "Coba lagi";
      tell("ZIP gagal dibuat. Ketuk Coba lagi.");
    } finally {
      zip.disabled = false;
    }
  }
  void prepareZip();
}
window.addEventListener("pagehide", () => {
  cleanup();
  clear();
  revokeAllDownloads();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) home();
});
home();
